export const RX_STORE = "rx.govirtualhealth.com";
export function localHost(host: string) {
  return host === "localhost" || host === "127.0.0.1";
}
export function storeHost(raw: string) {
  const host = raw.toLowerCase().replace(/:\d+$/, "");
  if (host === RX_STORE) return "rx";
  if (localHost(host)) return "local";
  if (
    host === "govirtualhealth.com" ||
    host.endsWith(".govirtualhealth.com") ||
    host === process.env.VERCEL_URL ||
    host === process.env.VERCEL_BRANCH_URL ||
    host === process.env.VERCEL_PROJECT_PRODUCTION_URL
  )
    return "internal";
  return "brand";
}
export const brandedStores = () =>
  process.env.PORTAL_STORE_BRANDING === "true" &&
  process.env.PORTAL_STOREFRONTS === "true" &&
  process.env.PORTAL_PARTNER_CATALOG === "true";
export const storePathPattern = /^\/(?:c\/[a-zA-Z0-9_-]{1,160}|store\/[a-z0-9-]{1,80})$/;
export function storeAddress(origin: string, code: string, custom: boolean) {
  return (
    origin +
    (code.startsWith("@") ? (custom ? "/" : "/store/" + code.slice(1)) : "/c/" + encodeURIComponent(code))
  );
}
