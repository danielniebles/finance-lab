// Unit tests for the Category icon & color picker's resolver
// (resolveEffectiveCategoryStyle) — the piece that merges a category's
// stored icon/color override with the existing name-derived fallback,
// independently per field.

import { describe, it, expect } from "vitest";
import { GiftIcon, ShoppingCartIcon, TagIcon } from "@/lib/icons";
import {
  getCategoryStyle,
  resolveEffectiveCategoryStyle,
  getAutoCategoryKeys,
  categoryPaletteClasses,
  categoryIconDisplayName,
  categoryColorDisplayName,
  ICON_REGISTRY,
  CATEGORY_ICON_KEYS,
} from "./category-style";

describe("resolveEffectiveCategoryStyle", () => {
  it("falls back to the name-derived style when both fields are null (Auto/Auto)", () => {
    const auto = getCategoryStyle("Mercado");
    const resolved = resolveEffectiveCategoryStyle("Mercado", null, null);

    expect(resolved.icon).toBe(auto.icon);
    expect(resolved.badge).toBe(auto.badge);
    expect(resolved.iconWrap).toBe(auto.iconWrap);
    expect(resolved.icon).toBe(ShoppingCartIcon);
  });

  it("a custom icon wins over the derived icon while color stays auto", () => {
    const auto = getCategoryStyle("Mercado"); // ShoppingCart / emerald
    const resolved = resolveEffectiveCategoryStyle("Mercado", "gift", null);

    expect(resolved.icon).toBe(GiftIcon);
    expect(resolved.icon).not.toBe(auto.icon);
    // Color half is untouched — still the auto-derived emerald classes.
    expect(resolved.badge).toBe(auto.badge);
    expect(resolved.iconWrap).toBe(auto.iconWrap);
  });

  it("a custom color wins over the derived color while icon stays auto", () => {
    const auto = getCategoryStyle("Mercado"); // ShoppingCart / emerald
    const resolved = resolveEffectiveCategoryStyle("Mercado", null, "rose");

    expect(resolved.icon).toBe(auto.icon);
    expect(resolved.badge).toContain("rose");
    expect(resolved.iconWrap).toContain("rose");
    expect(resolved.badge).not.toBe(auto.badge);
  });

  it("both fields customized override the derived style entirely", () => {
    const resolved = resolveEffectiveCategoryStyle("Mercado", "gift", "rose");

    expect(resolved.icon).toBe(GiftIcon);
    expect(resolved.badge).toContain("rose");
    expect(resolved.iconWrap).toContain("rose");
  });

  it("an unknown category name still resolves independently via the hash fallback (Tag icon, deterministic color)", () => {
    const auto = getCategoryStyle("Some Unmapped Category");
    expect(auto.icon).toBe(TagIcon);

    const resolved = resolveEffectiveCategoryStyle("Some Unmapped Category", "gift", null);
    expect(resolved.icon).toBe(GiftIcon);
    expect(resolved.badge).toBe(auto.badge);
  });
});

describe("getAutoCategoryKeys", () => {
  it("returns the registry key for a name-derived icon that is one of the selectable icons", () => {
    const { iconKey, colorKey } = getAutoCategoryKeys("Mercado");
    expect(iconKey).toBe("shopping-cart");
    expect(colorKey).toBe("emerald");
  });

  it("returns a null iconKey for names that fall back to the reserved Tag icon", () => {
    const { iconKey, colorKey } = getAutoCategoryKeys("Some Unmapped Category");
    expect(iconKey).toBeNull();
    expect(colorKey).not.toBeNull();
  });
});

describe("categoryPaletteClasses / display name helpers", () => {
  it("returns the exact PALETTE classes for a given color key", () => {
    const classes = categoryPaletteClasses("emerald");
    expect(classes.badge).toContain("emerald");
    expect(classes.iconWrap).toContain("emerald");
  });

  it("formats icon and color keys as natural-reading display names", () => {
    expect(categoryIconDisplayName("shopping-cart")).toBe("Shopping cart");
    expect(categoryIconDisplayName("paw-print")).toBe("Paw print");
    expect(categoryColorDisplayName("emerald")).toBe("Emerald");
  });

  it("ICON_REGISTRY does not expose the reserved Tag fallback as a selectable key", () => {
    expect(Object.values(ICON_REGISTRY)).not.toContain(TagIcon);
    expect(Object.keys(ICON_REGISTRY)).toHaveLength(CATEGORY_ICON_KEYS.length);
  });
});

describe("getAutoCategoryKeys · the app's own categories", () => {
  // Each name gets a fitting icon, and no two of them share one unless they
  // are the same kind of thing.
  const EXPECTED: [string, string][] = [
    ["Bills & Utilities", "lightning"],
    ["Car", "car"],
    ["Credit Cards", "credit-card"],
    ["Education", "graduation-cap"],
    ["Family", "users"],
    ["Gas", "gas-pump"],
    ["Gifts & Donations", "gift"],
    ["Going Out", "utensils-crossed"],
    ["Health & Fitness", "heart-pulse"],
    ["Home Bills", "home"],
    ["Home Improvement", "hammer"],
    ["Home Services", "broom"],
    ["Income", "money"],
    ["Incoming Transfer", "arrow-circle-down"],
    ["Investment", "chart-line-up"],
    ["Loans", "hand-coins"],
    ["Love", "heart"],
    ["Outgoing Transfer", "arrow-circle-up"],
    ["Personal Care", "hand-soap"],
    ["Pets", "paw-print"],
    ["Pharmacy", "pill"],
    ["Phone Bill", "smartphone"],
    ["Supermarket", "shopping-cart"],
    ["Travel", "plane"],
    ["Variable Expenses", "shapes"],
    ["Withdrawal", "hand-withdraw"],
    ["Suscripciones", "subscription"],
  ];

  it.each(EXPECTED)("%s → %s", (name, key) => {
    expect(getAutoCategoryKeys(name).iconKey).toBe(key);
  });

  it("keeps the colour a name already had before it matched a rule", () => {
    expect(getAutoCategoryKeys("Family").colorKey).toBe("pink");
    expect(getAutoCategoryKeys("Love").colorKey).toBe("indigo");
    expect(getAutoCategoryKeys("Outgoing Transfer").colorKey).toBe("amber");
  });

  it("does not read 'gastos' as gas or 'gift card' as a car", () => {
    expect(getAutoCategoryKeys("Gastos varios").iconKey).toBe("shapes");
    expect(getAutoCategoryKeys("Gift cards").iconKey).toBe("gift");
  });
});
