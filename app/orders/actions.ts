"use server";

import { allowManualStage, managedVisit } from "@/lib/qualiphy/store-mode";
import { assignedScope } from "@/lib/orders/access";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/db/prisma";
import { moneyFromCents, notifyUsers, orderRecipientUserIds, personDisplayName } from "@/lib/notifications";
import { refundDeferredOrder } from "@/lib/payments/portal-refund";
import { phoneForWebhook } from "@/lib/phone";
import { carrierTrackingUrl, normalizeCarrier } from "@/lib/orders/tracking";
import { isOrderPipelineStage, orderPipelineLabel } from "@/lib/sales/pipeline";
import { orderReceiptUrl } from "@/lib/payments/short-links";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";

function personName(person: { firstName: string | null; lastName: string | null; email?: string }) {
  return [person.firstName, person.lastName].filter(Boolean).join(" ").trim() || person.email || "Customer";
}

function returnPathForRole(role: string, orderId: string) {
  if (role === "CONSULTANT") return `/consultant/orders/${orderId}`;
  if (role === "MANAGER") return `/manager/orders/${orderId}`;
  if (role === "PARTNER" || role === "GROUP_LEADER") return `/partner/orders/${orderId}`;
  return `/admin/orders/${orderId}`;
}

function canManageClinicalPipeline(role: string) {
  return role === "SUPER_ADMIN" || role === "COMPANY_ADMIN";
}

async function ensureOrderAccess(user: Awaited<ReturnType<typeof requireUser>>, orderId: string) {
  if (!user.companyId) return null;

  return prisma.order.findFirst({
    where: {
      id: orderId,
      ...assignedScope(user)
    },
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
      groupLeaderProfile: { include: { managerProfile: true } },
      paymentTransactions: { where: { status: "REFUNDED" }, select: { id: true }, take: 1 }
    }
  });
}

export async function deleteAdminTestOrder(formData: FormData) {
  const user = await requireUser();
  const orderId = String(formData.get("orderId") || "");

  if (!orderId || !user.companyId || (user.role !== "COMPANY_ADMIN" && user.role !== "SUPER_ADMIN")) {
    redirect("/admin/orders?delete=not_allowed");
  }

  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      companyId: user.companyId
    },
    include: {
      customer: true
    }
  });

  if (!order) {
    redirect("/admin/orders?delete=not_found");
  }

  if (order.paymentStatus === "CAPTURED" || order.paymentStatus === "REFUNDED") {
    redirect(`/admin/orders/${order.id}?delete=captured`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.customerDocument.updateMany({
      where: { orderId: order.id },
      data: { orderId: null }
    });
    await tx.subscription.deleteMany({ where: { orderId: order.id } });
    await tx.discountRedemption.deleteMany({ where: { orderId: order.id } });
    await tx.commissionSplit.deleteMany({ where: { orderId: order.id } });
    await tx.commission.deleteMany({ where: { orderId: order.id } });
    await tx.paymentTransaction.deleteMany({ where: { orderId: order.id } });
    await tx.orderItem.deleteMany({ where: { orderId: order.id } });
    await tx.order.delete({ where: { id: order.id } });
    await tx.activityLog.create({
      data: {
        companyId: order.companyId,
        userId: user.id,
        customerId: order.customerId,
        action: "ADMIN_TEST_ORDER_DELETED",
        metadata: {
          orderId: order.id,
          customerEmail: order.customer.email,
          totalCents: order.totalCents,
          paymentStatus: order.paymentStatus,
          orderStatus: order.orderStatus
        }
      }
    });
  });

  revalidatePath("/admin/orders");
  revalidatePath("/admin/pipeline");
  revalidatePath("/admin/dashboard");
  redirect(`/admin/orders?deleted=${order.id.slice(0, 8).toUpperCase()}`);
}

