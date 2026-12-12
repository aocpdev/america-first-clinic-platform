// Acceptance checks run on disposable data. A failed control must block a release.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import Stripe from "stripe";
import { prisma } from "../../lib/db/prisma";
import { createMarginCommissionLedger } from "../../lib/commissions/margin-split";
import { getAdminCommissionLedger, getPartnerCommissionLedger } from "../../lib/commissions/queries";
import { POST as consultation } from "../../app/api/webhooks/qualiphy/route";
import { historyWithinScope } from "../../lib/auth/assignment-history";
import { sendQualiphyExamInvite } from "../../lib/qualiphy/invites";
import { assignedScope } from "../../lib/orders/access";
import { getPartnerDashboardMetrics } from "../../lib/dashboard/metrics";
import { recordPortalPayment, recordPortalRefund } from "../../lib/payments/portal-stripe";
import { reconcilePortalFee } from "../../lib/payments/agency-fee";
import { getReportCsv, getReportData } from "../../lib/reports/queries";
import { POST } from "../../app/api/webhooks/stripe/route";

async function observe() {
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.host, "127.0.0.1:55439");
  assert.equal(target.pathname, "/gvh_affiliate_test");
  assert.equal(target.username, "portal_fixture");
  assert.equal(target.search, "");
  assert.equal(process.env.NODE_OPTIONS, "--require=./scripts/tests/portal-offline.cjs");
  const [db] = await prisma.$queryRaw<{name:string; local:boolean}[]>`SELECT current_database() AS name, inet_server_addr()='127.0.0.1'::inet AS local`;
  assert.deepEqual(db, { name: "gvh_affiliate_test", local: true });
  const { id: companyId } = await prisma.company.create({ data: { name: "Local", slug: randomUUID() } });
  const category = await prisma.productCategory.create({ data: { companyId, name: "Fixture", slug: "fixture" } });
  const product = await prisma.product.create({ data: { companyId, categoryId: category.id, title: "Sample",
    slug: "sample", description: "Fixture only", sku: "TEST", priceCents: 10000, internalCostCents: 6000 } });
  async function partner(name: string) {
    const user = await prisma.user.create({ data: { companyId, role: "PARTNER", authUserId: randomUUID(), email: name+"@example.test" } });
    return prisma.partnerProfile.create({ data: { companyId, userId: user.id, displayName: name, commissionBps: 2500 } });
  }
  const a = await partner("A"), b = await partner("B");
  const user = await prisma.user.create({ data: { companyId, role: "CONSULTANT", authUserId: randomUUID(), email: "agent-baseline@example.test" } });
  const agent = await prisma.consultantProfile.create({ data: { companyId, userId: user.id, partnerProfileId: a.id,
    referralCode: randomUUID(), referralSlug: randomUUID(), commissionBps: 4000 } });
  const customer = await prisma.customer.create({ data: { companyId, email: "buyer@example.test", tags: [] } });
  const order = await prisma.order.create({ data: { companyId, customerId: customer.id, partnerProfileId: a.id,
    consultantProfileId: agent.id, subtotalCents: 10000, totalCents: 10000, paymentProviderCode: "stripe",
    items: { create: { productId: product.id, quantity: 1, unitPriceCents: 10000, totalCents: 10000 } } } });
  await createMarginCommissionLedger({ prisma, orderId: order.id });
  const splits = await prisma.commissionSplit.findMany({ where: { orderId: order.id } });
  assert.deepEqual(Object.fromEntries(splits.map(s => [s.participantRole, s.amountCents])), { PARTNER: 600, CONSULTANT: 400 });
  assert.ok(splits.every(s => s.status === "PENDING"));
  const report = (partnerProfileId: string) => getReportData({ companyId, role: "partner", partnerProfileId });
  assert.equal((await report(a.id)).paidOrderCount, 0);
  await prisma.paymentTransaction.create({ data: { orderId: order.id, companyId, providerCode: "stripe",
    providerTransactionId: "cs_fixture", eventType: "checkout.session.created", amountCents: 10000, rawEvent: { livemode: false } } });
  const secret = "whsec_" + randomUUID();
  process.env.STRIPE_TEST_SECRET_KEY = "sk_test_" + randomUUID();
  process.env.STRIPE_TEST_WEBHOOK_SECRET = secret;
  const stripe = new Stripe(process.env.STRIPE_TEST_SECRET_KEY);
  const payload = JSON.stringify({ id: "evt_fixture", type: "checkout.session.completed", livemode: false,
    data: { object: { object: "checkout.session", id: "cs_fixture", mode: "payment", metadata: { orderId: order.id, companyId, customerId: customer.id, stripeMode: "test" },
      payment_status: "paid", amount_total: 10000, currency: "usd", payment_intent: "pi_fixture", livemode: false } } });
  const deliver = (signingSecret: string) => POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST",
    body: payload, headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret }) } }));
  assert.equal((await deliver(randomUUID())).status, 401);
  assert.equal((await deliver(secret)).status, 200);
  assert.equal((await report(a.id)).totalEarningsCents, 600);
  assert.equal((await report(b.id)).paidOrderCount, 0);
  await prisma.consultantProfile.update({ where: { id: agent.id }, data: { partnerProfileId: b.id } });
  const afterMove = await report(b.id);
  const ledger = await getPartnerCommissionLedger({ id: b.userId, role: "PARTNER", companyId, partnerProfile: b });
  const failures: string[] = [];
  function check(label: string, actual: unknown, expected: unknown) {
    console.log(actual === expected ? "PASS" : "BLOCK", label, { actual, expected });
    if (actual !== expected) failures.push(label);
  }
  check("B historical orders after reassignment", afterMove.paidOrderCount, 0);
  check("B historical splits after reassignment", ledger.length, 0);
  check("A keeps the original order", (await report(a.id)).paidOrderCount, 1);
  await prisma.order.update({ where: { id: order.id }, data: { orderPipelineStage: "SHIPPED", shippedAt: new Date(),
    shippingTrackingCode: "LOCAL", commissionStatus: "APPROVED", orderStatus: "COMPLETED" } });
  assert.equal((await deliver(secret)).status, 200);
  const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  check("captures after replay", await prisma.paymentTransaction.count({ where: { orderId: order.id, status: "CAPTURED" } }), 1);
  check("stage after replay", updated.orderPipelineStage, "SHIPPED");
  check("commission after replay", updated.commissionStatus, "APPROVED");
  assert.equal(await prisma.payoutTransfer.count({ where: { companyId } }), 0);
  const volume = Array.from({length: 501}, () => ({ companyId, customerId: customer.id, partnerProfileId: a.id,
    subtotalCents: 100, totalCents: 100, paymentStatus: "CAPTURED" as const, paymentProviderCode: "LOCAL_FIXTURE" }));
  await prisma.order.createMany({ data: volume });
  const totals = await report(a.id);
  check("paid orders across pages", totals.paidOrderCount, 502);
  check("revenue across pages in cents", totals.totalRevenueCents, 60100);
  check("dashboard stays bounded", totals.recentOrders.length, 12);
  const csv = await getReportCsv({ companyId, role: "partner", partnerProfileId: a.id }, "sales");
  check("CSV includes every sale", csv.split("\n").length, 503);
  check("unconfigured partner has no report access", (await getReportData({ companyId, role: "partner" })).paidOrderCount, 0);
  check("B dashboard after move", (await getPartnerDashboardMetrics(companyId, b.id)).paidOrderCount, 0);
  const where = assignedScope({ role: "PARTNER", companyId, partnerProfile: b });
  check("B cannot open A order by ID", await prisma.order.count({ where: { id: order.id, ...where } }), 0);
  check("missing profile cannot open A order", await prisma.order.count({ where: { id: order.id,
    ...assignedScope({ role: "MANAGER", companyId }) } }), 0);
  check("no cross-company order access", await prisma.order.count({ where: assignedScope({
    role: "PARTNER", companyId: randomUUID(), partnerProfile: a }) }), 0);
  const many = await prisma.order.findMany({ where: { companyId, paymentProviderCode: "LOCAL_FIXTURE" }, select: { id: true } });
  await prisma.commissionSplit.createMany({ data: many.map(row => ({ orderId: row.id, companyId, partnerProfileId: a.id,
    grossMarginCents: 50, commissionPoolCents: 10, amountCents: 10, participantRole: "PARTNER" as const })) });
  const all = await getPartnerCommissionLedger({ companyId, id: a.userId, role: "PARTNER", partnerProfile: a });
  check("all splits including page boundaries", new Set(all.map(row => row.id)).size, 503);
  check("A earnings across pages", (await report(a.id)).totalEarningsCents, 5610);
  check("B still sees no historical sales", (await report(b.id)).paidOrderCount, 0);

  check("admin ledger requires company", (await getAdminCommissionLedger(null)).length, 0);
  const rejected = { orderId: many[0].id, companyId };
  await prisma.commissionSplit.updateMany({ where: rejected, data: { status: "REJECTED" } });
  check("report excludes rejected earnings", (await report(a.id)).totalEarningsCents, 5600);
  check("dashboard excludes rejected earnings", (await getPartnerDashboardMetrics(companyId, a.id)).profitCents, 5600);

  const charge = { object: "charge", id: "ch_fixture", amount: 10000, currency: "usd", paid: true, captured: true,
    livemode: false, payment_intent: "pi_fixture", metadata: { companyId, orderId: order.id } };
  const send = (type: string, object: object, id = "evt_" + randomUUID()) => {
    const body = JSON.stringify({ id, type, livemode: false, data: { object } });
    return POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST", body,
      headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret }) } }));
  };
  const intent = { object: "payment_intent", id: "pi_fixture", status: "succeeded", amount: 10000,
    currency: "usd", amount_received: 10000, metadata: JSON.parse(payload).data.object.metadata, livemode: false };
  assert.equal((await send("payment_intent.succeeded", intent)).status, 200);
  assert.equal((await send("payment_intent.payment_failed", { ...intent, status: "requires_payment_method" })).status, 200);
  check("late failure cannot undo capture", (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, "CAPTURED");
  await prisma.commissionSplit.updateMany({ where: { orderId: order.id }, data: { status: "APPROVED" } });
  await prisma.commissionSplit.updateMany({ where: { orderId: order.id, participantRole: "CONSULTANT" }, data: { status: "PAID", paidAt: new Date() } });
  const refund = (amount_refunded: number) => send("charge.refunded", { ...charge, amount_refunded });
  for (const response of await Promise.all([refund(2000), refund(2000), refund(2000)])) assert.equal(response.status, 200);
  const refunded = () => prisma.paymentTransaction.findMany({ where: { orderId: order.id, status: "REFUNDED" } });
  check("one refund after three concurrent callbacks", (await refunded()).length, 1);
  const read = () => prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  check("partial refund preserves payment", (await read()).paymentStatus, "CAPTURED");
  check("partial refund preserves shipping", (await read()).orderPipelineStage, "SHIPPED");
  check("partial refund holds unpaid splits", await prisma.commissionSplit.count({ where: { orderId: order.id, status: "PENDING" } }), 1);
  assert.equal((await refund(10000)).status, 200);
  assert.equal((await refund(2000)).status, 200);
  assert.equal((await deliver(secret)).status, 200);
  check("only positive refund deltas", (await refunded()).length, 2);
  check("refund total", (await refunded()).reduce((n, r) => n + r.amountCents, 0), 10000);
  check("paid split retained for review", await prisma.commissionSplit.count({ where: { orderId: order.id, status: "PAID" } }), 1);
  check("unpaid split rejected on full refund", await prisma.commissionSplit.count({ where: { orderId: order.id, status: "REJECTED" } }), 1);
  check("capture replay cannot reopen refunded order", (await read()).paymentStatus, "REFUNDED");
  check("fully refunded sale removed from paid revenue", (await report(a.id)).totalRevenueCents, 50100);

  const second = await prisma.order.create({ data: { companyId, customerId: customer.id, partnerProfileId: a.id,
    consultantProfileId: agent.id, paymentProviderCode: "stripe", totalCents: 10000, subtotalCents: 10000,
    grossMarginCents: 4000, referralMetadata: { paymentProvider: { providerSessionId: "cs_second" } } } });
  const metadata = { ...intent.metadata, orderId: second.id };
  const session = { ...JSON.parse(payload).data.object, id: "cs_second", metadata, payment_intent: "pi_second" };
  const pi = { ...intent, id: "pi_second", metadata };
  const complete = (changes: object) => send("checkout.session.completed", { ...session, ...changes });
  assert.equal((await complete({ payment_status: "unpaid" })).status, 200);
  for (const change of [{ currency: "eur" }, { amount_total: 9999 }, { id: "cs_wrong" },
    { metadata: { ...metadata, companyId: randomUUID() } }, { metadata: { ...metadata, stripeMode: "live" } },
    { metadata: { ...metadata, customerId: randomUUID() } }, { payment_intent: "pi_fixture" }]) {
    assert.equal((await complete(change)).status, 503);
  }
  check("invalid or unpaid sessions cannot capture", await prisma.paymentTransaction.count({ where: { orderId: second.id } }), 0);
  check("B cannot impersonate an agent with A history", await historyWithinScope(
    { role: "PARTNER", companyId, partnerProfile: b }, { role: "CONSULTANT", companyId, consultantProfile: agent }), false);
  const routes = [a, b].map(partner => ({ companyId, partnerProfileId: partner.id, name: "Local", secret: randomUUID(),
    url: "https://example.test/local", events: ["receipt.ready", "payment.succeeded"] }));
  await prisma.webhookEndpoint.createMany({ data: routes });
  const previousFetch = globalThis.fetch;
  const deliveries: string[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://example.test/local");
    const id = new Headers(init?.headers).get("x-afc-delivery");
    assert.ok(id);
    deliveries.push(id);
    return new Response(null, { status: 204 });
  };
  const before = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
  const results = await Promise.all([complete({}), send("payment_intent.succeeded", pi), complete({}), send("payment_intent.succeeded", pi)]);
  for (const result of results) assert.equal(result.status, 200);
  globalThis.fetch = previousFetch;
  check("one receipt and one payment delivery", deliveries.length, 2);
  check("distinct persistent delivery IDs", new Set(deliveries).size, 2);
  check("no webhook to B", await prisma.webhookDelivery.count({ where: { companyId, endpoint: { partnerProfileId: b.id } } }), 0);
  await prisma.webhookEndpoint.updateMany({ where: { companyId }, data: { isActive: false } });
  check("concurrent checkout and intent use one capture", await prisma.paymentTransaction.count({ where: { orderId: second.id } }), 1);
  check("lifetime value increases once", (await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).lifetimeValueCents - before.lifetimeValueCents, 10000);
  check("no notification to new partner", await prisma.notification.count({ where: { userId: b.userId } }), 0);
  check("one notification per order to original partner", await prisma.notification.count({ where: { userId: a.userId } }), 2);

  const callbackToken = randomUUID();
  const callbackDigest = createHash("sha256").update(callbackToken).digest("hex");
  const additional = { orderId: second.id, customerId: customer.id, companyId, environment: "test",
    is_test: true, test_mode: true, callbackToken };
  const examine = (change = {}, fields = {}) => consultation(new Request("http://localhost/api/webhooks/qualiphy", {
    method: "POST", body: JSON.stringify({ additional_data: JSON.stringify({ ...additional, ...change }),
      event: 1, patient_exam_id: 123, exam_status: "approved", ...fields })
  }));
  await prisma.order.update({ where: { id: second.id }, data: { orderPipelineStage: "GFE",
    referralMetadata: { qualiphy: { isTest: true, invite: { patientExamId: 123, callbackDigest } } } } });
  check("reject unverified consultation", (await examine({ callbackToken: "" })).status, 403);
  check("reject wrong exam", (await examine({}, { patient_exam_id: 999 })).status, 403);
  check("reject wrong environment", (await examine({ environment: "live" })).status, 403);
  assert.equal((await examine()).status, 200);
  check("accept matching exam", (await prisma.order.findUniqueOrThrow({ where: { id: second.id } })).orderPipelineStage, "APPROVAL");
  check("duplicate consultation ignored", (await (await examine()).json()).skipped, "duplicate");
  check("one consultation activity", await prisma.activityLog.count({ where: { companyId, action: "QUALIPHY_WEBHOOK_RECEIVED" } }), 1);
  await prisma.order.update({ where: { id: second.id }, data: { orderPipelineStage: "SHIPPED", shippedAt: new Date() } });
  check("late consultation cannot regress shipment", (await (await examine({}, { exam_status: "rejected" })).json()).skipped, "inactive_or_late");
  process.env.QUALIPHY_API_KEY = randomUUID();
  await assert.rejects(sendQualiphyExamInvite({ examId: 123, firstName: "Test", lastName: "Fixture", email: "test@example.test",
    dob: "1990-01-01", phoneNumber: "5555555555", state: "FL", teleState: "FL", webhookUrl: "http://localhost",
    additionalData: additional }), /Separate Qualiphy test credentials/);
  delete process.env.QUALIPHY_API_KEY;
  // Inject a fake Stripe transport. Fail after an ambiguous first transfer and
  // ensure the saved rate, amount and key survive a change of admin settings.
  const feeOrder = await prisma.order.create({ data: { companyId, customerId: customer.id, partnerProfileId: a.id,
    paymentProviderCode: "stripe", totalCents: 10000, subtotalCents: 10000, grossMarginCents: 4000,
    referralMetadata: { paymentProvider: { providerSessionId: "cs_fee" } } } });
  await prisma.agencyFeeSetting.create({ data: { companyId, isEnabled: true, feeBps: 1000, stripeConnectedAccountId: "acct_fixture" } });
  const event = { id: "evt_fee", type: "checkout.session.completed", livemode: false, data: {
    object: { ...session, id: "cs_fee", metadata: { ...metadata, orderId: feeOrder.id }, payment_intent: "pi_fee" } } } as Stripe.Event;
  await recordPortalPayment(event);
  await prisma.agencyFeeSetting.update({ where: { companyId }, data: { feeBps: 1400 } });
  const keys = new Set<string>();
  let failOnce = true;
  const fake = {
    paymentIntents: { retrieve: async () => ({ ...pi, id: "pi_fee", latest_charge: "ch_fee", metadata: { ...metadata, orderId: feeOrder.id } }) },
    transfers: {
      create: async (params: Stripe.TransferCreateParams, opts: Stripe.RequestOptions) => {
        keys.add(opts.idempotencyKey!);
        assert.equal(params.amount, 400);
        if (failOnce) { failOnce = false; throw new Error("fixture outage"); }
        return { ...params, id: "tr_fixture", livemode: false };
      },
      createReversal: async (transfer: string, params: { amount: number }, opts: Stripe.RequestOptions) => {
        keys.add(opts.idempotencyKey!);
        return { id: "trr_" + params.amount, transfer, amount: params.amount };
      }
    }
  } as unknown as Stripe;
  const settle = () => reconcilePortalFee(feeOrder.id, false, fake);
  await assert.rejects(settle(), /fixture outage/);
  await Promise.all([settle(), settle()]);
  await recordPortalPayment(event);
  await settle();
  const fees = () => prisma.agencyFeeTransaction.findMany({ where: { orderId: feeOrder.id } });
  check("single 10 percent transfer on 4000 cent margin", (await fees()).map(row => row.amountCents).join(), "400");
  for (const cumulative of [2500, 10000, 10000]) {
    await recordPortalRefund({ reference: "ch_fee", intentId: "pi_fee", eventId: "evt_" + cumulative, livemode: false, amount: 10000, cumulative });
    await Promise.all([settle(), settle()]);
  }
  const reversals = (await fees()).filter(row => row.status === "REVERSED");
  check("partial then full fee reversal", reversals.reduce((sum, row) => sum + row.amountCents, 0), 400);
  check("one transfer key and two reversal keys", keys.size, 3);
  check("no real payouts", await prisma.payoutTransfer.count({ where: { companyId } }), 0);
  if (failures.length) {
    console.error("Release blocked by " + failures.length + " unmet controls.");
    process.exitCode = 1;
  }
}
observe().finally(() => prisma.$disconnect());
