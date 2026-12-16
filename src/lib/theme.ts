/**
 * Theme = mode (light/dark) × family (Default / Signal / Native).
 *
 * Both live in cookies and the root layout reads them on the server, so the
 * first frame already has the right classes on <html> (no flash). Switching
 * on the client changes the classes and rewrites the cookies, no reload.
 * `THEME_FAMILY` (env) is only the family used until the cookie is set.
 * ADR-077.
 */

export const MODE_COOKIE = "theme";
export const FAMILY_COOKIE = "theme-family";

export const THEME_MODES = ["light", "dark"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const THEME_FAMILIES = ["default", "signal", "native"] as const;
export type ThemeFamily = (typeof THEME_FAMILIES)[number];

export const FAMILY_OPTIONS: { value: ThemeFamily; label: string; description: string }[] = [
  { value: "default", label: "Default", description: "Sora headings, DM Sans text, mono numbers. Green accent." },
  { value: "signal", label: "Signal", description: "Slate surfaces, teal accent, sharper contrast." },
  {
    value: "native",
    label: "Native",
    description: "System font on Apple devices (DM Sans elsewhere), system colours, translucent nav.",
  },
];

export function parseMode(value: string | undefined | null): ThemeMode {
  return value === "light" ? "light" : "dark";
}

function isFamily(value: string | undefined | null): value is ThemeFamily {
  return (THEME_FAMILIES as readonly string[]).includes(value ?? "");
}

/** Cookie first, then the deployment default, then "default". */
export function parseFamily(cookie: string | undefined | null, envDefault?: string | null): ThemeFamily {
  if (isFamily(cookie)) return cookie;
  if (isFamily(envDefault)) return envDefault;
  return "default";
}

/**
 * Classes for <html> (or a preview wrapper). Default has no family class:
 * its tokens are the `:root, .light` and `.dark` blocks in globals.css.
 */
export function themeClasses(mode: ThemeMode, family: ThemeFamily): string[] {
  return family === "default" ? [mode] : [mode, family];
}
