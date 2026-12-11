import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { appBaseUrl, fallbackOrderPaymentUrl, invoiceShortUrl, orderReceiptUrl, paymentShortCode, paymentShortUrl } from "./short-links";

const keys = ["NEXT_PUBLIC_PORTAL_URL", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_PUBLIC_URL"] as const;
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
const orderId = "6789c9c3-0952-4c87-835d-6eb88bf1000b";

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

test("invoice, payment and receipt links stay on the portal when marketing has its own domain", () => {
  process.env.NEXT_PUBLIC_PORTAL_URL = "https://portal.govirtualhealth.com/";
  process.env.NEXT_PUBLIC_APP_URL = "https://govirtualhealth.com";
  process.env.NEXT_PUBLIC_SITE_URL = "https://govirtualhealth.com";
  process.env.NEXT_PUBLIC_PUBLIC_URL = "https://rx.govirtualhealth.com";
  const base = "https://portal.govirtualhealth.com";
  assert.equal(appBaseUrl(), base);
  assert.equal(invoiceShortUrl(orderId), `${base}/i/6789C9C309`);
  assert.equal(paymentShortUrl(orderId), `${base}/pay/6789C9C309`);
  assert.equal(orderReceiptUrl(orderId), `${base}/checkout/success?orderId=${orderId}`);
  for (const provider of ["stripe", "authorize_net", "nmi", "ach"] as const) {
    assert.equal(fallbackOrderPaymentUrl(orderId, provider), `${base}/checkout?orderId=${orderId}&provider=${provider}`);
  }
});

test("existing short codes remain unchanged so previously issued invoices still resolve", () => {
  assert.equal(paymentShortCode(orderId), "6789C9C309");
  assert.equal(paymentShortCode(orderId.replaceAll("-", "").toUpperCase()), "6789C9C309");
});

test("local and single-domain environments keep the configured application URL", () => {
  delete process.env.NEXT_PUBLIC_PORTAL_URL;
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3008/";
  process.env.NEXT_PUBLIC_SITE_URL = "https://govirtualhealth.com";
  assert.equal(invoiceShortUrl(orderId), "http://localhost:3008/i/6789C9C309");
  assert.equal(paymentShortUrl(orderId), "http://localhost:3008/pay/6789C9C309");
});
