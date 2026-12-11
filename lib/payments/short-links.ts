import type { PaymentProviderCode } from "@/lib/payments/types";
import { portalBaseUrl } from "@/lib/urls";

export function appBaseUrl() {
  return portalBaseUrl();
}

export function paymentShortCode(orderId: string) {
  return orderId.replaceAll("-", "").slice(0, 10).toUpperCase();
}

export function paymentShortUrl(orderId: string) {
  return `${portalBaseUrl()}/pay/${paymentShortCode(orderId)}`;
}

export function invoiceShortUrl(orderId: string) {
  return `${portalBaseUrl()}/i/${paymentShortCode(orderId)}`;
}

export function orderReceiptUrl(orderId: string) {
  return `${portalBaseUrl()}/checkout/success?orderId=${encodeURIComponent(orderId)}`;
}

export function fallbackOrderPaymentUrl(orderId: string, providerCode: PaymentProviderCode) {
  return `${portalBaseUrl()}/checkout?orderId=${orderId}&provider=${providerCode}`;
}
