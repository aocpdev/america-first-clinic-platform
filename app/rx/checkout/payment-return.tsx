"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { clearPurchasedCart } from "./actions";

export function PaymentReturn({ id, paid, poll }: { id: string; paid: boolean; poll: boolean }) {
  const router = useRouter();
  const cleared = useRef(false);
  useEffect(() => {
    if (paid && !cleared.current) {
      cleared.current = true;
      void clearPurchasedCart(id);
    }
    if (!poll) return;
    let remaining = 10;
    const timer = setInterval(() => {
      router.refresh();
      if (--remaining === 0) clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [id, paid, poll, router]);
  return null;
}
