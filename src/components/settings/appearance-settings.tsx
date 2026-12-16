"use client";

import { SegmentedControl } from "@/components/ds";
import { setTheme, useTheme } from "@/components/theme/use-theme";
import { CheckIcon, DarkThemeIcon, LightThemeIcon } from "@/lib/icons";
import { FAMILY_OPTIONS, themeClasses, type ThemeFamily, type ThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";

const CARD = "flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 sm:p-6";
const LABEL = "text-xs font-semibold uppercase tracking-wider text-muted-foreground";

/**
 * A small swatch of one family, drawn with that family's own tokens: the
 * wrapper carries the theme classes, so every token inside resolves to it.
 */
function FamilyPreview({ mode, family }: { mode: ThemeMode; family: ThemeFamily }) {
  return (
    <div
      aria-hidden
      className={cn(
        themeClasses(mode, family),
        "flex h-16 w-20 shrink-0 flex-col rounded-lg border border-border/60 bg-background p-1.5 sm:h-24 sm:w-full sm:p-2.5",
      )}
    >
      <div className="flex flex-1 flex-col gap-1 rounded-md bg-card p-1.5 text-card-foreground sm:gap-1.5 sm:p-2">
        <span className="font-heading text-sm leading-none font-bold sm:text-lg">Aa</span>
        <span className="h-1 w-3/5 rounded-full bg-primary" />
        <span className="hidden gap-1 sm:flex">
          <span className="size-2 rounded-full bg-success" />
          <span className="size-2 rounded-full bg-warning" />
          <span className="size-2 rounded-full bg-destructive" />
        </span>
      </div>
    </div>
  );
}

export function AppearanceSettings() {
  const { mode, family } = useTheme();

  return (
    <>
      <section className={CARD}>
        <span className={LABEL}>Mode</span>
        <SegmentedControl<ThemeMode>
          ariaLabel="Mode"
          value={mode}
          onChange={(next) => setTheme(next, family)}
          className="sm:w-auto sm:self-start"
          options={[
            { value: "light", label: "Light", icon: <LightThemeIcon aria-hidden /> },
            { value: "dark", label: "Dark", icon: <DarkThemeIcon aria-hidden /> },
          ]}
        />
      </section>

      <section className={CARD}>
        <span id="theme-label" className={LABEL}>
          Theme
        </span>
        <div role="radiogroup" aria-labelledby="theme-label" className="grid gap-3 sm:grid-cols-3">
          {FAMILY_OPTIONS.map((option) => {
            const selected = option.value === family;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(mode, option.value)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:flex-col sm:items-stretch sm:gap-2.5 sm:p-2.5",
                  selected ? "border-primary ring-1 ring-primary" : "border-border/60 hover:bg-muted/50",
                )}
              >
                <FamilyPreview mode={mode} family={option.value} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:px-0.5">
                  <span className="flex items-center justify-between gap-2 font-medium">
                    {option.label}
                    {selected && (
                      <span className="flex items-center gap-1 text-xs font-semibold text-primary">
                        <CheckIcon className="size-3.5" aria-hidden />
                        In use
                      </span>
                    )}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{option.description}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Applies right away and is remembered on this device.</p>
      </section>
    </>
  );
}
