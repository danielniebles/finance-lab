import Link from "next/link";
import { ArrowRightIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

/**
 * The quiet "go on" link of a card or section ("Full analysis", "Manage",
 * "Pay bills"): small, muted, arrow icon, foreground on hover. Teal stays for
 * primary actions and for links inside a sentence (DESIGN.md §7 "Page actions").
 * Use the classes on a button that opens a dialog instead of navigating.
 */
export const TEXT_LINK_CLASSES =
  "inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground";

/** A link inside a sentence ("Add one via Manage cards."): teal, underline on hover. */
export const INLINE_LINK_CLASSES = "font-semibold text-primary underline-offset-4 hover:underline";

export function TextLinkArrow() {
  return <ArrowRightIcon className="size-3.5 shrink-0" aria-hidden />;
}

export function TextLink({
  href,
  children,
  className,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={cn(TEXT_LINK_CLASSES, className)}>
      {children}
      <TextLinkArrow />
    </Link>
  );
}
