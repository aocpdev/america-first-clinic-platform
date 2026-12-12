import { brandChecks } from "./portal-branding";
import { visitChecks } from "./portal-qualiphy";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma as db } from "../../lib/db/prisma";
import { publicStore, shareLink, resolveStore } from "../../lib/partners/store";
import {
  previewStore,
  reserveStoreOrder,
  startStoreCheckout,
  paymentConfirmed,
} from "../../lib/partners/store-checkout";
import { POST } from "../../app/api/webhooks/stripe/route";
import Stripe from "stripe";
import { accountChallenge, verifyAccount, readAccount, storeContact } from "../../lib/partners/store-account";

export async function storeChecks(userId: string, companyId: string, productId: string) {
  assert.equal(process.env.NODE_OPTIONS, "--require=./scripts/tests/portal-offline.cjs");
  assert.equal(await shareLink(userId, companyId), null);
  process.env.PORTAL_STOREFRONTS = "true";
  const agent = await db.consultantProfile.findUniqueOrThrow({ where: { userId } });
  const link = await shareLink(userId, companyId);
  assert.ok(link);
  const code = new URL(link.url).pathname.slice(3);
  assert.match(code, /^gv_[0-9a-f]{32}$/);
  assert.equal(await shareLink(userId, randomUUID()), null);
  await db.user.update({ where: { id: userId }, data: { firstName: "Demo" } });
  assert.deepEqual(await shareLink(userId, companyId), link);
  for (const token of [agent.referralCode, agent.referralSlug, code]) {
    const resolved = await resolveStore(db, token);
    assert.equal(resolved?.owner.consultantProfileId, agent.id);
    const store = await publicStore(token);
    assert.equal(store?.items.find((i) => i.id === productId)?.price, 12000);
    assert.doesNotMatch(
      JSON.stringify(store),
      /internalCost|baseCents|partnerPrice|commission|companyId|userId|feeBps|@example/,
    );
  }
  assert.equal((await resolveStore(db, "@partner-b"))?.owner.workspace, "partner");
  assert.equal(
    (await publicStore("@partner-a"))?.items.some((p) => p.id === productId),
    false,
  );
  assert.equal(await resolveStore(db, "made-up"), null);
  for (const status of ["SUSPENDED", "PENDING_APPROVAL", "REJECTED", "ACTIVE"] as const) {
    await db.user.update({ where: { id: userId }, data: { status } });
    assert.equal(!!(await resolveStore(db, code)), status === "ACTIVE");
  }
  console.log(
    "PASS branded store, permanent link and legacy agent links, active role and public field isolation",
  );
  await brandChecks(userId, companyId, code);
  const data = {
    code,
    requestId: randomUUID(),
    selectedItems: [{ productId, quantity: 1 }],
    revision: 2,
    couponCode: "local",
    state: "FL",
    accepted: true,
    firstName: "Local",
    lastName: "Test",
    email: randomUUID() + "@example.test",
    line1: "Fixture",
    line2: "",
    city: "Test",
    postalCode: "12345",
    reviewedTotal: 11000,
  };
  const quote = await previewStore(data);
  assert.deepEqual(quote, { subtotalCents: 12000, totalCents: 11000, discountCents: 1000, ready: false });
  await assert.rejects(reserveStoreOrder(data, null), /unavailable/);
  process.env.PORTAL_STORE_TEST_CHECKOUT = "true";
  process.env.STRIPE_TEST_SECRET_KEY = "sk_test_" + randomUUID();
  process.env.STRIPE_TEST_WEBHOOK_SECRET = "whsec_" + randomUUID();
  const provider = await db.paymentProvider.create({
    data: { companyId, code: "stripe", label: "Test", active: true, isDefault: true, mode: "live" },
  });
  await assert.rejects(reserveStoreOrder(data, null), /unavailable/);
  await db.paymentProvider.update({ where: { id: provider.id }, data: { mode: "test" } });
  process.env.VERCEL_ENV = "production";
  await assert.rejects(reserveStoreOrder(data, null), /unavailable/);
  delete process.env.VERCEL_ENV;
  assert.equal((await previewStore(data)).ready, true);
  for (const patch of [
    { state: "AL" },
    { reviewedTotal: 10 },
    { revision: 1 },
    { accepted: false },
    { selectedItems: [{ productId, quantity: 0 }] },
  ])
    await assert.rejects(reserveStoreOrder({ ...data, ...patch }, null));
  assert.equal(await db.customer.count({ where: { companyId, email: data.email } }), 0);
  console.log(
    "PASS public checkout disabled in production and live mode, no writes for tampered totals, state, terms or quantity",
  );
  // Exercise the installed SDK's actual serialization; intercept only its outbound transport in this offline process.
  const stripe = new Stripe(process.env.STRIPE_TEST_SECRET_KEY);
  const transport = Object.getPrototypeOf(Stripe.createNodeHttpClient());
  const original = transport.makeRequest;
  const seen = new Map<string, string>();
  const calls: { path: string; body: URLSearchParams; key: string }[] = [];
  let metadata: Record<string, string> = {};
  const session = "cs_test_" + randomUUID().replaceAll("-", "");
  const intentId = "pi_" + randomUUID();
  const chargeId = "ch_" + randomUUID();
  const intent = () => ({
    id: intentId,
    object: "payment_intent",
    customer: "cus_store",
    amount: 11000,
    amount_received: 11000,
    status: "succeeded",
    currency: "usd",
    livemode: false,
    metadata,
    latest_charge: chargeId,
  });
  transport.makeRequest = async (
    host: string,
    _port: number,
    path: string,
    method: string,
    headers: Record<string, string>,
    body: string,
  ) => {
    assert.equal(host, "api.stripe.com");
    const key = headers["Idempotency-Key"];
    const params = new URLSearchParams(body);
    if (method === "POST") {
      assert.ok(key);
      if (seen.has(key)) assert.equal(seen.get(key), body);
      seen.set(key, body);
    }
    calls.push({ path, body: params, key });
    let value: object;
    if (path === "/v1/customers") value = { id: "cus_store" };
    else if (path === "/v1/checkout/sessions") {
      for (const field of ["orderId", "companyId", "customerId", "stripeMode"])
        metadata[field] = params.get("payment_intent_data[metadata][" + field + "]")!;
      value = {
        id: session,
        customer: "cus_store",
        amount_total: 11000,
        currency: "usd",
        livemode: false,
        payment_intent: null,
        url: "https://checkout.stripe.com/local",
      };
    } else if (path === "/v1/payment_intents/" + intentId) value = intent();
    else if (path === "/v1/transfers")
      value = {
        id: "tr_store",
        amount: 500,
        currency: "usd",
        destination: "acct_fixture",
        source_transaction: chargeId,
        livemode: false,
      };
    else if (path === "/v1/transfers/tr_store/reversals")
      value = { id: "trr_store", transfer: "tr_store", amount: 500 };
    else throw new Error("Unexpected Stripe operation");
    return {
      getStatusCode: () => 200,
      getHeaders: () => ({ "request-id": "req_local" }),
      getRawResponse: () => ({}),
      toJSON: async () => value,
    };
  };
  process.env.PORTAL_STORE_ACCOUNTS = "true";
  process.env.PORTAL_STORE_QUALIPHY = "demo";
  const proof = randomUUID().replaceAll("-", "").repeat(2);
  try {
    for (let i = 0; i < 2; i++)
      assert.equal(await startStoreCheckout(data, null, proof), "https://checkout.stripe.com/local");
    assert.equal(seen.size, 2);
    const order = await db.order.findUniqueOrThrow({
      where: { id: metadata.orderId },
      include: { partnerTerms: true },
    });
    assert.equal(order.consultantProfileId, agent.id);
    assert.equal((order.partnerTerms!.snapshot as Record<string, unknown>).referralCode, code);
    assert.equal(order.commissionPoolCents, 3600);
    const checkout = calls.find((c) => c.path === "/v1/checkout/sessions")!.body;
    assert.equal(checkout.get("line_items[0][price_data][unit_amount]"), "11000");
    assert.equal(checkout.get("payment_intent_data[transfer_group]"), "order_" + order.id);
    assert.doesNotMatch(
      checkout.toString(),
      /application_fee|transfer_data|example.test|customerName|customerEmail|Fixture/,
    );
    assert.equal(await paymentConfirmed(code, session), false);
    assert.equal(
      (await db.storeConsultation.findUniqueOrThrow({ where: { orderId: order.id } })).state,
      "WAITING",
    );
    delete process.env.PORTAL_STORE_ACCOUNTS;
    assert.equal(await accountChallenge(code, data.email, proof), null);
    process.env.PORTAL_STORE_ACCOUNTS = "true";
    assert.equal(await accountChallenge(code, data.email, proof), null);
    assert.ok(!JSON.stringify(order.referralMetadata).includes(proof));
    const event = (type: string, object: object) => {
      const payload = JSON.stringify({ id: "evt_" + randomUUID(), livemode: false, type, data: { object } });
      const sig = stripe.webhooks.generateTestHeaderString({
        payload,
        secret: process.env.STRIPE_TEST_WEBHOOK_SECRET!,
      });
      return POST(
        new Request("http://localhost/api/webhooks/stripe", {
          method: "POST",
          body: payload,
          headers: { "stripe-signature": sig },
        }),
      );
    };
    const sessionPaid = () =>
      event("checkout.session.completed", {
        object: "checkout.session",
        id: session,
        mode: "payment",
        livemode: false,
        amount_total: 11000,
        payment_status: "paid",
        currency: "usd",
        metadata,
        customer: "cus_store",
        payment_intent: intentId,
      });
    const paid = await Promise.all([
      sessionPaid(),
      event("payment_intent.succeeded", intent()),
      sessionPaid(),
    ]);
    assert.deepEqual(
      paid.map((r) => r.status),
      [200, 200, 200],
    );
    assert.equal(await paymentConfirmed(code, session), true);
    assert.equal(await paymentConfirmed("@partner-a", session), false);
    assert.equal(await db.paymentTransaction.count({ where: { orderId: order.id, status: "CAPTURED" } }), 1);
    const transfers = calls.filter((c) => c.path === "/v1/transfers");
    assert.equal(new Set(transfers.map((c) => c.key)).size, 1);
    for (const [name, val] of Object.entries({
      amount: "500",
      currency: "usd",
      destination: "acct_fixture",
      source_transaction: chargeId,
    }))
      assert.equal(transfers[0].body.get(name), val);
    assert.equal(
      await db.agencyFeeTransaction.count({
        where: { orderId: order.id, status: "TRANSFERRED", amountCents: 500 },
      }),
      1,
    );
    console.log(
      "PASS offline Stripe SDK checkout and signed events, $110 total, $60 cost, $36 team, one $5 transfer key despite replays",
    );
    const repeat = { ...data, requestId: randomUUID() };
    await assert.rejects(reserveStoreOrder(repeat, null), /identity/);
    const identity = { id: randomUUID(), email: data.email, email_confirmed_at: new Date().toISOString() };
    assert.equal(await readAccount(code, identity), null);
    assert.equal(await verifyAccount(code, identity), false);
    assert.equal(await verifyAccount(code, identity, "b".repeat(64)), false);
    assert.equal(await verifyAccount(code, { ...identity, email_confirmed_at: undefined }, proof), false);
    assert.equal(await verifyAccount("@partner-c", identity, proof), false);
    assert.deepEqual(await accountChallenge(code, data.email, proof), { create: true });
    await db.order.update({
      where: { id: order.id },
      data: { createdAt: new Date(Date.now() - 25 * 3600000) },
    });
    assert.equal(await verifyAccount(code, identity, proof), false);
    await db.order.update({ where: { id: order.id }, data: { createdAt: new Date() } });
    assert.equal(await verifyAccount(code, identity, proof), true);
    assert.deepEqual(await accountChallenge(code, data.email), { create: false });
    assert.equal(await verifyAccount(code, identity), true);
    assert.equal(await verifyAccount(code, { ...identity, id: randomUUID() }, proof), false);
    assert.equal(await readAccount("@partner-c", identity), null);
    assert.equal(await readAccount(code, { ...identity, email: "wrong@example.test" }), null);
    assert.equal(await readAccount(code, { ...identity, email_confirmed_at: undefined }), null);
    assert.equal(await readAccount(code, null), null);
    await db.user.update({ where: { authUserId: identity.id }, data: { isActive: false } });
    assert.equal(await readAccount(code, identity), null);
    await db.user.update({ where: { authUserId: identity.id }, data: { isActive: true } });
    assert.equal(
      await db.auditLog.count({ where: { resourceId: order.customerId, action: "STORE_GUEST_LINKED" } }),
      1,
    );
    console.log(
      "PASS guest activation requires paid order, original browser within 24h, verified email and unique account",
    );
    const foreign = await db.order.findFirstOrThrow({
      where: { companyId, partnerProfileId: order.partnerProfileId, customerId: { not: order.customerId } },
    });
    assert.equal((await readAccount(code, identity, 1, foreign.id))!.detail, null);
    const other = await db.partnerSettings.findUniqueOrThrow({ where: { slug: "partner-c" } });
    const mismatch = await db.order.create({
      data: {
        companyId,
        customerId: order.customerId,
        partnerProfileId: other.partnerProfileId,
        subtotalCents: 777,
        totalCents: 777,
        paymentProviderCode: "fixture",
      },
    });
    assert.equal((await readAccount(code, identity, 1, mismatch.id))!.detail, null);
    assert.equal((await readAccount(code, identity, 1, "invalid"))!.detail, null);
    await db.order.update({
      where: { id: order.id },
      data: {
        shippingCarrier: "ups",
        shippingTrackingCode: "TEST-PACKAGE",
        shippedAt: new Date(),
        gfeNotes: "private-test",
        orderNotes: "private-note",
      },
    });
    assert.equal(await storeContact("@partner-c", identity), null);
    assert.deepEqual(await storeContact(code, identity), {
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
    });
    const history = await readAccount("@partner-b", identity);
    assert.deepEqual(
      history?.orders.map((row) => row.id),
      [order.id],
    );
    const details = await readAccount(code, identity, 1, order.id);
    assert.equal(details?.detail?.shippingTrackingCode, "TEST-PACKAGE");
    assert.equal(details?.detail?.totalCents, 11000);
    assert.doesNotMatch(
      JSON.stringify([history, details]),
      /agencyFee|commission|internalCost|gfeNotes|private-|referralMetadata|guestHash|companyId|@example/,
    );
    await db.order.update({
      where: { id: order.id },
      data: { shippingCarrier: null, shippingTrackingCode: null, shippedAt: null },
    });
    await assert.rejects(
      reserveStoreOrder({ ...repeat, email: "changed@example.test" }, identity),
      /identity/,
    );
    console.log(
      "PASS account isolates brand and customer, exposes tracking and receipt only and blocks changed checkout email",
    );
    await assert.rejects(
      reserveStoreOrder({ ...repeat, code: "@partner-c", revision: 1 }, identity),
      /identity/,
    );
    const brandRepeat = await reserveStoreOrder(
      { ...repeat, code: "@partner-b", requestId: randomUUID() },
      identity,
    );
    assert.equal(brandRepeat.order.consultantProfileId, agent.id);
    assert.equal(brandRepeat.order.commissionPoolCents, 3600);
    const second = await reserveStoreOrder(repeat, identity);
    assert.equal(second.order.consultantProfileId, agent.id);
    assert.equal(second.order.agencyFeeCents, 500);
    await visitChecks(code, order.id, identity);
    for (let i = 0; i < 2; i++) {
      const res = await event("charge.refunded", {
        object: "charge",
        id: chargeId,
        payment_intent: intentId,
        currency: "usd",
        paid: true,
        captured: true,
        amount: 11000,
        amount_refunded: 11000,
        livemode: false,
        metadata,
      });
      assert.equal(res.status, 200);
    }
    assert.equal(
      await db.agencyFeeTransaction.count({
        where: { orderId: order.id, status: "REVERSED", amountCents: 500 },
      }),
      1,
    );
    assert.equal(calls.filter((c) => c.path.endsWith("reversals")).length, 1);
    assert.equal((await readAccount(code, identity, 1, order.id))!.detail!.paymentStatus, "REFUNDED");
    assert.equal(
      (await db.storeConsultation.findUniqueOrThrow({ where: { orderId: order.id } })).state,
      "STOPPED",
    );
    delete process.env.PORTAL_STORE_QUALIPHY;
    delete process.env.PORTAL_STORE_ACCOUNTS;
    assert.equal(await readAccount(code, identity), null);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).agencyFeeStatus, "REVERSED");
    console.log(
      "PASS verified repeat customer retains seller, brand link keeps seller, competing catalog blocked, one full refund and one fee reversal",
    );
  } finally {
    transport.makeRequest = original;
  }
}