export async function updateOrderShippingTracking(formData: FormData) {
  const user = await requireUser();
  const orderId = String(formData.get("orderId") || "");
  const returnPath = returnPathForRole(user.role, orderId);

  if (!orderId || !canManageClinicalPipeline(user.role)) {
    redirect(`${returnPath}?tracking=not_allowed`);
  }

  const order = await ensureOrderAccess(user, orderId);
  if (!order) {
    redirect(`${returnPath}?tracking=not_found`);
  }

  if(managedVisit(order)&&order.orderPipelineStage!=="SHIPPED"&&!allowManualStage(order,"FULFILLMENT"))redirect(`${returnPath}?tracking=not_allowed`);
  const action = String(formData.get("trackingAction") || "save");
  const rawCarrier = String(formData.get("shippingCarrier") || "");
  const trackingCode = String(formData.get("shippingTrackingCode") || "").trim();
  const carrier = normalizeCarrier(rawCarrier) || (trackingCode ? "other" : "");
  const now = new Date();

  if (action === "delete") {
    await prisma.$transaction([
      prisma.order.update({
        where: { id: order.id },
        data: {
          shippingCarrier: null,
          shippingTrackingCode: null
        }
      }),
      prisma.activityLog.create({
        data: {
          companyId: order.companyId,
          userId: user.id,
          customerId: order.customerId,
          action: "ORDER_TRACKING_DELETED",
          metadata: {
            orderId: order.id,
            previousCarrier: order.shippingCarrier,
            previousTrackingCode: order.shippingTrackingCode
          }
        }
      })
    ]);

    revalidatePath(returnPath);
    revalidatePath("/admin/orders");
    revalidatePath("/admin/pipeline");
    revalidatePath("/partner/orders");
    revalidatePath("/partner/pipeline");
    revalidatePath("/manager/orders");
    revalidatePath("/manager/pipeline");
    revalidatePath("/consultant/orders");
    revalidatePath("/consultant/pipeline");
    redirect(`${returnPath}?tracking=deleted`);
  }

  if (!trackingCode) {
    redirect(`${returnPath}?tracking=missing_code`);
  }

  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id },
      data: {
        shippingCarrier: carrier,
        shippingTrackingCode: trackingCode,
        shippedAt: order.orderPipelineStage === "SHIPPED" ? (order.shippedAt ?? now) : order.shippedAt
      }
    }),
    prisma.activityLog.create({
      data: {
        companyId: order.companyId,
        userId: user.id,
        customerId: order.customerId,
        action: order.shippingTrackingCode ? "ORDER_TRACKING_UPDATED" : "ORDER_TRACKING_CREATED",
        metadata: {
          orderId: order.id,
          previousCarrier: order.shippingCarrier,
          previousTrackingCode: order.shippingTrackingCode,
          carrier,
          trackingCode,
          trackingUrl: carrierTrackingUrl(carrier, trackingCode)
        }
      }
    })
  ]);

  await dispatchWebhookEvent({
    companyId: order.companyId,
    partnerProfileId: order.partnerProfileId,
    eventType: "shipment.tracking_ready",
    payload: {
      orderId: order.id,
      customerId: order.customerId,
      customerName: personName(order.customer),
      customerEmail: order.customer.email,
      customerPhone: phoneForWebhook(order.customer.phone),
      stage: order.orderPipelineStage,
      carrier,
      trackingCode,
      trackingUrl: carrierTrackingUrl(carrier, trackingCode)
    }
  });

  const customerName = personDisplayName(order.customer);
  await notifyUsers(
    prisma,
    orderRecipientUserIds(order).map((userId) => ({
      userId,
      title: order.shippingTrackingCode ? "Tracking updated" : "Tracking ready",
      body: `${customerName}'s order now has ${carrier.toUpperCase()} tracking ${trackingCode}.`,
      metadata: {
        type: "order_tracking",
        orderId: order.id,
        customerId: order.customerId,
        stage: order.orderPipelineStage,
        carrier,
        trackingCode,
        trackingUrl: carrierTrackingUrl(carrier, trackingCode)
      }
    }))
  );

  revalidatePath(returnPath);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/pipeline");
  revalidatePath("/partner/orders");
  revalidatePath("/partner/pipeline");
  revalidatePath("/manager/orders");
  revalidatePath("/manager/pipeline");
  revalidatePath("/consultant/orders");
  revalidatePath("/consultant/pipeline");
  redirect(`${returnPath}?tracking=saved`);
}

