import {managedVisit} from "@/lib/qualiphy/store-mode";
import { receiveVisit } from "@/lib/qualiphy/store-consultation";
import { createHash } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { companyAdminUserIds, notifyUsers, orderRecipientUserIds, personDisplayName } from "@/lib/notifications";
import { carrierTrackingUrl } from "@/lib/orders/tracking";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";

function record(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : null;
}

function parseAdditionalData(value: unknown) {
  if (!value) return null;
  if (typeof value === "object") return record(value);
  if (typeof value !== "string") return null;

  try {
    return record(JSON.parse(value));
  } catch {
    return null;
  }
}

function booleanValue(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.toLowerCase() === "true";
  return false;
}

function metadataObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

function normalizedExamStatus(value: unknown) {
  return stringValue(value).toLowerCase();
}

function nextStageForConsultation(status: string) {
  if (status === "approved") return "APPROVAL";
  if (status === "deferred to medical director") return "MEDICAL_REVIEW";
  if (status === "rejected" || status === "na" || status === "n/a" || status === "not applicable") return "DEFERRED";
  return "GFE";
}

function carrierFromPayload(value: unknown) {
  const service = stringValue(value).toLowerCase();
  if (service.includes("ups")) return "ups";
  if (service.includes("fedex")) return "fedex";
  if (service.includes("usps")) return "usps";
  if (service.includes("dhl")) return "dhl";
  return "other";
}

