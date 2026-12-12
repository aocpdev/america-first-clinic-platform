import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";
import { changeBrand, domainName, logoData } from "../../lib/partners/brand-settings";
import { domainSettings, shopOrigin, storefrontUrl } from "../../lib/partners/store-brand";
import { publicStore, shareLink } from "../../lib/partners/store";
import { prisma as db } from "../../lib/db/prisma";

export async function brandChecks(userId: string, companyId: string, code: string) {
  assert.equal(process.env.NODE_OPTIONS, "--require=./scripts/tests/portal-offline.cjs");
  process.env.PORTAL_STORE_BRANDING = "true";
  process.env.NEXT_PUBLIC_PORTAL_URL = "https://portal.govirtualhealth.com";
  const s = await db.partnerSettings.findUniqueOrThrow({
    where: { slug: "partner-b" },
    include: { partner: true },
  });
  const actor = s.partner.userId;
  const make = (task: string, revision: number, data: Record<string, string> = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ task, revision: String(revision), ...data })) f.set(k, v);
    return f;
  };
  try {
    const host = "shop.partner-example.com";
    const rx = "https://rx.govirtualhealth.com";
    assert.equal(shopOrigin(), rx);
    for (const h of [
      "govirtualhealth.com",
      "rx.govirtualhealth.com",
      "example.com",
      "example.co.uk",
      "a.invalid",
      "http://abc.example.com",
      "test.foo.vercel.app",
      "127.0.0.1",
      "a.example.com/foo",
      "foo.example.com:443",
      "*.example.com",
    ])
      assert.throws(() => domainName(h));
    assert.equal(domainName("Shop.Partner-Example.com."), host);
    const invalid = new File(["<svg/>"], "test.png", { type: "image/png" });
    await assert.rejects(logoData(invalid));
    const style = make("style", 0, { primary: "#123456", surface: "#f0f8ff" });
    await assert.rejects(changeBrand(userId, style), /access/);
    await assert.rejects(
      changeBrand(actor, make("style", 0, { primary: "#ababab", surface: "#ffffff" })),
      /palette/,
    );
    await changeBrand(actor, style);
    await assert.rejects(changeBrand(actor, style), /conflict/);
    assert.equal((await publicStore(code))?.primary, "#123456");
    assert.equal((await publicStore("@partner-a"))?.primary, null);
    await changeBrand(actor, make("request", 1, { domain: host }));
    let proven = false,
      ready = false,
      attach = 0,
      detach = 0;
    const provider = {
      proof: async () => proven,
      attach: async () => {
        attach++;
      },
      inspect: async () => ({ ready, record: { type: "CNAME", name: host, value: "dns.example.org" } }),
      detach: async () => {
        detach++;
      },
    };
    assert.equal((await changeBrand(actor, make("check", 2), provider)).status, "waiting");
    assert.equal(attach, 0);
    assert.equal(await domainSettings(host), null);
    assert.equal((await shareLink(userId, companyId))?.url, rx + "/c/" + code);
    proven = true;
    assert.equal((await changeBrand(actor, make("check", 2), provider)).status, "dns");
    assert.equal(await domainSettings(host), null);
    ready = true;
    assert.equal((await changeBrand(actor, make("check", 3), provider)).status, "active");
    assert.equal(attach, 1);
    assert.equal((await domainSettings(host))?.slug, "partner-b");
    assert.equal(await storefrontUrl(db, s.partnerProfileId, "@partner-b"), "https://" + host + "/");
    assert.equal((await shareLink(userId, companyId))?.url, "https://" + host + "/c/" + code);
    const route = (host: string, path: string) =>
      middleware(new NextRequest("https://" + host + ":3028" + path, { headers: { host } }));
    const path = "/c/" + code + "?lang=es&account=1";
    assert.equal(route("portal.govirtualhealth.com", path).headers.get("location"), rx + path);
    assert.equal(route("rx.govirtualhealth.com", path).headers.get("x-middleware-next"), "1");
    assert.equal(route(host, "/admin").status, 404);
    assert.equal(route(host, "/api/orders").status, 404);
    assert.equal(route(host, "/").headers.get("x-middleware-next"), "1");
    assert.equal(route("portal.govirtualhealth.com", "/admin").headers.get("x-middleware-next"), "1");
    await changeBrand(actor, make("disconnect", 4), provider);
    assert.equal(detach, 1);
    assert.equal((await shareLink(userId, companyId))?.url, rx + "/c/" + code);
    assert.equal(await domainSettings(host), null);
    console.log(
      "PASS owner-only branding, palette, file validation, proof before assignment, CNAME verification, RX links, QR host, CRM isolation and disconnect",
    );
  } finally {
    delete process.env.PORTAL_STORE_BRANDING;
    delete process.env.NEXT_PUBLIC_PORTAL_URL;
  }
}
