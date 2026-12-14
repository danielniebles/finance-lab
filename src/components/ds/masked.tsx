"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { MASK } from "./mask";

/**
 * Privacy masking for an amount: `MASK` while `masked`, `children` otherwise.
 *
 * Toggling fades the new state in (`ease-glide`) instead of swapping text
 * at once. Only the visible state is in the DOM, so a masked amount can't be
 * read, selected or measured; the first render doesn't animate.
 */
export function Masked({
  masked = false,
  children,
  className,
}: {
  masked?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [shown, setShown] = useState(masked);
  const [toggled, setToggled] = useState(false);
  if (shown !== masked) {
    setShown(masked);
    setToggled(true);
  }

  return (
    <span
      key={masked ? "masked" : "shown"}
      className={cn("inline-block", toggled && "animate-in fade-in-0 duration-300 ease-glide", className)}
    >
      {masked ? MASK : children}
    </span>
  );
}
