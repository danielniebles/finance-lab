import { TONE_CLASSES, type Tone } from "@/lib/status";
import { cn } from "@/lib/utils";

/** value as a share of max, clamped to 0–100. */
function percentOf(value: number, max: number): number {
  return max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
}

function MeterFill({ pct, tone }: { pct: number; tone: Tone }) {
  return (
    <div className="absolute inset-0 overflow-hidden rounded-full">
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-glide", TONE_CLASSES[tone].fill)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Horizontal progress meter on the themed `meter-track`.
 *
 * - `value` / `max` set the fill (clamped to the track).
 * - `target` (same unit as value) draws a tick, e.g. the 20% savings target
 *   on a 0–40% scale.
 * - `label` is required: it names the meter for screen readers.
 * - `masked` (privacy mode) keeps the grey track and drops the fill, so the
 *   layout doesn't jump when privacy toggles.
 */
export function Meter({
  value,
  max = 100,
  target,
  tone = "positive",
  label,
  size = "md",
  masked = false,
  className,
}: {
  value: number;
  max?: number;
  target?: number;
  tone?: Tone;
  label: string;
  size?: "sm" | "md";
  masked?: boolean;
  className?: string;
}) {
  const pct = percentOf(value, max);
  const targetPct = target === undefined || masked ? null : percentOf(target, max);

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={masked ? undefined : value}
      aria-valuetext={masked ? "Hidden" : undefined}
      className={cn(
        "relative w-full rounded-full bg-meter-track",
        size === "sm" ? "h-1.5" : "h-2",
        className,
      )}
    >
      {!masked && <MeterFill pct={pct} tone={tone} />}
      {targetPct !== null && (
        <div
          aria-hidden
          data-slot="meter-target"
          className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
          style={{ left: `${targetPct}%` }}
        />
      )}
    </div>
  );
}
