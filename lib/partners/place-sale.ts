import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { createMarginCommissionLedger } from "@/lib/commissions/margin-split";
import { fallbackOrderPaymentUrl as orderPaymentUrl } from "@/lib/payments/short-links";
import type { PaymentProviderCode } from "@/lib/payments/types";
import { priceSale } from "./pricing";
import { ensure } from "./catalog";

type Sale = {
  companyId: string;
  customerId: string;
  actorUserId: string;
  workspace: "admin" | "consultant" | "partner" | "manager" | "group_leader";
  partnerProfileId: string | null;
  managerProfileId: string | null;
  groupLeaderProfileId: string | null;
  consultantProfileId: string | null;
  selectedItems: { productId: string; quantity: number }[];
  couponCode: string;
  revision: number;
  reviewedTotal: number;
  pipelineStage: string;
  notes: string;
  providerCode: PaymentProviderCode;
  paymentWorkflow: string;
  shippingAddressData: Prisma.InputJsonObject & { state: string; country: string };
  persistedShippingAddressId: string | null;
};

// Reserve the coupon, freeze terms and write the ledger together, before calling any provider.
export async function placeSale(input: Sale) {
  return prisma.$transaction(
    async (tx) => {
      const {
        companyId,
        customerId,
        actorUserId,
        workspace,
        partnerProfileId,
        consultantProfileId,
        managerProfileId,
        groupLeaderProfileId,
        selectedItems,
        couponCode,
        revision,
        pipelineStage,
        notes,
        providerCode,
        paymentWorkflow,
        shippingAddressData,
        persistedShippingAddressId,
      } = input;
      const quote = await priceSale(tx, {
        companyId,
        partnerProfileId,
        selectedItems,
        couponCode,
        destination: { state: shippingAddressData.state, country: shippingAddressData.country, revision },
      });
      const {
        terms,
        productMap,
        subtotalCents,
        discountCents,
        totalCents,
        discountMetadata,
        discountFundingStrategy,
        discount,
        appliedDiscount,
      } = quote;
      ensure(input.reviewedTotal === totalCents, "catalog_changed");
      if (terms) {
        const seller = await tx.user.findFirst({
          where: {
            id: actorUserId,
            companyId,
            isActive: true,
            status: "ACTIVE",
            ...(workspace === "partner"
              ? { role: "PARTNER", partnerProfile: { id: terms.partnerProfileId } }
              : workspace === "consultant"
                ? {
                    role: "CONSULTANT",
                    consultantProfile: { id: consultantProfileId!, partnerProfileId: terms.partnerProfileId },
                  }
                : workspace === "manager"
                  ? {
                      role: "MANAGER",
                      managerProfile: { id: managerProfileId!, partnerProfileId: terms.partnerProfileId },
                    }
                  : {
                      role: "GROUP_LEADER",
                      groupLeaderProfile: { id: groupLeaderProfileId!, partnerProfileId: terms.partnerProfileId },
                    }),
          },
          select: { id: true },
        });
        ensure(
          seller &&
            (await tx.customer.count({
              where: { id: customerId, companyId, partnerProfileId: terms.partnerProfileId },
            })),
          "customer_not_assigned",
        );
      }
      const commissionMode =
        workspace === "consultant"
          ? "CONSULTANT_PARTNER_SPLIT"
          : workspace === "partner"
            ? "PARTNER_DIRECT"
            : workspace === "manager"
              ? "MANAGER_DIRECT"
              : workspace === "group_leader"
                ? "GROUP_LEADER_DIRECT"
                : "ADMIN_DIRECT";

      const order = await tx.order.create({
        data: {
          companyId,
          customerId: customerId,
          consultantProfileId: workspace === "consultant" ? consultantProfileId : null,
          partnerProfileId:
            workspace === "partner" ||
            workspace === "manager" ||
            workspace === "group_leader" ||
            workspace === "consultant"
              ? partnerProfileId
              : null,
          managerProfileId:
            workspace === "consultant" || workspace === "manager" || workspace === "group_leader"
              ? managerProfileId
              : null,
          groupLeaderProfileId:
            workspace === "consultant" || workspace === "group_leader" ? groupLeaderProfileId : null,
          subtotalCents,
          discountCents,
          totalCents,
          paymentProviderCode: providerCode,
          paymentStatus: "PENDING",
          orderStatus: "PENDING",
          commissionStatus: "PENDING",
          agencyFeeStatus: "QUOTED",
          agencyFeeBps: quote.feeBps,
          agencyFeeCents: quote.agencyFeeCents,
          orderPipelineStage: "AWAITING_PAYMENT",
          orderPipelineUpdatedAt: new Date(),
          referralSource: `${workspace}_manual`,
          referralMetadata: {
            pipelineStage,
            notes,
            source: `${workspace}_sales_workspace`,
            commissionMode,
            paymentWorkflow,
            shippingAddress: shippingAddressData,
            shippingAddressId: persistedShippingAddressId,
            discount: discountMetadata,
            provider: providerCode,
            paymentProvider: {
              integration: paymentWorkflow === "collect_payment" ? "hosted_elements" : "checkout_session",
              amountCents: totalCents,
              paymentUrl: orderPaymentUrl("ORDER_ID_PLACEHOLDER", providerCode),
              webhookRoute: `/api/webhooks/${providerCode === "authorize_net" ? "authorize-net" : providerCode}`,
            },
          },
          items: {
            create: selectedItems.map((item) => {
              const product = productMap.get(item.productId)!;
              return {
                productId: product.id,
                quantity: item.quantity,
                unitPriceCents: product.priceCents,
                totalCents: product.priceCents * item.quantity,
              };
            }),
          },
        },
      });

      if (appliedDiscount) {
        await tx.discountRedemption.create({
          data: {
            companyId,
            discountId: discount!.id,
            orderId: order.id,
            codeSnapshot: discount!.code,
            nameSnapshot: discount!.name,
            discountTypeSnapshot: discount!.discountType,
            discountCents,
            subtotalCents,
            totalCents,
            ownerProtectedProfitCents: appliedDiscount.ownerProtectedProfitCents,
            commissionableMarginCents: appliedDiscount.commissionableMarginCents,
            fundingStrategy: discountFundingStrategy ?? "ORIGINATOR_FUNDED",
          },
        });
        await tx.discount.update({
          where: { id: discount!.id },
          data: { redemptionCount: { increment: 1 } },
        });
      }

      await createMarginCommissionLedger({
        prisma: tx,
        orderId: order.id,
        commissionMode,
        terms,
        state: shippingAddressData.state,
      });
      return { ...quote, order, commissionMode };
    },
    { isolationLevel: "Serializable" },
  );
}
