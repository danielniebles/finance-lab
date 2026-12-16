"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type SegmentOption<T extends string> = { value: T; label: React.ReactNode; icon?: React.ReactNode };

/**
 * Moves the shared pill under the checked segment. Writes straight to the
 * DOM (no state, no re-render): the first placement jumps, later ones slide
 * with `ease-spring`; resizes re-measure. Until it has placed the pill, the
 * group has no `data-ready` and the checked button paints its own fill —
 * so the server render and a no-JS page still show the selection.
 */
function placePill(group: HTMLElement, pill: HTMLElement, animate: boolean) {
  const checked = group.querySelector<HTMLElement>('[aria-checked="true"]');
  if (!animate) pill.style.transition = "none";
  pill.style.opacity = checked ? "1" : "0";
  if (checked) {
    pill.style.width = `${checked.offsetWidth}px`;
    pill.style.transform = `translateX(${checked.offsetLeft}px)`;
  }
  if (!animate) {
    void pill.offsetWidth; // flush, so the next placement animates
    pill.style.transition = "";
  }
}

function useSlidingPill(selectedKey: string) {
  const groupRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);

  // Selection changed: slide (jump on the very first placement).
  useLayoutEffect(() => {
    const group = groupRef.current;
    const pill = pillRef.current;
    if (!group || !pill) return;
    const first = group.dataset.ready === undefined;
    placePill(group, pill, !first);
    group.dataset.ready = "";
  }, [selectedKey]);

  // Group resized (viewport, dialog opening): follow without animating.
  useLayoutEffect(() => {
    const group = groupRef.current;
    const pill = pillRef.current;
    if (!group || !pill || typeof ResizeObserver === "undefined") return; // jsdom has none
    const observer = new ResizeObserver(() => placePill(group, pill, false));
    observer.observe(group);
    return () => observer.disconnect();
  }, []);

  return { groupRef, pillRef };
}

/**
 * Pick one of a few options (Expense / Income / Transfer, % m.v. / % EA).
 * Selection is neutral on purpose: status colours mean "over budget",
 * "overdue"…, not "this is an expense".
 */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  ariaLabel,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  size?: "sm" | "md";
  ariaLabel: string;
  className?: string;
}) {
  const { groupRef, pillRef } = useSlidingPill(value);

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "group/seg relative flex gap-0.5 rounded-lg border border-(--segment-border) bg-muted p-0.5",
        size === "md" && "w-full",
        className,
      )}
    >
      <span
        ref={pillRef}
        aria-hidden
        className="pointer-events-none absolute inset-y-0.5 left-0 rounded-md bg-(--segment-thumb) opacity-0 shadow-(--segment-thumb-shadow) transition-[transform,width] duration-500 ease-spring"
      />
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 [&_svg]:size-3.5",
              size === "md" ? "h-8 text-sm" : "h-6 px-2.5 text-xs",
              selected
                ? "bg-(--segment-thumb) text-foreground shadow-(--segment-thumb-shadow) group-data-ready/seg:bg-transparent group-data-ready/seg:shadow-none"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
