"use client";
import { QRCodeSVG } from "qrcode.react";
import { useRef, useState } from "react";
import { Check, Copy, ArrowUpRight, Download } from "lucide-react";

export function StoreLink({ url, brand }: { url: string; brand: string }) {
  const qr = useRef<SVGSVGElement>(null);
  const [notice, setNotice] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Link copied");
    } catch {
      setNotice("Select the link above to copy it.");
    }
  }
  async function download(type: "svg" | "png") {
    if (!qr.current) return;
    const svg = new XMLSerializer().serializeToString(qr.current);
    const src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const anchor = document.createElement("a");
      anchor.download = "store-qr." + type;
      anchor.href = src;
      if (type === "png") {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1024;
        canvas.getContext("2d")!.drawImage(image, 0, 0, 1024, 1024);
        anchor.href = canvas.toDataURL("image/png");
      }
      anchor.click();
    } catch {
      setNotice("Unable to download. Try again.");
    } finally {
      setTimeout(() => URL.revokeObjectURL(src), 2000);
    }
  }
  return (
    <section className="mb-6 flex flex-col-reverse items-center gap-5 rounded-3xl border border-border bg-white p-6 sm:flex-row sm:justify-between">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{brand}</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Your personal store</h2>
        <a
          className="my-4 block break-all text-sm text-clinic-navy underline underline-offset-4"
          target="_blank"
          rel="noreferrer"
          href={url}
        >
          {url} <ArrowUpRight className="inline" size={16} />
        </a>
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <button
            type="button"
            className="flex items-center gap-2 rounded-full bg-clinic-navy px-5 py-3 text-white"
            onClick={copy}
          >
            {notice === "Link copied" ? <Check size={16} /> : <Copy size={16} />} Copy link
          </button>
          {(["png", "svg"] as const).map((type) => (
            <button
              type="button"
              className="flex items-center gap-2 rounded-full border px-4 py-3"
              key={type}
              onClick={() => download(type)}
            >
              <Download size={16} /> {type.toUpperCase()}
            </button>
          ))}
        </div>
        <p role="status" className="mt-2 text-sm">
          {notice}
        </p>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-500">
          Share this link or QR code to introduce your store. A licensed provider handles clinical questions and
          treatment decisions.
        </p>
      </div>
      <QRCodeSVG
        ref={qr}
        value={url}
        level="M"
        marginSize={4}
        size={210}
        title="Personal store QR code"
        className="max-w-full shrink-0"
      />
    </section>
  );
}
