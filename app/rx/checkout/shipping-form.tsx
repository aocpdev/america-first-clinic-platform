"use client";

import { useActionState, useRef } from "react";
import { LockKeyhole, MapPin, UserRound } from "lucide-react";
import { startRxCheckout } from "./actions";
import { US_STATE_OPTIONS } from "@/lib/locations/us-states";
import { SmsOptIn } from "@/components/legal/sms-opt-in";

export function CheckoutShippingForm({
  requestId,
  totalCents,
  email,
  address,
}: {
  email?: string;
  requestId: string;
  totalCents: number;
  address: { line1: string; line2: string | null; city: string; state: string; postalCode: string } | null;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (previous: { error?: string }, data: FormData) => {
    const result = await startRxCheckout(previous, data);
    // React resets uncontrolled fields on a resolved action. Keep corrections local.
    if (result.error && form.current)
      for (const el of form.current.elements) {
        if (el instanceof HTMLInputElement) {
          if (el.type === "checkbox") el.defaultChecked = el.checked;
          else el.defaultValue = el.value;
        }
        if (el instanceof HTMLSelectElement)
          for (const option of el.options) option.defaultSelected = option.selected;
      }
    return result;
  }, {});
  const total = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    totalCents / 100,
  );
  return (
    <form ref={form} action={action} className="rx-checkout-step">
      <div className="rx-checkout-step-heading">
        <UserRound size={20} aria-hidden="true" />
        <h2>Your details</h2>
      </div>
      {email ? (
        <p>{email}</p>
      ) : (
        <>
          <p>No account needed. Use the patient’s full name and contact details.</p>
          <fieldset disabled={pending}>
            <legend className="sr-only">Patient details</legend>
            <label className="rx-checkout-full">
              Email
              <input type="email" name="email" autoComplete="email" maxLength={254} required />
            </label>
            <label>
              First name
              <input name="firstName" autoComplete="given-name" maxLength={80} required />
            </label>
            <label>
              Last name
              <input name="lastName" autoComplete="family-name" maxLength={80} required />
            </label>
            <label className="rx-checkout-full">
              Phone
              <input type="tel" name="phone" autoComplete="tel" maxLength={30} required />
            </label>
            <label>
              Date of birth
              <input
                type="date"
                name="dateOfBirth"
                autoComplete="bday"
                min="1900-01-01"
                max={String(new Date().getUTCFullYear() - 18) + new Date().toISOString().slice(4, 10)}
                required
              />
            </label>
            <label>
              Sex at birth
              <select name="birthSex" defaultValue="" required>
                <option value="" disabled>
                  Select
                </option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
              </select>
            </label>
          </fieldset>
        </>
      )}
      <div className="rx-checkout-step-heading rx-delivery">
        <MapPin size={20} aria-hidden="true" />
        <h2>Shipping address</h2>
      </div>
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="expectedTotalCents" value={totalCents} />
      <fieldset disabled={pending}>
        <legend className="sr-only">Shipping address</legend>
        <label className="rx-checkout-full">
          Street address
          <input
            name="line1"
            required
            maxLength={200}
            autoComplete="shipping address-line1"
            defaultValue={address?.line1}
          />
        </label>
        <label className="rx-checkout-full">
          Apartment or suite (optional)
          <input
            name="line2"
            maxLength={200}
            autoComplete="shipping address-line2"
            defaultValue={address?.line2 ?? ""}
          />
        </label>
        <label>
          City
          <input
            name="city"
            required
            maxLength={100}
            autoComplete="shipping address-level2"
            defaultValue={address?.city}
          />
        </label>
        <label>
          State
          <select
            name="state"
            required
            autoComplete="shipping address-level1"
            defaultValue={address?.state ?? ""}
          >
            <option value="" disabled>
              Select state
            </option>
            {US_STATE_OPTIONS.map((option) => (
              <option value={option.value} key={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          ZIP code
          <input
            name="postalCode"
            required
            pattern="[0-9]{5}(-[0-9]{4})?"
            maxLength={10}
            autoComplete="shipping postal-code"
            defaultValue={address?.postalCode}
          />
        </label>
      </fieldset>
      <details
        className="rx-notify"
        onToggle={(event) => {
          // Do not submit a consent choice hidden by a collapsed disclosure.
          const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="checkbox"]');
          if (!event.currentTarget.open && input) {
            input.defaultChecked = false;
            input.checked = false;
          }
        }}
      >
        <summary>Get order updates by text (optional)</summary>
        <SmsOptIn
          program="CUSTOMER_ORDERS"
          disabled={pending}
          phoneDescription={
            email ? "Applies to your saved phone number." : "Applies to the phone number above."
          }
        />
      </details>
      {state.error && (
        <p className="rx-cart-warning" role="alert">
          {state.error}
        </p>
      )}
      <p>One-time payment. Prescription orders require clinical approval before shipping.</p>
      <button type="submit" disabled={pending} className="rx-home-primary">
        <LockKeyhole size={16} aria-hidden="true" />
        {pending ? "Opening secure payment…" : "Continue to payment · " + total}
      </button>
    </form>
  );
}
