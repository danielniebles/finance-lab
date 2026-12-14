// Which merchant a transaction's note names, so its row can show the
// merchant's logo instead of the category icon (subscriptions mostly: a
// category holds many merchants, a logo tells them apart). Pure; the logos
// themselves are in lib/icons.ts (MERCHANT_ICONS).
//
// Matching is on the lowercased note, first rule wins, so a more specific
// name goes before one it contains ("apple tv" before "apple"). Merchants
// with no logo available (Amazon, Rappi, Mercado Libre…) keep the category icon.

import type { MERCHANT_LOGO_PATHS } from "@/lib/icon-paths";

export type MerchantKey = keyof typeof MERCHANT_LOGO_PATHS;

const MERCHANT_RULES: { key: MerchantKey; keywords: string[] }[] = [
  { key: "netflix", keywords: ["netflix"] },
  { key: "spotify", keywords: ["spotify"] },
  { key: "claude", keywords: ["claude", "anthropic"] },
  { key: "paramount", keywords: ["paramount"] },
  { key: "appletv", keywords: ["apple tv", "appletv"] },
  { key: "apple", keywords: ["apple", "icloud"] },
  { key: "medium", keywords: ["medium"] },
  { key: "youtube", keywords: ["youtube"] },
];

export function merchantForNote(note: string | null | undefined): MerchantKey | null {
  const text = note?.trim().toLowerCase();
  if (!text) return null;
  return MERCHANT_RULES.find((r) => r.keywords.some((k) => text.includes(k)))?.key ?? null;
}
