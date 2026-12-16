import { describe, expect, it } from "vitest";
import { parseFamily, parseMode, themeClasses } from "./theme";

describe("parseMode", () => {
  it("is dark unless the cookie says light", () => {
    expect(parseMode("light")).toBe("light");
    expect(parseMode("dark")).toBe("dark");
    expect(parseMode(undefined)).toBe("dark");
    expect(parseMode("sepia")).toBe("dark");
  });
});

describe("parseFamily", () => {
  it("prefers the cookie", () => {
    expect(parseFamily("native", "signal")).toBe("native");
    expect(parseFamily("default", "signal")).toBe("default");
  });
  it("falls back to the env default, then default", () => {
    expect(parseFamily(undefined, "signal")).toBe("signal");
    expect(parseFamily("bogus", "native")).toBe("native");
    expect(parseFamily(undefined, undefined)).toBe("default");
    expect(parseFamily(undefined, "bogus")).toBe("default");
  });
});

describe("themeClasses", () => {
  it("adds no family class for default", () => {
    expect(themeClasses("dark", "default")).toEqual(["dark"]);
    expect(themeClasses("light", "native")).toEqual(["light", "native"]);
  });
});
