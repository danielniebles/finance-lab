import { cn } from "@/lib/utils";

/** One thing to do on Home: what, why, and its button. */
export function TodoRow({
  title,
  detail,
  action,
  className,
}: {
  title: string;
  detail: React.ReactNode;
  action: React.ReactNode;
  className?: string;
}) {
  return (
    <li className={cn("grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-3 first:border-t-0", className)}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">{detail}</span>
      </span>
      {action}
    </li>
  );
}
