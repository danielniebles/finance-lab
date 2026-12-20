import { describe, it, expect } from "vitest";
import { merchantForNote } from "./merchant-logos";

describe("merchantForNote", () => {
  it("matches the merchant named in the note, case-insensitively", () => {
    expect(merchantForNote("Netflix")).toBe("netflix");
    expect(merchantForNote("Payu Netflix")).toBe("netflix");
    expect(merchantForNote("Spotify P Ca B F")).toBe("spotify");
    expect(merchantForNote("Medium Monthly")).toBe("medium");
  });

  it("names Claude for either the product or the company", () => {
    expect(merchantForNote("Anthropic Claude Sub")).toBe("claude");
    expect(merchantForNote("Anthropic")).toBe("claude");
    expect(merchantForNote("Claude Platform")).toBe("claude");
  });

  it("prefers the more specific merchant", () => {
    expect(merchantForNote("Apple TV")).toBe("appletv");
    expect(merchantForNote("Apple")).toBe("apple");
    // Paid through Mercado Pago, but the merchant is Paramount.
    expect(merchantForNote("Mercado Pago Paramount")).toBe("paramount");
  });

  it("uses the Amazon logo for Prime and Google's for Workspace", () => {
    expect(merchantForNote("Amazon")).toBe("amazon");
    expect(merchantForNote("Amazon Prime")).toBe("amazon");
    expect(merchantForNote("Prime Video")).toBe("amazon");
    expect(merchantForNote("Workspace Lila")).toBe("google");
    expect(merchantForNote("Google One")).toBe("google");
  });

  it("returns null with no note or no known merchant", () => {
    expect(merchantForNote(null)).toBeNull();
    expect(merchantForNote("  ")).toBeNull();
    expect(merchantForNote("Rappi Pro")).toBeNull();
    // Mercado Pago is how it was paid, not who: the row keeps its category icon.
    expect(merchantForNote("Mercado Pago Laika")).toBeNull();
    expect(merchantForNote("Disney+ - Mercadopago")).toBeNull();
  });
});
