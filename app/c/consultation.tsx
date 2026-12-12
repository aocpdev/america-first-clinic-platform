"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter, unstable_rethrow } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Video } from "lucide-react";
import { startVisit } from "./account-actions";
import css from "./account.module.css";

export function RefreshStatus({ pending = false }: { pending?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let count = 0;
    const interval = setInterval(
      () => {
        if (document.visibilityState === "visible") {
          router.refresh();
          if (++count >= (pending ? 12 : 30)) clearInterval(interval);
        }
      },
      pending ? 3500 : 20000,
    );
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, pending]);
  return null;
}

export function Visit({ code, id, state, lang }: { code: string; id: string; state: string; lang: string }) {
  const [busy, run] = useTransition();
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState(false);
  const router = useRouter();
  const t = (en: string, es: string) => (lang === "es" ? es : en);
  const waiting = state === "SENDING" || state === "WAITING";
  if (state !== "READY") {
    const text: Record<string, string> = {
      MEDICAL_REVIEW: t(
        "Your consultation is under review. We’ll update this page when the provider responds.",
        "Tu consulta está en revisión. Esta página se actualizará cuando responda el profesional.",
      ),
      REFUND_REQUIRED: t(
        "Your order is on hold. Our team needs to confirm your refund.",
        "Tu pedido está en pausa. Nuestro equipo debe confirmar el reembolso.",
      ),
      MISSED: t(
        "The visit was missed. Our team has been notified to help you reschedule.",
        "La consulta no se realizó. Avisamos al equipo para ayudarte a reprogramarla.",
      ),
      REVIEW: t(
        "We’re checking your invitation. Please don’t pay again.",
        "Estamos revisando tu invitación. No vuelvas a pagar.",
      ),
      APPROVED: t(
        "Your clinical review is complete. Tracking will appear here once it’s available.",
        "La revisión clínica terminó. El rastreo aparecerá aquí cuando esté disponible.",
      ),
    };
    return (
      <p role="status">
        {waiting
          ? t(
              "Preparing your consultation. This page will update automatically.",
              "Estamos preparando tu consulta. Esta página se actualizará automáticamente.",
            )
          : text[state]}
        <RefreshStatus pending={waiting} />
      </p>
    );
  }
  function begin() {
    setError(false);
    run(async () => {
      try {
        const result = await startVisit(code, id, demo);
        if (result === "demo" && !demo) {
          setDemo(true);
          return;
        }
        if (!result) setError(true);
      } catch (error) {
        unstable_rethrow(error);
        setError(true);
      }
      router.refresh();
    });
  }
  return (
    <div className={css.visit}>
      <RefreshStatus />
      {!demo ? (
        <>
          <p>
            {t(
              "Have a photo ID ready. Your free visit opens with Qualiphy, where a licensed provider will review your information.",
              "Ten a mano una identificación con foto. En tu consulta gratuita con Qualiphy, un profesional autorizado revisará tu información.",
            )}
          </p>
          <img src="/rx/wellness/telehealth-clinician-v1.webp" alt="" />
        </>
      ) : (
        <p role="status">
          {t(
            "Demo only. No provider will be contacted. Simulate the handoff to medical review.",
            "Demostración sin contacto con un profesional. Simula el paso a revisión médica.",
          )}
        </p>
      )}
      <button type="button" disabled={busy} className={css.action} onClick={begin}>
        {busy
          ? t("One moment…", "Un momento…")
          : demo
            ? t("Simulate review", "Simular revisión")
            : t("Start free visit", "Iniciar consulta gratuita")}
        {demo ? <CheckCircle2 size={19} /> : <ArrowUpRight size={19} />}
      </button>
      {error && (
        <p role="alert">
          {t(
            "Unable to open your visit. Refresh the order or contact support.",
            "No pudimos abrir tu consulta. Actualiza el pedido o contacta a soporte.",
          )}
        </p>
      )}
    </div>
  );
}

export function PaidVisit({ href, lang, signedIn }: { href: string; lang: string; signedIn: boolean }) {
  const t = (en: string, es: string) => (lang === "es" ? es : en);
  return (
    <div className={css.confirmed} role="status">
      <CheckCircle2 size={26} aria-hidden="true" />
      <div>
        <strong>{t("Payment received", "Pago confirmado")}</strong>
        <p>
          {signedIn
            ? t("Your free consultation is next.", "El siguiente paso es tu consulta gratuita.")
            : t(
                "Verify your email to access your free consultation.",
                "Verifica tu correo para acceder a tu consulta gratuita.",
              )}
        </p>
      </div>
      <a href={href}>
        <Video size={19} />
        {signedIn ? t("View consultation", "Ver consulta") : t("Verify my email", "Verificar mi correo")}
      </a>
    </div>
  );
}
