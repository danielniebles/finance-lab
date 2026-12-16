// @vitest-environment node
//
// Guards the family contract (ADR-078): components never know which theme
// family is on. A family changes how they look through tokens (globals.css)
// or by drawing their `data-slot` hooks in its own stylesheet
// (src/app/themes/<family>.css) — never through `native:` / `signal:`
// variants in a className. Fails with file:line on any hit.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const SCAN = ["src/components", "src/app", "src/lib"];
const FAMILY_VARIANT = /(?<![\w.-])(?:native|signal):[a-z[(!-]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("theme family slots", () => {
  it("no component styles itself per family", () => {
    const hits: string[] = [];
    for (const path of SCAN.flatMap((d) => files(join(ROOT, d)))) {
      const rel = relative(ROOT, path).split("\\").join("/");
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (FAMILY_VARIANT.test(line)) hits.push(`${rel}:${i + 1}  ${line.trim()}`);
        });
    }
    expect(hits, "Use a token or a data-slot drawn in src/app/themes/*.css instead").toEqual([]);
  });

  it("the regex catches a family variant and ignores plain object keys", () => {
    expect(FAMILY_VARIANT.test('className="native:rounded-full"')).toBe(true);
    expect(FAMILY_VARIANT.test('"signal:bg-card"')).toBe(true);
    expect(FAMILY_VARIANT.test("signal: abort.signal,")).toBe(false);
  });
});
