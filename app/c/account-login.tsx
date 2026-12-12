"use client";
import { useActionState, useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { accountLogin } from "./account-actions";
import css from "./account.module.css";
type LoginProps = { code: string; lang: string; bag: boolean; orderId?: string };
export function Login({ code, lang, bag, orderId }: LoginProps) {
  const [reset, setReset] = useState(0);
  return (
    <SignIn
      orderId={orderId}
      bag={bag}
      key={reset}
      code={code}
      lang={lang}
      reset={() => setReset(reset + 1)}
    />
  );
}
function SignIn({ code, lang, bag, orderId, reset }: LoginProps & { reset: () => void }) {
  const [state, submit, pending] = useActionState(accountLogin.bind(null, code, lang, bag, orderId), {});
  const t = (a: string, b: string) => (lang === "es" ? b : a);
  return (
    <form action={submit} className={css.form}>
      {state.sent && <MailCheck size={30} strokeWidth={1.5} />}
      <h1>
        {state.sent
          ? t("Check your email", "Revisa tu correo")
          : bag
            ? t("Sign in", "Inicia sesión")
            : t("My orders", "Mis pedidos")}
      </h1>
      <p aria-live="polite">
        {state.sent ? (
          <>
            {t(
              "If you have access, we sent a one-time code to ",
              "Si tienes acceso, enviamos un código de un solo uso a ",
            )}
            <b>{state.sent}</b>.
          </>
        ) : (
          t(
            "Sign in with the email you used at checkout to see your orders and track shipments.",
            "Usa el correo de tu compra para ver tus pedidos y seguir tus envíos.",
          )
        )}
      </p>
      {state.sent ? (
        <>
          <input type="hidden" name="email" value={state.sent} />
          <label>
            {t("Verification code", "Código de verificación")}
            <input
              key="otp"
              type="text"
              name="token"
              pattern="[0-9]{6,10}"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              required
              autoFocus
              placeholder="••••••"
            />
          </label>
        </>
      ) : (
        <label>
          {t("Email address", "Correo electrónico")}
          <input
            key="email"
            type="email"
            name="email"
            maxLength={254}
            autoComplete="email"
            required
            placeholder={t("you@example.com", "nombre@ejemplo.com")}
          />
        </label>
      )}
      {state.failed && (
        <p role="alert">
          {state.sent
            ? t(
                "Unable to verify access. Check the code or request another.",
                "No se pudo verificar el acceso. Revisa el código o solicita otro.",
              )
            : t("Check the email address.", "Revisa el correo electrónico.")}
        </p>
      )}
      <button className={css.action} disabled={pending}>
        {pending
          ? t("One moment…", "Un momento…")
          : state.sent
            ? bag
              ? t("Return to bag", "Volver al carrito")
              : t("View my orders", "Ver mis pedidos")
            : t("Send me a code", "Enviar código")}
        <ArrowRight size={18} />
      </button>
      {state.sent ? (
        <button type="button" className={css.text} disabled={pending} onClick={reset}>
          {t("Start over", "Volver a empezar")}
        </button>
      ) : (
        <small>
          {t(
            "First purchase? Once your payment is confirmed, sign in here on the same device and browser within 24 hours of checkout.",
            "¿Primera compra? Tras confirmar el pago, inicia sesión en el mismo navegador y dispositivo dentro de las 24 horas de tu compra.",
          )}
        </small>
      )}
    </form>
  );
}
