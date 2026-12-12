import type { CSSProperties } from "react";
import { validPalette } from "@/lib/partners/brand-colors";

// An unbranded overview inherits RX's CSS defaults without copying its palette.
export function storeTheme(primary: string | null, surface: string | null, accent: string | null = null) {
  if (!primary && !surface && !accent) return undefined;
  const field = surface ?? "#eef5f1";
  const color = primary ?? accent ?? "#164f44";
  if (!validPalette(color, field)) return undefined;
  return {
    "--rx-action": color,
    "--rx-action-hover": "color-mix(in srgb, var(--rx-action) 84%, black)",
    "--rx-ink": "color-mix(in srgb, var(--rx-action) 70%, black)",
    "--rx-deep": "color-mix(in srgb, var(--rx-action) 50%, black)",
    "--rx-secondary": color,
    "--rx-muted": color,
    "--rx-blue": color,
    "--rx-focus": color,
    "--rx-field": field,
    "--rx-surface": "color-mix(in srgb, var(--rx-field) 55%, white)",
    "--rx-line": "color-mix(in srgb, var(--rx-action) 16%, var(--rx-field))",
    "--rx-on-deep-soft": field,
    "--rx-on-deep-muted": field,
  } as CSSProperties;
}