function qualiphyNotificationCopy(event: number | null, stage: string | null, customerName: string) {
  if (event === 1 && stage === "APPROVAL") {
    return {
      title: "Exam approved",
      body: `${customerName}'s Qualiphy exam was approved. The order is ready for prescription handling.`
    };
  }

  if (event === 1 && stage === "MEDICAL_REVIEW") {
    return {
      title: "Medical review needed",
      body: `${customerName}'s Qualiphy exam was deferred to medical review.`
    };
  }

  if (event === 1 && stage === "DEFERRED") {
    return {
      title: "Exam deferred",
      body: `${customerName}'s Qualiphy exam was deferred. Review the order before taking the next step.`
    };
  }

  if (event === 2) {
    return {
      title: "Prescription confirmed",
      body: `Qualiphy confirmed ${customerName}'s prescription.`
    };
  }

  if (event === 3) {
    return {
      title: "Tracking received",
      body: `Qualiphy sent tracking for ${customerName}'s order.`
    };
  }

  return {
    title: "Qualiphy update received",
    body: `${customerName}'s order was updated from Qualiphy.`
  };
}

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null);
  const secret = new URL(request.url).searchParams.get("visit");
  if(secret!==null){
    try{
      const status=await receiveVisit(secret,payload);
      return NextResponse.json({ok:status===200},{status});
    }catch{return NextResponse.json({ok:false},{status:503})}
  }
  const body = record(payload);

  if (!body) {
    return NextResponse.json({ ok: true });
  }

  const additionalData = parseAdditionalData(body.additional_data);
  const orderId = stringValue(additionalData?.orderId);

  if (!z.string().uuid().safeParse(orderId).success) {
    return NextResponse.json({ ok: true, received: true, skipped: "missing_order_id" });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      consultantProfile: {
        include: {
          partnerProfile: true,
          managerProfile: true,
          groupLeaderProfile: { include: { managerProfile: true } }
        }
      },
      partnerProfile: true,
      managerProfile: true,
      groupLeaderProfile: { include: { managerProfile: true } }
    }
  });

  if (!order) {
    return NextResponse.json({ ok: true, received: true, skipped: "order_not_found" });
  }

  if(managedVisit(order))return NextResponse.json({error:"Unverified consultation"},{status:403});
  const event = numberValue(body.event);
  const now = new Date();
  const existingMetadata = metadataObject(order.referralMetadata);
  const existingQualiphy = metadataObject(existingMetadata.qualiphy);
  const existingEvents = Array.isArray(existingQualiphy.events) ? existingQualiphy.events : [];
  const invite = record(existingQualiphy.invite);
  const patientExamId = body.patient_exam_id;
  const token = stringValue(additionalData?.callbackToken);
  const isTest = existingQualiphy.isTest === true;
  // Only accept callbacks correlated to the invitation. Earlier invitations
  // lack the per-invite secret and need manual verification before rollout.
  if (!invite?.callbackDigest || !token || createHash("sha256").update(token).digest("hex") !== invite.callbackDigest ||
      additionalData?.companyId !== order.companyId || additionalData.customerId !== order.customerId ||
      additionalData.environment !== (isTest ? "test" : "live") ||
      booleanValue(additionalData.is_test) !== isTest || booleanValue(additionalData.test_mode) !== isTest ||
      (typeof patientExamId !== "string" && typeof patientExamId !== "number") ||
      invite.patientExamId == null || String(patientExamId) !== String(invite.patientExamId)) {
    return NextResponse.json({ error: "Unverified consultation" }, { status: 403 });
  }
  if (!event || ![1, 2, 3].includes(event) || order.paymentStatus !== "CAPTURED" || order.shippedAt ||
      ["SHIPPED", "DEFERRED"].includes(order.orderPipelineStage) || ["REFUNDED", "CANCELLED"].includes(order.orderStatus) ||
      (event === 1 && ["PRESCRIPTION_CONFIRMED", "FULFILLMENT"].includes(order.orderPipelineStage)) ||
      (event === 2 && order.orderPipelineStage === "FULFILLMENT")) {
    return NextResponse.json({ ok: true, skipped: "inactive_or_late" });
  }
  const examStatus = stringValue(body.exam_status);
  const rxStatus = stringValue(body.rx_status);
  const fingerprint = createHash("sha256").update(JSON.stringify([event, patientExamId, examStatus, rxStatus,
    stringValue(body.tracking_number), stringValue(body.delivery_service), stringValue(body.exam_url)])).digest("hex");
  if (existingEvents.some(item => record(item)?.fingerprint === fingerprint)) {
    return NextResponse.json({ ok: true, skipped: "duplicate" });
  }

  const qualiphy = {
    ...existingQualiphy,
    isTest,
    environment: isTest ? "test" : existingQualiphy.environment || "live",
    patientExamId,
    lastEvent: event,
    lastStatus: examStatus || rxStatus || null,
    lastWebhookAt: now.toISOString(),
    events: [
      ...existingEvents,
      {
        event,
        receivedAt: now.toISOString(),
        examStatus: examStatus || null,
        rxStatus: rxStatus || null,
        patientExamId,
        isTest,
        fingerprint
      }
    ]
  };

  const nextData: Prisma.OrderUpdateInput = {
    referralMetadata: {
      ...existingMetadata,
      qualiphy
    }
  };

  let nextStage: string | null = null;
  let outboundEvent: string | null = null;

  if (event === 1) {
    nextStage = nextStageForConsultation(normalizedExamStatus(body.exam_status));
    outboundEvent = "qualiphy.consultation_complete";
    nextData.orderPipelineStage = nextStage;
    nextData.orderPipelineUpdatedAt = now;
    if (nextStage === "APPROVAL" || nextStage === "MEDICAL_REVIEW" || nextStage === "GFE") {
      nextData.orderStatus = "PROCESSING";
    }
    if (nextStage === "DEFERRED") {
      nextData.commissionStatus = "REJECTED";
    }
    const examUrl = stringValue(body.exam_url);
    if (examUrl) {
      nextData.gfeDocumentUrl = examUrl;
      nextData.gfeStoredAt = now;
    }
  }

  if (event === 2) {
    nextStage = "PRESCRIPTION_CONFIRMED";
    outboundEvent = "qualiphy.prescription_confirmed";
    nextData.orderPipelineStage = nextStage;
    nextData.orderPipelineUpdatedAt = now;
    nextData.orderStatus = "PROCESSING";
    nextData.prescriptionNotes = "Prescription confirmed by Qualiphy. See referral metadata for payload details.";
    nextData.prescriptionStoredAt = now;
  }

  if (event === 3) {
    const trackingNumber = stringValue(body.tracking_number);
    nextStage = "FULFILLMENT";
    outboundEvent = "qualiphy.prescription_tracking";
    nextData.orderPipelineStage = nextStage;
    nextData.orderPipelineUpdatedAt = now;
    nextData.orderStatus = "PROCESSING";
    if (trackingNumber) {
      nextData.shippingTrackingCode = trackingNumber;
      nextData.shippingCarrier = carrierFromPayload(body.delivery_service);
      nextData.shippedAt = now;
    }
  }

  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id, updatedAt: order.updatedAt, paymentStatus: "CAPTURED" },
      data: nextData
    }),
    ...(nextStage === "DEFERRED" ? [
      prisma.commission.updateMany({ where: { orderId: order.id, status: { in: ["PENDING", "APPROVED"] }, paidAt: null }, data: { status: "REJECTED" } }),
      prisma.commissionSplit.updateMany({ where: { orderId: order.id, status: { in: ["PENDING", "APPROVED"] }, paidAt: null }, data: { status: "REJECTED" } })
    ] : []),
    ...(nextStage
      ? [
          prisma.customer.update({
            where: { id: order.customerId },
            data: {
              pipelineStage: nextStage,
              pipelineUpdatedAt: now
            }
          })
        ]
      : []),
    prisma.activityLog.create({
      data: {
        companyId: order.companyId,
        customerId: order.customerId,
        action: "QUALIPHY_WEBHOOK_RECEIVED",
        metadata: {
          orderId: order.id,
          event,
          stage: nextStage,
          patientExamId,
          examStatus: examStatus || null,
          rxStatus: rxStatus || null
        }
      }
    })
  ]);

  if (nextStage) {
    const customerName = personDisplayName(order.customer);
    const copy = qualiphyNotificationCopy(event, nextStage, customerName);
    const title = isTest ? `Test: ${copy.title}` : copy.title;
    const adminIds = await companyAdminUserIds(prisma, order.companyId);
    const trackingNumber = stringValue(body.tracking_number);
    const carrier = trackingNumber ? carrierFromPayload(body.delivery_service) : null;

    await notifyUsers(prisma, [
      ...adminIds.map((userId) => ({
        userId,
        title,
        body: copy.body,
        metadata: {
          type: "order_qualiphy",
          orderId: order.id,
          customerId: order.customerId,
          stage: nextStage,
          event,
          patientExamId,
          examStatus: examStatus || null,
          rxStatus: rxStatus || null,
          isTest,
          trackingCode: trackingNumber || null,
          trackingUrl: trackingNumber && carrier ? carrierTrackingUrl(carrier, trackingNumber) : null
        }
      })),
      ...orderRecipientUserIds(order).map((userId) => ({
        userId,
        title,
        body: copy.body,
        metadata: {
          type: "order_qualiphy",
          orderId: order.id,
          customerId: order.customerId,
          stage: nextStage,
          event,
          patientExamId,
          examStatus: examStatus || null,
          rxStatus: rxStatus || null,
          isTest,
          trackingCode: trackingNumber || null,
          trackingUrl: trackingNumber && carrier ? carrierTrackingUrl(carrier, trackingNumber) : null
        }
      }))
    ]);
  }

  if (outboundEvent) {
    await dispatchWebhookEvent({
      companyId: order.companyId,
      partnerProfileId: order.partnerProfileId,
      eventType: outboundEvent,
      payload: {
        orderId: order.id,
        customerId: order.customerId,
        customerName: [order.customer.firstName, order.customer.lastName].filter(Boolean).join(" ").trim() || order.customer.email,
        customerEmail: order.customer.email,
        event,
        stage: nextStage,
        patientExamId,
        examStatus: examStatus || null,
        rxStatus: rxStatus || null,
        meetingUrl: stringValue(record(existingQualiphy.invite)?.meetingUrl) || null,
        trackingNumber: stringValue(body.tracking_number) || null,
        isTest
      }
    });
  }

  return NextResponse.json({ ok: true });
}