export async function updateOrderPipelineStage(formData: FormData) {
  const user = await requireUser();
  const orderId = String(formData.get("orderId") || "");
  const requestedStage = String(formData.get("orderPipelineStage") || "");
  const returnPath = returnPathForRole(user.role, orderId);

  if (!orderId || !isOrderPipelineStage(requestedStage) || !canManageClinicalPipeline(user.role)) {
    redirect(`${returnPath}?stage=not_allowed`);
  }

  const order = await ensureOrderAccess(user, orderId);
  if (!order) {
    redirect(`${returnPath}?stage=not_found`);
  }
  if (!allowManualStage(order,requestedStage))redirect(`${returnPath}?stage=not_allowed`);
  if (order.paymentStatus === "REFUNDED" || order.orderStatus === "CANCELLED" ||
      (requestedStage === "DEFERRED" && (order.shippedAt || order.orderPipelineStage === "SHIPPED")) ||
      (requestedStage === "SHIPPED" && (order.paymentStatus !== "CAPTURED" || order.paymentTransactions.length ||
        order.commissionStatus === "PAID" || order.commissionStatus === "REJECTED"))) {
    redirect(`${returnPath}?stage=refund_review_required`);
  }

  const now = new Date();
  const prescriptionDocumentUrl = String(formData.get("prescriptionDocumentUrl") || "").trim();
  const prescriptionNotes = String(formData.get("prescriptionNotes") || "").trim();
  const shippingCarrier = normalizeCarrier(String(formData.get("shippingCarrier") || ""));
  const shippingTrackingCode = String(formData.get("shippingTrackingCode") || "").trim();
  const allowFulfillmentWithoutTracking = String(formData.get("allowFulfillmentWithoutTracking") || "") === "true";
  const nextData: {
    orderPipelineStage: string;
    orderPipelineUpdatedAt: Date;
    orderStatus?: "PENDING" | "PROCESSING" | "COMPLETED" | "CANCELLED" | "REFUNDED";
    paymentStatus?: "PENDING" | "AUTHORIZED" | "CAPTURED" | "FAILED" | "REFUNDED";
    commissionStatus?: "PENDING" | "APPROVED" | "REJECTED" | "PAID";
    prescriptionDocumentUrl?: string | null;
    prescriptionNotes?: string | null;
    prescriptionStoredAt?: Date | null;
    prescriptionStoredByUserId?: string | null;
    shippingCarrier?: string | null;
    shippingTrackingCode?: string | null;
    shippedAt?: Date | null;
  } = {
    orderPipelineStage: requestedStage,
    orderPipelineUpdatedAt: now
  };

  if (requestedStage === "AWAITING_PAYMENT") {
    nextData.orderStatus = "PENDING";
  }

  if (
    requestedStage === "NEW_SALE" ||
    requestedStage === "GFE" ||
    requestedStage === "MEDICAL_REVIEW" ||
    requestedStage === "APPROVAL" ||
    requestedStage === "PRESCRIPTION_CONFIRMED" ||
    requestedStage === "FULFILLMENT"
  ) {
    nextData.orderStatus = "PROCESSING";
  }

  if (requestedStage === "APPROVAL" && (prescriptionDocumentUrl || prescriptionNotes)) {
    nextData.prescriptionDocumentUrl = prescriptionDocumentUrl || null;
    nextData.prescriptionNotes = prescriptionNotes || null;
    nextData.prescriptionStoredAt = now;
    nextData.prescriptionStoredByUserId = user.id;
  }

  if (requestedStage === "SHIPPED") {
    nextData.orderStatus = "COMPLETED";
    if (order.paymentStatus === "CAPTURED") {
      nextData.commissionStatus = "APPROVED";
    }
  }

  if ((requestedStage === "FULFILLMENT" || requestedStage === "SHIPPED") && !shippingTrackingCode && !order.shippingTrackingCode && (requestedStage === "SHIPPED" || !allowFulfillmentWithoutTracking)) {
    redirect(`${returnPath}?stage=tracking_required`);
  }

  const nextCarrier = shippingCarrier || order.shippingCarrier;
  const nextTrackingCode = shippingTrackingCode || order.shippingTrackingCode;

  if (nextTrackingCode && (requestedStage === "FULFILLMENT" || requestedStage === "SHIPPED")) {
    nextData.shippingCarrier = nextCarrier || "other";
    nextData.shippingTrackingCode = nextTrackingCode;
    nextData.shippedAt = requestedStage === "SHIPPED" ? now : order.shippedAt;
  }

  if (requestedStage === "DEFERRED") {
    const confirmation = String(formData.get("refundConfirmation") || "").trim().toLowerCase();
    if (order.paymentStatus === "CAPTURED" && confirmation !== "refunded") {
      redirect(`${returnPath}?stage=refund_confirmation_required`);
    }

    nextData.orderStatus = "REFUNDED";
    nextData.paymentStatus = order.paymentStatus === "CAPTURED" ? "REFUNDED" : order.paymentStatus;
    nextData.commissionStatus = "REJECTED";

    if (order.paymentStatus === "CAPTURED") {
      if (!await refundDeferredOrder(order.id, order.companyId, user.id)) {
        redirect(`${returnPath}?stage=refund_review_required`);
      }
    }
  }

  await prisma.$transaction([
    prisma.order.update({
      where: { id: order.id, ...(managedVisit(order) && requestedStage!=="DEFERRED"?{updatedAt:order.updatedAt,paymentStatus:"CAPTURED",paymentTransactions:{none:{status:"REFUNDED"}}}:{}), ...(requestedStage === "SHIPPED" ? { paymentStatus: "CAPTURED", paymentTransactions: { none: { status: "REFUNDED" } } } : {}) },
      data: nextData
    }),
    prisma.customer.update({
      where: { id: order.customerId },
      data: {
        pipelineStage: requestedStage,
        pipelineUpdatedAt: now
      }
    }),
    ...(requestedStage === "SHIPPED" && order.paymentStatus === "CAPTURED"
      ? [
          prisma.commission.updateMany({
            where: { orderId: order.id, status: "PENDING", paidAt: null },
            data: { status: "APPROVED", approvedAt: now }
          }),
          prisma.commissionSplit.updateMany({
            where: { orderId: order.id, status: "PENDING", paidAt: null },
            data: { status: "APPROVED" }
          })
        ]
      : []),
    ...(requestedStage === "DEFERRED"
      ? [
          prisma.commission.updateMany({
            where: { orderId: order.id, status: { in: ["APPROVED", "PENDING"] }, paidAt: null },
            data: { status: "REJECTED" }
          }),
          prisma.commissionSplit.updateMany({
            where: { orderId: order.id, status: { in: ["APPROVED", "PENDING"] }, paidAt: null },
            data: { status: "REJECTED" }
          })
        ]
      : []),
    prisma.activityLog.create({
      data: {
        companyId: order.companyId,
        userId: user.id,
        customerId: order.customerId,
        action: "ORDER_PIPELINE_UPDATED",
        metadata: {
          orderId: order.id,
          stage: requestedStage,
          label: orderPipelineLabel(requestedStage),
          commissionStatus: requestedStage === "SHIPPED" && order.paymentStatus === "CAPTURED" ? "APPROVED" : nextData.commissionStatus ?? order.commissionStatus
        }
      }
    })
  ]);

  if (requestedStage === "APPROVAL" || requestedStage === "DEFERRED" || requestedStage === "SHIPPED") {
    const customerName = personDisplayName(order.customer);
    const recipients = orderRecipientUserIds(order);
    const title =
      requestedStage === "APPROVAL"
        ? "Client approved"
        : requestedStage === "DEFERRED"
          ? "Client deferred"
          : "Commission approved";
    const body =
      requestedStage === "APPROVAL"
        ? `${customerName}'s order was approved. Commission remains pending until fulfillment is complete.`
        : requestedStage === "DEFERRED"
          ? `${customerName}'s order was deferred. A full ${moneyFromCents(order.totalCents)} refund will be processed and pending commission was rejected.`
          : `${customerName}'s order has been approved for commission.`;

    await notifyUsers(
      prisma,
      recipients.map((userId) => ({
        userId,
        title,
        body,
        metadata: {
          type: "order_stage",
          orderId: order.id,
          customerId: order.customerId,
          stage: requestedStage,
          amountCents: order.totalCents
        }
      }))
    );
  }

  if (nextTrackingCode && (requestedStage === "FULFILLMENT" || requestedStage === "SHIPPED")) {
    await dispatchWebhookEvent({
      companyId: order.companyId,
      partnerProfileId: order.partnerProfileId,
      eventType: "shipment.tracking_ready",
      payload: {
        orderId: order.id,
        customerId: order.customerId,
        customerName: personName(order.customer),
        customerEmail: order.customer.email,
        customerPhone: phoneForWebhook(order.customer.phone),
        stage: requestedStage,
        carrier: nextCarrier,
        trackingCode: nextTrackingCode,
        trackingUrl: carrierTrackingUrl(nextCarrier, nextTrackingCode)
      }
    });
  }

  revalidatePath(returnPath);
  revalidatePath("/admin/orders");
  revalidatePath("/partner/orders");
  revalidatePath("/manager/orders");
  revalidatePath("/consultant/orders");
  redirect(`${returnPath}?stage=updated`);
}

