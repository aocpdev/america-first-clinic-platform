import { NextResponse, type NextRequest } from "next/server";
import { brandedStores, storeHost, storePathPattern, RX_STORE } from "./lib/partners/store-host";
import { rxDestination } from "./lib/products/rx-routing";

const PORTAL_HOST = "portal.govirtualhealth.com";
const PUBLIC_HOST = "govirtualhealth.com";
const WWW_HOST = "www.govirtualhealth.com";

const SKIP_PREFIXES = ["/api", "/_next", "/favicon.ico", "/robots.txt", "/sitemap.xml"];

function startsWithAny(pathname: string, prefixes: string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function withHost(request: NextRequest, host: string) {
  const url = request.nextUrl.clone();
  url.hostname = host;
  url.port = "";
  url.protocol = "https:";
  return url;
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0].toLowerCase();
  const pathname = request.nextUrl.pathname;
  if (host && brandedStores()) {
    const kind = storeHost(host);
    if (storePathPattern.test(pathname)) {
      if (kind === "internal") {
        if (request.method !== "GET" && request.method !== "HEAD")
          return new NextResponse(null, { status: 403 });
        return NextResponse.redirect(withHost(request, RX_STORE), 307);
      }
      return NextResponse.next();
    }
    if (kind === "rx" && ["/terms-of-service", "/privacy-policy"].includes(pathname))
      return NextResponse.next();
    if (kind === "brand") {
      if (pathname === "/") return NextResponse.next();
      if (["/terms-of-service", "/privacy-policy"].includes(pathname)) return NextResponse.next();
      return new NextResponse(null, { status: 404 });
    }
  }
  const destination = rxDestination(host, pathname, process.env.RX_STOREFRONT_ENABLED === "true");
  if (destination) {
    if (destination === pathname) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = destination;
    return NextResponse.rewrite(url);
  }

  if (
    !host ||
    ![PORTAL_HOST, PUBLIC_HOST, WWW_HOST].includes(host) ||
    startsWithAny(pathname, SKIP_PREFIXES)
  ) {
    return NextResponse.next();
  }

  if (host === PUBLIC_HOST || host === WWW_HOST) {
    return NextResponse.redirect(withHost(request, PORTAL_HOST), 308);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|css|js|map)$).*)"],
};
