import { parse } from "tldts";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { prisma } from "@/lib/db/prisma";
import { ensure } from "./catalog";
import { myBrand } from "./store-brand";
import { validPalette } from "./brand-colors";

type Context = NonNullable<Awaited<ReturnType<typeof myBrand>>>;
type Details = {
  primaryColor?: string | null;
  surfaceColor?: string | null;
  logo?: string | null;
  hostname?: string | null;
  challenge?: string | null;
  attached?: boolean;
  verifiedHost?: string | null;
};
export function domainName(input: string) {
  const host = input.trim().toLowerCase().replace(/\.$/, "");
  const parsed = parse(host, { allowPrivateDomains: true });
  ensure(
    host.length <= 240 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) &&
      parsed.hostname === host &&
      parsed.isIcann &&
      parsed.subdomain &&
      !parsed.isPrivate &&
      parsed.domain !== "govirtualhealth.com" &&
      !host.endsWith(".vercel.app"),
    "host",
  );
  return host;
}
export async function logoData(file: File) {
  ensure(file.size <= 750000 && ["image/png", "image/jpeg", "image/webp"].includes(file.type), "logo");
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    if (!["89504e47", "ffd8ff", "52494646"].some((sig) => buf.subarray(0, 4).toString("hex").startsWith(sig)))
      throw Error();
    const image = sharp(buf, { limitInputPixels: 12000000 });
    const meta = await image.metadata();
    if (!["jpeg", "webp", "png"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1) throw Error();
    const bytes = await image
      .rotate()
      .resize({ width: 480, height: 160, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 93 })
      .toBuffer();
    return "data:image/webp;base64," + bytes.toString("base64");
  } catch {
    throw Error("logo");
  }
}

async function persist(owner: Context, userId: string, patch: Details, action: string) {
  const { companyId, partnerProfileId } = owner;
  return prisma.$transaction(
    async (tx) => {
      const where = {
        partnerProfileId,
        companyId,
        status: "ACTIVE",
        model: "WHITE_LABEL",
        partner: {
          userId,
          companyId,
          user: { role: "PARTNER" as const, status: "ACTIVE" as const, isActive: true, companyId },
        },
      };
      ensure(await tx.partnerSettings.count({ where }), "access");
      if (!owner.branding) await tx.storeBrand.create({ data: { partnerProfileId, ...patch } });
      else
        ensure(
          (
            await tx.storeBrand.updateMany({
              where: { partnerProfileId, revision: owner.branding.revision },
              data: { ...patch, revision: { increment: 1 } },
            })
          ).count === 1,
          "conflict",
        );
      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          resource: "StoreBrand",
          resourceId: partnerProfileId,
          action,
          metadata: { revision: (owner.branding?.revision ?? 0) + 1 },
        },
      });
    },
    { isolationLevel: "Serializable" },
  );
}