export async function resendReceiptWebhook(formData: FormData) {
  const user = await requireUser();
  const orderId = String(formData.get("orderId") || "");
  const returnPath = returnPathForRole(user.role, orderId);

  if (!orderId || !user.companyId) {
    redirect(`${returnPath}?receipt=error`);
  }

  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      paymentStatus: "CAPTURED",
      ...assignedScope(user)
    },
    include: {
      customer: true,
      consultantProfile: true,
      items: {
        include: {
          product: { select: { title: true } }
        }
      }
    }
  });

  if (!order) {
    redirect(`${returnPath}?receipt=not_available`);
  }

  const receiptUrl = orderReceiptUrl(order.id);

  await dispatchWebhookEvent({
    companyId: order.companyId,
    partnerProfileId: order.partnerProfileId,
    eventType: "receipt.resend_requested",
    payload: {
      orderId: order.id,
      customerId: order.customerId,
      customerName: personName(order.customer),
      customerEmail: order.customer.email,
      customerPhone: phoneForWebhook(order.customer.phone),
      amountCents: order.totalCents,
      currency: "USD",
      receiptUrl,
      items: order.items.map((item) => ({
        productName: item.product.title,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        totalCents: item.totalCents
      })),
      source: user.role.toLowerCase()
    }
  });

  await prisma.activityLog.create({
    data: {
      companyId: order.companyId,
      userId: user.id,
      customerId: order.customerId,
      action: "RECEIPT_RESEND_REQUESTED",
      metadata: {
        orderId: order.id,
        receiptUrl
      }
    }
  });

  revalidatePath(returnPath);
  redirect(`${returnPath}?receipt=sent#customer-receipt`);
}
