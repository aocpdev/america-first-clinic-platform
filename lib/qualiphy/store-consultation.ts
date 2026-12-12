import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Prisma, StoreConsultation } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { companyAdminUserIds, notifyUsers } from "@/lib/notifications";
import { portalBaseUrl } from "@/lib/urls";
import { sendQualiphyExamInvite } from "./invites";
import { consultationMode, managedVisit } from "./store-mode";
import { accountsEnabled, customerFor } from "@/lib/partners/store-account";
import { resolveStore } from "@/lib/partners/store";

type Tx = Prisma.TransactionClient;
const digest = (key: string) => createHash("sha256").update(key).digest("hex");
type Identity = Parameters<typeof customerFor>[2];
const meeting = (url: string | null) => {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.origin === "https://app.qualiphy.me" &&
      !u.username &&
      !u.password &&
      /^\/meeting\/.+/.test(u.pathname)
      ? u.href
      : null;
  } catch {
    return null;
  }
};
async function locked(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id}::uuid FOR UPDATE`;
  return tx.order.findUnique({
    where: { id },
    select: {
      id: true,
      companyId: true,
      customerId: true,
      partnerProfileId: true,
      referralSource: true,
      referralMetadata: true,
      orderStatus: true,
      paymentStatus: true,
      paymentProviderCode: true,
      orderPipelineStage: true,
      commissionStatus: true,
      totalCents: true,
      shippedAt: true,
      shippingTrackingCode: true,
      createdAt: true,
      storeConsultation: true,
      paymentTransactions: {
        where: { status: { in: ["CAPTURED", "REFUNDED"] } },
        select: { companyId: true, providerCode: true, status: true, amountCents: true, rawEvent: true },
      },
    },
  });
}
type Order = NonNullable<Awaited<ReturnType<typeof locked>>>;
function active(order: Order | null): order is Order & { storeConsultation: StoreConsultation } {
  const visit = order?.storeConsultation;
  const payment = order?.paymentTransactions[0];
  const record = payment?.rawEvent as { source?: string; livemode?: boolean } | null;
  return !!(
    order &&
    visit &&
    visit.mode === consultationMode() &&
    managedVisit(order) &&
    visit.examId === 5359 &&
    order.paymentStatus === "CAPTURED" &&
    order.orderStatus === "PROCESSING" &&
    !order.shippedAt &&
    !["SHIPPED", "DEFERRED"].includes(order.orderPipelineStage) &&
    order.paymentProviderCode === "stripe" &&
    order.paymentTransactions.length === 1 &&
    payment?.status === "CAPTURED" &&
    payment.companyId === order.companyId &&
    payment.amountCents === order.totalCents &&
    payment.providerCode === "stripe" &&
    record?.source === "portal_v1" &&
    record.livemode === false
  );
}
async function log(tx: Tx, o: Order, action: string) {
  await tx.activityLog.create({
    data: { companyId: o.companyId, customerId: o.customerId, action, metadata: { orderId: o.id } },
  });
}
export async function reviewVisit(tx: Tx, o: Pick<Order, "companyId" | "id">, body: string) {
  const admins = await companyAdminUserIds(tx, o.companyId);
  await notifyUsers(
    tx,
    admins.map((userId) => ({
      userId,
      title: "Urgent · Store order review",
      body,
      metadata: { type: "order_qualiphy", orderId: o.id },
    })),
  );
}
async function advance(tx: Tx, o: Order, stage: string, reject = false) {
  if (o.orderPipelineStage === stage) return;
  const now = new Date();
  await tx.order.update({
    where: { id: o.id },
    data: {
      orderPipelineStage: stage,
      orderPipelineUpdatedAt: now,
      ...(reject && o.commissionStatus !== "PAID" ? { commissionStatus: "REJECTED" } : {}),
    },
  });
  // A late update for an older purchase must not replace the latest customer stage.
  const latest = await tx.order.findFirst({
    where: {
      companyId: o.companyId,
      customerId: o.customerId,
      paymentStatus: { in: ["CAPTURED", "REFUNDED"] },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (latest?.id === o.id)
    await tx.customer.updateMany({
      where: { id: o.customerId, companyId: o.companyId },
      data: { pipelineStage: stage, pipelineUpdatedAt: now },
    });
  if (reject) {
    const unpaid = {
      orderId: o.id,
      status: { in: ["PENDING", "APPROVED"] as ("PENDING" | "APPROVED")[] },
      paidAt: null,
    };
    await tx.commission.updateMany({ where: unpaid, data: { status: "REJECTED" } });
    await tx.commissionSplit.updateMany({
      where: { ...unpaid, payoutTransfer: null },
      data: { status: "REJECTED" },
    });
    await reviewVisit(tx, o, "Hold fulfillment. Review the full refund and any payouts for this order.");
  }
  await log(tx, o, "STORE_CONSULTATION_" + stage);
}

async function flagInvitation(tx: Tx, o: Order) {
  await tx.storeConsultation.update({ where: { orderId: o.id }, data: { state: "REVIEW" } });
  await log(tx, o, "STORE_CONSULTATION_INVITE_REVIEW");
  await reviewVisit(
    tx,
    o,
    "Check the invitation with Qualiphy before retrying. Do not charge the customer again.",
  );
}

// One reservation per paid order. Never retry a POST with an uncertain outcome.
export async function prepareVisit(id: string, send = sendQualiphyExamInvite) {
  const mode = consultationMode();
  if (!mode) return;
  const token = randomBytes(32).toString("hex");
  const claim = await prisma.$transaction(async (tx) => {
    const o = await locked(tx, id);
    if (!active(o) || o.orderPipelineStage !== "NEW_SALE") return null;
    if (
      o.storeConsultation.state === "SENDING" &&
      Date.now() - o.storeConsultation.updatedAt.getTime() > 120000
    ) {
      await flagInvitation(tx, o);
    }
    if (o.storeConsultation.state !== "WAITING") return null;
    await tx.storeConsultation.update({
      where: { orderId: id },
      data: { state: "SENDING", callbackDigest: digest(token) },
    });
    return { orderId: id, companyId: o.companyId, customerId: o.customerId };
  });
  if (!claim) return;
  try {
    const result =
      mode === "demo"
        ? { meetingUrl: null, patientExams: [{ patientExamId: randomUUID(), examId: 5359 }] }
        : await send({
            examId: 5359,
            firstName: "Test",
            lastName: "Approve",
            dob: "1990-06-30",
            email: "test@example.test",
            phoneNumber: "+15555550100",
            state: "TE",
            teleState: "TE",
            webhookUrl: portalBaseUrl() + "/api/webhooks/qualiphy?visit=" + token,
            additionalData: {
              ...claim,
              source: "portal_store",
              is_test: true,
              test_mode: true,
              environment: "test",
            },
          });
    const exam = result.patientExams[0];
    const url = meeting(result.meetingUrl);
    if (
      result.patientExams.length !== 1 ||
      String(exam.examId) !== "5359" ||
      !String(exam.patientExamId).trim() ||
      (!url && mode !== "demo")
    )
      throw Error("Invalid invitation");
    await prisma.$transaction(async (tx) => {
      const o = await locked(tx, id);
      if (!active(o) || o.storeConsultation.state !== "SENDING" || o.orderPipelineStage !== "NEW_SALE")
        throw Error("Check status");
      await tx.storeConsultation.update({
        where: { orderId: id },
        data: { patientExamId: String(exam.patientExamId), meetingUrl: url, state: "READY" },
      });
      await advance(tx, o, "GFE");
    });
  } catch {
    await prisma.$transaction(async (tx) => {
      const o = await locked(tx, id);
      if (o?.storeConsultation?.state !== "SENDING") return;
      await flagInvitation(tx, o);
    });
  }
}

const key = z.union([z.number().int().positive(), z.string().trim().min(1).max(160)]).transform(String);
const webhook = z.object({
  event: z
    .union([z.number(), z.string().regex(/^[123]$/)])
    .transform(Number)
    .pipe(z.number().int().min(1).max(3)),
  patient_exam_id: key,
  exam_id: key.optional(),
  exam_status: z.string().nullish(),
  rx_status: z.string().nullish(),
  tracking_number: z.string().trim().max(128).nullish(),
  delivery_service: z.string().max(120).nullish(),
  additional_data: z.unknown().optional(),
});
function carrier(input: string) {
  const value = input.toLowerCase();
  return ["fedex", "usps", "ups", "dhl"].find((c) => value.includes(c)) ?? "other";
}
type Event = z.infer<typeof webhook>;
async function applyEvent(tx: Tx, o: Order & { storeConsultation: StoreConsultation }, data: Event) {
  const visit = o.storeConsultation;
  const state = visit.state;
  if (!["READY", "MISSED", "MEDICAL_REVIEW", "APPROVED"].includes(state)) return;
  const status = data.exam_status?.trim().toLowerCase();
  const patch: Prisma.StoreConsultationUpdateInput = {};
  if (data.event === 1) {
    if (state === "APPROVED" || !["GFE", "MEDICAL_REVIEW"].includes(o.orderPipelineStage)) return;
    const next =
      status === "approved"
        ? "APPROVED"
        : status === "deferred to medical director"
          ? "MEDICAL_REVIEW"
          : ["rejected", "na", "n/a", "not applicable"].includes(status ?? "")
            ? "REFUND_REQUIRED"
            : status === "missed"
              ? "MISSED"
              : null;
    if (!next || state === next || (state === "MEDICAL_REVIEW" && next === "MISSED")) return;
    patch.state = next;
    patch.meetingUrl = null;
    if (next === "MISSED") {
      await reviewVisit(tx, o, "Help the customer reschedule the missed consultation.");
      await log(tx, o, "STORE_CONSULTATION_MISSED");
    }
  } else if (data.event === 2) {
    if (
      visit.rxConfirmed ||
      status !== "approved" ||
      data.rx_status?.trim().toLowerCase() !== "pharmacy confirmed"
    )
      return;
    patch.rxConfirmed = true;
  } else {
    if (!data.tracking_number || visit.tracking || o.shippingTrackingCode) return;
    patch.tracking = data.tracking_number;
    patch.carrier = carrier(data.delivery_service ?? "");
  }
  const next = await tx.storeConsultation.update({ where: { orderId: o.id }, data: patch });
  if (next.state === "REFUND_REQUIRED") return advance(tx, o, "DEFERRED", true);
  if (next.state === "MEDICAL_REVIEW") return advance(tx, o, "MEDICAL_REVIEW");
  // Keep out-of-order pharmacy updates private until the consultation is approved.
  if (next.state !== "APPROVED") return;
  if (next.tracking && !o.shippingTrackingCode) {
    await tx.order.update({
      where: { id: o.id },
      data: { shippingTrackingCode: next.tracking, shippingCarrier: next.carrier },
    });
    // Actual shipment and payout approval remain with the fulfillment team.
    await advance(tx, o, "FULFILLMENT");
  } else if (o.orderPipelineStage !== "FULFILLMENT") {
    await advance(tx, o, next.rxConfirmed ? "PRESCRIPTION_CONFIRMED" : "APPROVAL");
  }
}

export async function receiveVisit(token: string, raw: unknown) {
  if (!consultationMode() || !/^[a-f0-9]{64}$/.test(token)) return 403;
  const parsed = webhook.safeParse(raw);
  if (!parsed.success) return 400;
  const data = parsed.data;
  const hash = digest(token);
  return prisma.$transaction(async (tx) => {
    const hit = await tx.storeConsultation.findUnique({
      where: { callbackDigest: hash },
      select: { orderId: true },
    });
    if (!hit) return 403;
    const o = await locked(tx, hit.orderId);
    if (!active(o)) return 200;
    if (o.storeConsultation.state === "SENDING") return 503;
    if (
      o.storeConsultation.callbackDigest !== hash ||
      o.storeConsultation.patientExamId !== data.patient_exam_id ||
      (data.exam_id && data.exam_id !== String(o.storeConsultation.examId))
    )
      return 403;
    if (data.additional_data != null) {
      let extra = data.additional_data;
      if (typeof extra === "string") {
        try {
          extra = JSON.parse(extra);
        } catch {
          return 403;
        }
      }
      const values = extra as Record<string, unknown> | null;
      if (
        !values ||
        values.orderId !== o.id ||
        values.companyId !== o.companyId ||
        values.customerId !== o.customerId ||
        values.environment !== "test" ||
        values.is_test !== true ||
        values.test_mode !== true
      )
        return 403;
    }
    await applyEvent(tx, o, data);
    return 200;
  });
}

export async function openVisit(code: string, id: string, identity: Identity, completeDemo = false) {
  if (!accountsEnabled() || !consultationMode() || !identity || !z.string().uuid().safeParse(id).success)
    return null;
  return prisma.$transaction(async (tx) => {
    const ref = await resolveStore(tx, code);
    const buyer = ref && (await customerFor(tx, ref.owner, identity));
    if (!buyer) return null;
    const o = await locked(tx, id);
    if (
      !active(o) ||
      o.companyId !== buyer.companyId ||
      o.customerId !== buyer.id ||
      o.partnerProfileId !== buyer.partnerProfileId ||
      o.orderPipelineStage !== "GFE" ||
      o.storeConsultation.state !== "READY"
    )
      return null;
    if (o.storeConsultation.mode === "demo") {
      if (completeDemo)
        await applyEvent(tx, o, {
          event: 1,
          patient_exam_id: o.storeConsultation.patientExamId!,
          exam_status: "Deferred to Medical Director",
        });
      return "demo";
    }
    return completeDemo ? null : meeting(o.storeConsultation.meetingUrl);
  });
}