export type DnsRecord = { type: string; name: string; value: string };
export function proofRecord(host: string, challenge: string): DnsRecord {
  return { type: "TXT", name: "_gvh." + host, value: "gvh-verify=" + challenge };
}
export function domainProvider() {
  const token = process.env.STORE_DOMAINS_TOKEN,
    project = process.env.STORE_DOMAINS_PROJECT_ID,
    team = process.env.STORE_DOMAINS_TEAM_ID;
  if (
    !token ||
    !project?.match(/^prj_[a-zA-Z0-9]+$/) ||
    !team?.match(/^team_[a-zA-Z0-9]+$/) ||
    process.env.VERCEL_ENV !== "production" ||
    process.env.VERCEL_PROJECT_ID !== project
  )
    return null;
  async function api(path: string, method = "GET", body?: object) {
    const addr = new URL("https://api.vercel.com/" + path);
    addr.searchParams.set("teamId", team!);
    const res = await fetch(addr, {
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      method,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
    ensure(res.ok, res.status === 409 ? "assigned" : "provider");
    return method === "DELETE" ? null : await res.json();
  }
  const path = (host: string) => "v9/projects/" + project + "/domains/" + host;
  const resolver = new Resolver({ timeout: 2500, tries: 2 });
  return {
    proof: async (record: DnsRecord) =>
      (await resolver.resolveTxt(record.name).catch(() => [])).some((v) => v.join("") === record.value),
    attach: async (host: string) => {
      const info = await api("v10/projects/" + project + "/domains", "POST", { name: host });
      ensure(info.name === host && info.projectId === project, "provider");
    },
    inspect: async (host: string) => {
      const info = await api(path(host));
      ensure(
        info.name === host && info.projectId === project && !info.redirect && !info.gitBranch,
        "provider",
      );
      if (info.verified !== true) {
        const txt = info.verification?.find(
          (r: DnsRecord & { domain: string }) => r.type === "TXT" && r.domain && r.value,
        );
        ensure(txt, "provider");
        const record = { type: "TXT", name: txt.domain, value: txt.value };
        if (
          !(await resolver.resolveTxt(record.name).catch(() => [])).some((v) => v.join("") === record.value)
        )
          return { ready: false, record };
        const verified = await api(path(host) + "/verify", "POST");
        if (verified.verified !== true) return { ready: false, record };
      }
      const config = await api("v6/domains/" + host + "/config?projectIdOrName=" + project);
      const target = config.recommendedCNAME?.sort(
        (a: { rank: number }, b: { rank: number }) => a.rank - b.rank,
      )[0]?.value;
      ensure(typeof target === "string" && target.length, "provider");
      const record = { type: "CNAME", name: host, value: target };
      const cnames = await resolver.resolveCname(host).catch(() => []);
      const ready =
        config.misconfigured === false &&
        cnames.some((v) => v.toLowerCase().replace(/\.$/, "") === target.toLowerCase().replace(/\.$/, ""));
      return { ready, record };
    },
    detach: async (host: string) => {
      const info = await api(path(host));
      ensure(
        info.name === host && info.projectId === project && !info.redirect && !info.gitBranch,
        "provider",
      );
      await api(path(host), "DELETE");
    },
  };
}
export async function changeBrand(userId: string, form: FormData, provider = domainProvider()) {
  const owner = await myBrand(userId);
  ensure(owner, "access");
  const b = owner.branding;
  ensure(form.get("revision") === String(b?.revision ?? 0), "conflict");
  const task = form.get("task");
  if (task === "style") {
    const primaryColor = String(form.get("primary")),
      surfaceColor = String(form.get("surface"));
    ensure(validPalette(primaryColor, surfaceColor), "palette");
    const file = form.get("logo");
    const logo =
      file instanceof File && file.size
        ? await logoData(file)
        : form.has("remove")
          ? null
          : (b?.logo ?? null);
    await persist(owner, userId, { primaryColor, surfaceColor, logo }, "STORE_DESIGN_UPDATED");
    return { status: "saved" };
  }
  if (task === "request") {
    ensure(!b?.hostname, "conflict");
    const hostname = domainName(String(form.get("domain")));
    const challenge = randomBytes(24).toString("hex");
    await persist(owner, userId, { hostname, challenge }, "STORE_DOMAIN_REQUESTED");
    return { status: "pending" };
  }
  ensure(b?.hostname && b.challenge, "conflict");
  const host = domainName(b.hostname);
  if (task === "disconnect") {
    if (b.attached) {
      ensure(provider, "disabled");
      await provider.detach(host);
    }
    await persist(
      owner,
      userId,
      { hostname: null, challenge: null, attached: false, verifiedHost: null },
      "STORE_DOMAIN_DISCONNECTED",
    );
    return { status: "removed" };
  }
  ensure(task === "check" && provider, "disabled");
  const proof = proofRecord(host, b.challenge);
  if (!(await provider.proof(proof))) {
    if (b.verifiedHost) await persist(owner, userId, { verifiedHost: null }, "STORE_DOMAIN_UNVERIFIED");
    return { status: "waiting", record: proof };
  }
  if (!b.attached) {
    ensure(!(await prisma.storeBrand.count({ where: { hostname: host, attached: true } })), "assigned");
    await provider.attach(host);
    await persist(owner, userId, { attached: true }, "STORE_DOMAIN_ASSIGNED");
    b.revision++;
  }
  const { ready, record } = await provider.inspect(host);
  if (!ready) {
    if (b.verifiedHost) await persist(owner, userId, { verifiedHost: null }, "STORE_DOMAIN_UNVERIFIED");
    return { status: "dns", record };
  }
  if (!b.verifiedHost) await persist(owner, userId, { verifiedHost: host }, "STORE_DOMAIN_CONNECTED");
  return { status: "active" };
}
