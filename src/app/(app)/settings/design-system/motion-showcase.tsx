"use client";

import { useState } from "react";
import { Masked, Meter, Money, SectionHeader, StatusChip } from "@/components/ds";
import { PrivacyToggle } from "@/components/shared/privacy-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const CURVES = [
  { name: "ease-spring", className: "ease-spring", note: "moves to a new place · ~3% overshoot" },
  { name: "ease-glide", className: "ease-glide", note: "values, fades · never past the target" },
];

/** Both motion curves side by side, played by one button (DESIGN.md §7 "Motion"). */
function Curves() {
  const [end, setEnd] = useState(false);
  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-card p-4">
      {CURVES.map((c) => (
        <div key={c.name} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="font-mono">{c.name}</span>
            <span className="text-muted-foreground">{c.note}</span>
          </div>
          <div className="relative h-6 rounded-full bg-meter-track">
            <span
              className={cn(
                "absolute top-1 left-1 size-4 rounded-full bg-primary transition-[left] duration-500",
                c.className,
                end && "left-[calc(100%-1.25rem)]",
              )}
            />
          </div>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={() => setEnd((v) => !v)}>
        Play
      </Button>
      <p className="text-xs text-muted-foreground">With reduced motion on, both land at once.</p>
    </div>
  );
}

/** Privacy mode: the same card masked and shown, with nothing moving. */
function Privacy() {
  const [masked, setMasked] = useState(false);
  return (
    <div className="space-y-4 rounded-xl border border-border/60 bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Net worth</span>
          <Masked masked={masked} className="font-mono text-2xl font-semibold">
            <Money value={48_250_000} />
          </Masked>
        </div>
        <StatusChip tone={masked ? "neutral" : "caution"}>
          Liquidity <Masked masked={masked}>low · 18.4%</Masked>
        </StatusChip>
      </div>
      <div className="flex items-center gap-2">
        <Meter value={62} label="Repaid" masked={masked} className="flex-1" />
        <Masked masked={masked} className="font-mono text-xs text-muted-foreground">62%</Masked>
      </div>
      <PrivacyToggle on={masked} onToggle={() => setMasked((v) => !v)} />
    </div>
  );
}

export function MotionShowcase() {
  return (
    <>
      <section className="space-y-4">
        <SectionHeader title="Motion" />
        <Curves />
      </section>
      <section className="space-y-4">
        <SectionHeader title="Privacy mode" />
        <Privacy />
      </section>
    </>
  );
}
