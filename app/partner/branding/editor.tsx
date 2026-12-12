"use client";
import { useState, useTransition, useRef } from "react";
import { ArrowUpRight, Check, Copy, Globe2, Leaf, Upload, ShoppingBag, UserRound } from "lucide-react";
import { validPalette } from "@/lib/partners/brand-colors";
import type { DnsRecord } from "@/lib/partners/brand-settings";
import { saveBrand } from "./actions";
import css from "./editor.module.css";

const messages: Record<string, string> = {
  saved: "Your store and customer portal are up to date.",
  pending: "Add the TXT record below to confirm ownership.",
  removed: "Domain removed. Your default shop link still works.",
  conflict: "Settings changed. Reload before trying again.",
  logo: "Choose a PNG, JPG or WebP up to 750 KB and 12 megapixels.",
  host: "Use a subdomain such as shop.yourbrand.com, without https or a path.",
  palette: "Choose a darker brand color or a lighter background.",
  assigned: "This address is already connected. Contact support.",
  disabled: "DNS verification is unavailable in this environment.",
  waiting: "Ownership record not found yet. Check the record and try again after DNS updates.",
  dns: "Add the additional record below and check again.",
  active: "Domain connected. Allow time for the HTTPS certificate before sharing.",
  access: "Only active white-label partners can edit their store.",
  failed: "We couldn’t confirm the change. Reload to check the current settings.",
};
type Props = {
  revision: number;
  name: string;
  primary: string;
  surface: string;
  logo: string | null;
  url: string;
  previewUrl?: string;
  host: string | null;
  active: boolean;
  proof: DnsRecord | null;
  supported: boolean;
};
function RecordRow({ record: r }: { record: DnsRecord }) {
  const [copied, setCopied] = useState("");
  return (
    <div className={css.record}>
      <b>{r.type}</b>
      {[
        ["Name", r.name],
        ["Value", r.value],
      ].map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <button
            type="button"
            aria-label={"Copy " + label}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                setCopied(label);
              } catch {
                setCopied("manual");
              }
            }}
          >
            <code style={{ minWidth: 0, overflowWrap: "anywhere" }}>{value}</code>
            {copied === label ? <Check /> : <Copy />}
          </button>
        </div>
      ))}
      {copied === "manual" && <small>Select and copy the value manually.</small>}
    </div>
  );
}
export function BrandEditor(p: Props) {
  const [primary, setPrimary] = useState(p.primary),
    [surface, setSurface] = useState(p.surface);
  const [logo, setLogo] = useState(p.logo),
    [busy, start] = useTransition(),
    [result, setResult] = useState<{ status: string; record?: DnsRecord }>({ status: "" });
  const file = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState<"style" | "domain">("style");
  const ok = validPalette(primary, surface);
  const url = p.active ? "https://" + p.host : p.url;
  function submit(form: FormData, task: string) {
    form.set("revision", String(p.revision));
    form.set("task", task);
    start(async () => {
      try {
        const res = await saveBrand(form);
        setResult(res);
        setConfirm(false);
        if (res.status === "saved" && file.current) file.current.value = "";
      } catch {
        setResult({ status: "failed" });
      }
    });
  }
  return (
    <div className={css.panel} data-clarity-mask="true">
      <div className={css.bar}>
        <div className={css.tabs}>
          {(["style", "domain"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === tab}
              disabled={busy}
              onClick={() => {
                setTab(key);
                setResult({ status: "" });
                setConfirm(false);
              }}
            >
              {key === "style" ? "Appearance" : "Domain"}
            </button>
          ))}
        </div>
        <a href={p.previewUrl ?? url} target="_blank" rel="noreferrer">
          Preview shop <ArrowUpRight size={17} />
        </a>
      </div>
      <div className={css.grid}>
        <section>
          <form
            hidden={tab !== "style"}
            onSubmit={(e) => {
              e.preventDefault();
              submit(new FormData(e.currentTarget), "style");
            }}
          >
            <h2>Make it yours</h2>
            <p>Set the look of your shop and customer portal.</p>
            <h3>Brand logo</h3>
            <div className={css.upload}>
              {logo ? <img src={logo} alt="Brand logo" /> : <Leaf size={30} />}
              <label>
                <Upload size={17} /> Upload logo
                <input
                  className="sr-only"
                  type="file"
                  name="logo"
                  ref={file}
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const pick = e.target.files?.[0];
                    if (!pick) return;
                    if (
                      pick.size > 750000 ||
                      !["image/png", "image/jpeg", "image/webp"].includes(pick.type)
                    ) {
                      e.target.value = "";
                      setLogo(p.logo);
                      setResult({ status: "logo" });
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (file.current?.files?.[0] === pick) setLogo(String(reader.result));
                    };
                    reader.readAsDataURL(pick);
                    setResult({ status: "" });
                  }}
                />
              </label>
              {logo && (
                <button
                  type="button"
                  onClick={() => {
                    setLogo(null);
                    if (file.current) file.current.value = "";
                  }}
                >
                  Remove
                </button>
              )}
              {!logo && <input type="hidden" name="remove" value="true" />}
            </div>
            <small>PNG, JPG or WebP · Up to 750 KB</small>
            <h3>Colors</h3>
            {(
              [
                ["Brand color", "primary", primary, setPrimary],
                ["Background", "surface", surface, setSurface],
              ] as const
            ).map(([label, name, value, set]) => (
              <label className={css.color} key={name}>
                <input
                  aria-label={label}
                  type="color"
                  value={/^#[a-f0-9]{6}$/i.test(value) ? value : "#ffffff"}
                  onChange={(e) => set(e.target.value)}
                />
                {label}
                <input
                  aria-label={label + " hex"}
                  type="text"
                  name={name}
                  maxLength={7}
                  spellCheck={false}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            ))}
            {!ok && <p role="alert">{messages.palette}</p>}
            <button className={css.cta} disabled={!ok || busy}>
              {busy ? "Saving…" : "Save appearance"}
            </button>
          </form>
          {tab === "domain" && (
            <>
              <h2>Shop address</h2>
              <p>Planned RX address. Please wait for launch before sharing links or changing DNS.</p>
              <div className={css.link}>
                <Globe2 size={17} />
                <span>{p.url}</span>
              </div>
              {!p.host ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit(new FormData(e.currentTarget), "request");
                  }}
                >
                  <label>
                    <h3>Custom domain</h3>
                    <input
                      className={css.host}
                      type="text"
                      required
                      name="domain"
                      placeholder="shop.yourbrand.com"
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                  </label>
                  <button className={css.cta} disabled={busy}>
                    Prepare domain
                  </button>
                </form>
              ) : (
                <>
                  <h3>{p.host}</h3>
                  <small>{p.active ? "Connected" : "Verification pending"}</small>
                  {!p.active && p.supported && (
                    <p>
                      Copy these records into your DNS provider. Use the full name unless your provider adds
                      the domain automatically. Keep the TXT record in place.
                    </p>
                  )}
                  {p.supported && p.proof && <RecordRow record={p.proof} />}
                  {result.record && result.record.name !== p.proof?.name && (
                    <RecordRow record={result.record} />
                  )}
                  {!p.supported ? (
                    <p>Preview only. No DNS changes will be made.</p>
                  ) : (
                    <button
                      disabled={busy}
                      className={css.cta}
                      onClick={() => submit(new FormData(), "check")}
                    >
                      {busy ? "Checking…" : "Verify DNS"}
                    </button>
                  )}
                  {confirm ? (
                    <div className={css.confirm}>
                      <p>
                        Remove this domain? Printed links to it will stop working. Remove its CNAME at your
                        provider as well.
                      </p>
                      <button disabled={busy} onClick={() => submit(new FormData(), "disconnect")}>
                        Confirm removal
                      </button>
                      <button onClick={() => setConfirm(false)}>Cancel</button>
                    </div>
                  ) : (
                    <button disabled={busy} className={css.remove} onClick={() => setConfirm(true)}>
                      Remove domain
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {result.status && (
            <p role="status" className={css.feedback}>
              {messages[result.status]}
            </p>
          )}
        </section>
        <aside>
          <small>Live preview</small>
          <div className={css.preview}>
            <div className={css.top}>
              {logo ? (
                <img alt={p.name} src={logo} />
              ) : (
                <strong>
                  <Leaf size={19} />
                  {p.name}
                </strong>
              )}
              <UserRound />
              <ShoppingBag />
            </div>
            <div className={css.hero} style={{ backgroundColor: ok ? surface : p.surface }}>
              <div>
                Your wellness,
                <br />
                <em style={{ color: ok ? primary : p.primary }}>your way.</em>
              </div>
              <b style={{ backgroundColor: ok ? primary : p.primary }}>
                Shop products <ArrowUpRight size={14} />
              </b>
            </div>
            <img src="/rx/wellness/hero-v1.webp" alt="" />
          </div>
        </aside>
      </div>
    </div>
  );
}
