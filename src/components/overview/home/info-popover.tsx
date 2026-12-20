"use client";

import { InfoIcon } from "@/lib/icons";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";

/** ⓘ next to a row label; the explanation opens on click/tap (ADR-068). */
export function InfoPopover({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`How ${title} is worked out`}
        className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/80 outline-none after:absolute after:-inset-3.5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <InfoIcon className="size-4" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className="flex flex-col gap-1.5 leading-relaxed text-muted-foreground">
        <PopoverTitle className="text-foreground">{title}</PopoverTitle>
        {/* One flow block: as direct flex items, the text and each <Money> broke onto their own lines. */}
        <div className="space-y-1.5">{children}</div>
      </PopoverContent>
    </Popover>
  );
}
