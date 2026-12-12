import { NextResponse, type NextRequest } from "next/server";
import { legacyRxPath } from "./lib/products/rx-legacy";
import { RX_HOST, rxDestination } from "./lib/products/rx-routing";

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
  url.protocol = "https:";
  return url;
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0].toLowerCase();
  const pathname = request.nextUrl.pathname;
  const rx = process.env.RX_STOREFRONT_ENABLED === "true";
  const isStore = /^\/(?:store\/[a-z0-9-]{1,80}|c\/[a-zA-Z0-9_-]{1,160})$/.test(pathname);
  if (rx && host === RX_HOST) {
    const target = legacyRxPath(pathname);
    if(target){
      const url = request.nextUrl.clone();
      url.pathname = target;
      return NextResponse.redirect(url, 307);
    }
    if (pathname === "/sitemap.xml") return NextResponse.rewrite(new URL("/rx/sitemap.xml",request.url));
    if (isStore && process.env.PORTAL_STOREFRONTS === "true") return NextResponse.next();
  }
  if (rx && process.env.RX_LINKS_READY === "true" && host === PORTAL_HOST && isStore && process.env.PORTAL_STOREFRONTS === "true" && request.method === "GET") {
    return NextResponse.redirect(withHost(request,RX_HOST),307);
  }
  const destination = rxDestination(host, pathname, process.env.RX_STOREFRONT_ENABLED === "true");
  if (destination === "/rx/unavailable") return new NextResponse("Page not available", { status: 404 });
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
