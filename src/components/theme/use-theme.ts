"use client";

import { useSyncExternalStore } from "react";
import {
  FAMILY_COOKIE,
  MODE_COOKIE,
  THEME_FAMILIES,
  THEME_MODES,
  themeClasses,
  type ThemeFamily,
  type ThemeMode,
} from "@/lib/theme";

const ONE_YEAR = 31536000;

// <html>'s classes are the source of truth: the server set them from the
// cookies, and setTheme() changes them. Every reader (sidebar toggle,
// Settings › Appearance) subscribes to them, so they never disagree.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function readTheme(): string {
  const list = document.documentElement.classList;
  const mode: ThemeMode = list.contains("light") ? "light" : "dark";
  const family: ThemeFamily = THEME_FAMILIES.find((f) => f !== "default" && list.contains(f)) ?? "default";
  return `${mode}|${family}`;
}

/** Switches <html> in place (no reload) and remembers it for the server. */
export function setTheme(mode: ThemeMode, family: ThemeFamily) {
  const list = document.documentElement.classList;
  list.remove(...THEME_MODES, ...THEME_FAMILIES);
  list.add(...themeClasses(mode, family));
  document.cookie = `${MODE_COOKIE}=${mode};path=/;max-age=${ONE_YEAR};SameSite=Lax`;
  document.cookie = `${FAMILY_COOKIE}=${family};path=/;max-age=${ONE_YEAR};SameSite=Lax`;
}

export function useTheme(): { mode: ThemeMode; family: ThemeFamily } {
  // Server snapshot is a guess (dark/default); React re-renders with the real
  // classes right after hydration, without a mismatch error.
  const snapshot = useSyncExternalStore(subscribe, readTheme, () => "dark|default");
  const [mode, family] = snapshot.split("|") as [ThemeMode, ThemeFamily];
  return { mode, family };
}
