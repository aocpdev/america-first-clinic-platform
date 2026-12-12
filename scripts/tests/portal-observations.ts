// Acceptance checks run on disposable data. A failed control must block a release.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { prisma } from "../../lib/db/prisma";
import { createMarginCommissionLedger } from "../../lib/commissions/margin-split";
import { getPartnerCommissionLedger } from "../../lib/commissions/queries";
import { getReportData } from "../../lib/reports/queries";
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
  const secret = randomUUID();
  process.env.STRIPE_TEST_SECRET_KEY = "sk_test_" + randomUUID();
  process.env.STRIPE_TEST_WEBHOOK_SECRET = secret;
  const stripe = new Stripe(process.env.STRIPE_TEST_SECRET_KEY);
  const payload = JSON.stringify({ id: "evt_fixture", type: "checkout.session.completed", livemode: false,
    data: { object: { object: "checkout.session", id: "cs_fixture", metadata: { orderId: order.id, companyId },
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
  if (failures.length) {
    console.error("Release blocked by " + failures.length + " unmet controls.");
    process.exitCode = 1;
  }
}
observe().finally(() => prisma.$disconnect());
