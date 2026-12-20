import { Button } from "@/components/ui/button";
import { HideIcon, ShowIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

/**
 * Shows or hides part of a list or a value ("Show finished (3)", "Hide
 * settled", "Show all 31"): a quiet ghost button with an eye. The label says
 * the state; it never turns teal, which is kept for actions (DESIGN.md §7).
 */
export function ToggleLink({
  shown,
  onToggle,
  children,
  className,
}: {
  /** Whether the hidden part is showing now (the eye closes to hide it). */
  shown: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = shown ? HideIcon : ShowIcon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-pressed={shown}
      className={cn("h-7 gap-1 text-xs text-muted-foreground", className)}
      onClick={onToggle}
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </Button>
  );
}
