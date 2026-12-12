import assert from "node:assert/strict";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { prisma as db } from "../../lib/db/prisma";
import { readAccount } from "../../lib/partners/store-account";
import { openVisit, prepareVisit } from "../../lib/qualiphy/store-consultation";
import { consultationMode, allowManualStage } from "../../lib/qualiphy/store-mode";
import { POST } from "../../app/api/webhooks/qualiphy/route";

export async function visitChecks(
  code: string,
  orderId: string,
  identity: { id: string; email: string; email_confirmed_at: string },
) {
  assert.equal(process.env.NODE_OPTIONS, "--require=./scripts/tests/portal-offline.cjs");
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(order.orderPipelineStage, "GFE");
  assert.equal(allowManualStage(order, "SHIPPED"), false);
  assert.equal(
    await db.activityLog.count({
      where: { action: "STORE_CONSULTATION_GFE", metadata: { path: ["orderId"], equals: orderId } },
    }),
    1,
  );
  assert.equal(await openVisit(code, orderId, null), null);
  assert.equal(await openVisit(code, orderId, { ...identity, id: randomUUID() }), null);
  assert.equal(await openVisit("@partner-c", orderId, identity), null);
  assert.equal(await openVisit(code, orderId, identity), "demo");
  assert.equal(await openVisit(code, orderId, identity, true), "demo");
  assert.equal(await openVisit(code, orderId, identity), null);
  assert.equal((await readAccount(code, identity, 1, orderId))?.detail?.visit, "MEDICAL_REVIEW");
  console.log(
    "PASS signed Stripe replay produces one consultation, linked customer only, demo review refreshes order",
  );

  const { companyId, customerId, partnerProfileId } = order;
  async function sale() {
    const id = randomUUID();
    await db.order.create({
      data: {
        id,
        companyId,
        customerId,
        partnerProfileId,
        referralSource: "portal_store",
        referralMetadata: { store: { consultation: true } },
        paymentStatus: "CAPTURED",
        orderStatus: "PROCESSING",
        paymentProviderCode: "stripe",
        orderPipelineStage: "NEW_SALE",
        subtotalCents: 100,
        totalCents: 100,
        storeConsultation: { create: { mode: "test", examId: 5359 } },
        paymentTransactions: {
          create: {
            companyId,
            providerCode: "stripe",
            amountCents: 100,
            status: "CAPTURED",
            eventType: "checkout.session.completed",
            rawEvent: { source: "portal_v1", livemode: false },
          },
        },
      },
    });
    return id;
  }
  process.env.PORTAL_STORE_QUALIPHY = "test";
  process.env.VERCEL_ENV = "production";
  assert.equal(consultationMode(), null);
  process.env.VERCEL_ENV = "preview";
  process.env.NEXT_PUBLIC_PORTAL_URL = "https://isolated-fixture.vercel.app";
  process.env.QUALIPHY_TEST_API_KEY = randomUUID();
  const id = await sale();
  let sends = 0,
    url = "";
  const callback = async (link: string, body: object) =>
    POST(new Request(link, { method: "POST", body: JSON.stringify(body) }));
  const approved = { event: 1, exam_status: "Approved", patient_exam_id: "1234" };
  const meetingUrl = "https://app.qualiphy.me/meeting/" + randomUUID();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (endpoint, init) => {
      sends++;
      assert.equal(endpoint, "https://api.qualiphy.me/api/exam_invite");
      const input = JSON.parse(String(init?.body));
      assert.deepEqual([input.state, input.tele_state, input.exams], ["TE", "TE", [5359]]);
      assert.equal(input.email, "test@example.test");
      assert.ok(!JSON.stringify(input).includes(identity.email));
      url = input.webhook_url;
      assert.equal((await callback(url, approved)).status, 503);
      return Response.json({
        meeting_url: meetingUrl,
        patient_exams: [{ patient_exam_id: 1234, exam_id: 5359 }],
      });
    };
    await Promise.all([prepareVisit(id), prepareVisit(id), prepareVisit(id)]);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(sends, 1);
  assert.equal(await openVisit(code, id, identity), meetingUrl);
  const account = JSON.stringify(await readAccount(code, identity, 1, id));
  assert.doesNotMatch(account, /callbackDigest|meetingUrl|qualiphy.me|patientExamId/);
  const stage = async (key = id) => db.order.findUniqueOrThrow({ where: { id: key } });
  assert.equal((await callback(url, { ...approved, patient_exam_id: "other" })).status, 403);
  assert.equal(
    (await callback(url, { ...approved, additional_data: { orderId: randomUUID() } })).status,
    403,
  );
  assert.equal((await callback(url.slice(0, -64) + randomBytes(32).toString("hex"), approved)).status, 403);
  assert.equal((await callback(url, { ...approved, exam_status: "unknown" })).status, 200);
  assert.equal((await stage()).orderPipelineStage, "GFE");
  const tracking = {
    event: 3,
    patient_exam_id: 1234,
    tracking_number: "TRACK-FIXTURE",
    delivery_service: "USPS",
  };
  await callback(url, tracking);
  assert.equal((await stage()).shippingTrackingCode, null);
  const medical = { ...approved, exam_status: "Deferred to Medical Director" };
  await Promise.all([callback(url, medical), callback(url, medical)]);
  assert.equal((await stage()).orderPipelineStage, "MEDICAL_REVIEW");
  assert.equal(await openVisit(code, id, identity), null);
  await Promise.all([callback(url, approved), callback(url, approved)]);
  await callback(url, medical);
  const fulfilled = await stage();
  assert.deepEqual(
    [
      fulfilled.orderPipelineStage,
      fulfilled.shippingTrackingCode,
      fulfilled.shippingCarrier,
      fulfilled.shippedAt,
      fulfilled.commissionStatus,
    ],
    ["FULFILLMENT", "TRACK-FIXTURE", "usps", null, "PENDING"],
  );
  assert.equal(allowManualStage(fulfilled, "SHIPPED"), true);
  console.log(
    "PASS Qualiphy request uses test state and exam only, callback authentication, out-of-order tracking and concurrent replay",
  );
  async function fixture() {
    const key = await sale();
    const token = randomBytes(32).toString("hex");
    const visitId = randomUUID();
    await db.storeConsultation.update({
      where: { orderId: key },
      data: {
        state: "READY",
        patientExamId: visitId,
        callbackDigest: createHash("sha256").update(token).digest("hex"),
      },
    });
    await db.order.update({ where: { id: key }, data: { orderPipelineStage: "GFE" } });
    return {
      key,
      post: (fields: object) =>
        callback(url.slice(0, -64) + token, { ...approved, ...fields, patient_exam_id: visitId }),
    };
  }
  const rx = await fixture();
  await rx.post({});
  assert.equal((await stage(rx.key)).orderPipelineStage, "APPROVAL");
  await rx.post({ event: 2, rx_status: "Pharmacy Confirmed" });
  assert.equal((await stage(rx.key)).orderPipelineStage, "PRESCRIPTION_CONFIRMED");
  await db.order.update({ where: { id: rx.key }, data: { shippingTrackingCode: "MANUAL" } });
  await rx.post(tracking);
  assert.equal((await stage(rx.key)).shippingTrackingCode, "MANUAL");
  const refused = await fixture();
  await refused.post({ exam_status: "Rejected" });
  await refused.post({});
  const held = await stage(refused.key);
  assert.deepEqual(
    [held.orderPipelineStage, held.paymentStatus, held.commissionStatus],
    ["DEFERRED", "CAPTURED", "REJECTED"],
  );
  assert.equal((await readAccount(code, identity, 1, refused.key))?.detail?.visit, "REFUND_REQUIRED");
  const missed = await fixture();
  await missed.post({ exam_status: "Missed" });
  assert.equal((await readAccount(code, identity, 1, missed.key))?.detail?.visit, "MISSED");
  for (const patch of [
    { orderStatus: "CANCELLED" as const },
    { paymentStatus: "REFUNDED" as const },
    { shippedAt: new Date() },
  ]) {
    const stale = await fixture();
    await db.order.update({ where: { id: stale.key }, data: patch });
    await stale.post({});
    assert.equal((await stage(stale.key)).orderPipelineStage, "GFE");
  }
  const stuck = await sale();
  await db.storeConsultation.update({
    where: { orderId: stuck },
    data: { state: "SENDING", updatedAt: new Date(Date.now() - 150000) },
  });
  await Promise.all([prepareVisit(stuck), prepareVisit(stuck)]);
  assert.equal((await db.storeConsultation.findUniqueOrThrow({ where: { orderId: stuck } })).state, "REVIEW");
  assert.equal(
    await db.activityLog.count({
      where: { action: "STORE_CONSULTATION_INVITE_REVIEW", metadata: { path: ["orderId"], equals: stuck } },
    }),
    1,
  );
  const broken = await sale();
  let attempts = 0;
  const fail = async () => {
    attempts++;
    throw Error("simulated timeout");
  };
  await prepareVisit(broken, fail);
  await prepareVisit(broken, fail);
  assert.equal(attempts, 1);
  assert.equal((await readAccount(code, identity, 1, broken))?.detail?.visit, "REVIEW");
  console.log(
    "PASS approval, pharmacy, manual tracking, denial, missed visit, refund, cancellation, shipment and timeout recovery",
  );
  delete process.env.VERCEL_ENV;
  delete process.env.NEXT_PUBLIC_PORTAL_URL;
  delete process.env.QUALIPHY_TEST_API_KEY;
  process.env.PORTAL_STORE_QUALIPHY = "demo";
}
