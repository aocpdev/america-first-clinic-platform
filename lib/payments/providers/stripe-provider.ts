import Stripe from "stripe";
import { getCompanyStripeRuntimeConfig, stripeWebhookConfigs } from "@/lib/payments/stripe-config";
import { BasePaymentProvider } from "@/lib/payments/providers/base";
import type {
  ChargeInput,
  CheckoutSessionInput,
  PaymentCustomerInput,
  RefundInput
} from "@/lib/payments/types";

export class StripeProvider extends BasePaymentProvider {
  code = "stripe" as const;

  private client(secretKey?: string | null) {
    if (!secretKey) return null;
    return new Stripe(secretKey);
  }

  async createCustomer(input: PaymentCustomerInput) {
    const config = await getCompanyStripeRuntimeConfig(input.companyId);
    const stripe = this.client(config.secretKey);
    if (!stripe) {
      return this.placeholder("created", { providerCustomerId: `stripe_customer_${input.customerId}` });
    }

    const customer = await stripe.customers.create({
      email: input.email,
      name: input.name,
      metadata: {
        companyId: input.companyId,
        crmCustomerId: input.customerId,
        stripeMode: config.mode,
        ...(input.metadata ?? {})
      }
    });

    return this.placeholder("created", {
      providerCustomerId: customer.id,
      raw: customer
    });
  }

  async createCheckoutSession(input: CheckoutSessionInput) {
    const config = await getCompanyStripeRuntimeConfig(input.companyId);
    const stripe = this.client(config.secretKey);
    const store = input.storeTestEmail !== undefined;
    if (store && (config.mode !== "test" || !config.secretKey?.startsWith("sk_test_") || !stripe)) throw new Error("STORE_TEST_ONLY");
    if (!stripe) {
      return this.placeholder("created", {
        providerSessionId: `stripe_session_${input.orderId}`,
        redirectUrl: input.successUrl
      });
    }

    const metadata: Record<string, string> = {
      ...(store ? {} : input.metadata ?? {}),
      companyId: input.companyId,
      customerId: input.customerId,
      orderId: input.orderId,
      stripeMode: config.mode
    };

    const customer = store ? {providerCustomerId:(await stripe.customers.create({
      email:input.storeTestEmail,metadata
    },{idempotencyKey:"portal_store_customer_"+input.orderId})).id} : await this.createCustomer({
      companyId: input.companyId,
      customerId: input.customerId,
      email: metadata.customerEmail ?? "",
      name: metadata.customerName,
      metadata
    });

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer: customer.providerCustomerId,
      payment_method_types: ["card"],
      line_items: input.lineItems.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency: "usd",
          unit_amount: item.unitAmount.amount,
          product_data: {
            name: item.name
          }
        }
      })),
      payment_intent_data: {
        ...(store ? { transfer_group: "order_"+input.orderId } : { setup_future_usage: "off_session" as const }),
        metadata
      },
      metadata,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl
    }, store ? {idempotencyKey:"portal_store_session_"+input.orderId}:{});

    return this.placeholder("created", {
      providerCustomerId: customer.providerCustomerId,
      providerSessionId: session.id,
      redirectUrl: session.url ?? input.successUrl,
      raw: session
    });
  }

  async chargePayment(input: ChargeInput) {
    const config = await getCompanyStripeRuntimeConfig(input.companyId);
    const stripe = this.client(config.secretKey);
    if (!stripe) return super.chargePayment(input);

    const paymentIntent = await stripe.paymentIntents.create({
      amount: input.amount.amount,
      currency: "usd",
      payment_method: input.paymentMethodToken,
      confirm: true,
      capture_method: input.capture === false ? "manual" : "automatic",
      metadata: {
        companyId: input.companyId,
        customerId: input.customerId,
        orderId: input.orderId,
        stripeMode: config.mode,
        ...(input.metadata ?? {})
      }
    });

    return this.placeholder(input.capture === false ? "authorized" : "captured", {
      providerTransactionId: paymentIntent.id,
      raw: paymentIntent
    });
  }

  async refundPayment(input: RefundInput) {
    const config = await getCompanyStripeRuntimeConfig(input.companyId);
    const stripe = this.client(config.secretKey);
    if (!stripe) throw new Error("Stripe is unavailable for refunds.");

    const refund = await stripe.refunds.create({
      payment_intent: input.transactionId,
      amount: input.amount?.amount,
      reason: input.reason === "fraudulent" || input.reason === "duplicate" || input.reason === "requested_by_customer" ? input.reason : undefined
    }, { idempotencyKey: `portal_full_refund_${input.transactionId}` });

    if (refund.status !== "succeeded" || refund.amount !== input.amount?.amount || refund.currency !== "usd" ||
        refund.payment_intent !== input.transactionId) throw new Error("Stripe refund requires review.");
    return this.placeholder("refunded", {
      providerTransactionId: refund.id,
      raw: refund
    });
  }

  async verifyWebhook(payload: string, signature: string | null) {
    return Boolean(this.constructWebhookEvent(payload, signature));
  }

  constructWebhookEvent(payload: string, signature: string | null) {
    if (!signature) return null;

    for (const config of stripeWebhookConfigs()) {
      const stripe = this.client(config.secretKey);
      if (!stripe || !config.webhookSecret) continue;

      try {
        const event = stripe.webhooks.constructEvent(payload, signature, config.webhookSecret);
        if (event.livemode === (config.mode === "live")) return event;
      } catch {
        // Keep trying the other environment secret.
      }
    }

    return null;
  }
}
