import { cn } from "@/lib/utils";

/**
 * Top of a page (DESIGN.md §7 "Page actions").
 *
 * - `action`: the page's one primary action (usually a `HeaderAction`),
 *   top right. On phones it stays on the title row.
 * - `controls`: page controls in outline — month navigation, privacy, a
 *   secondary action. Left of the action from `lg` up; below lg (phones, tablets) a
 *   full-width row under the description; a control that should stretch
 *   across it (a month nav, Transfer) sets `max-lg:flex-1` itself, and one
 *   that needs a line of its own (a view switch) sets `max-lg:basis-full`.
 *   Order: view · scope (month, wallet) · toggles, then the action.
 *
 * Section-level actions (Manage cards, Add account…) belong in that
 * section's SectionHeader, not here.
 */
export function PageHeader({
  title,
  description,
  action,
  controls,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  controls?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2",
        "lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-end",
        className,
      )}
    >
      <h1 data-slot="page-title" className="col-start-1 row-start-1 min-w-0 font-heading text-2xl font-semibold">{title}</h1>
      {description && (
        <p className="col-span-2 row-start-2 max-w-prose text-sm text-muted-foreground lg:col-span-1 lg:col-start-1">
          {description}
        </p>
      )}
      {controls && (
        <div className="col-span-2 row-start-3 flex items-center gap-2 max-lg:flex-wrap lg:col-span-1 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-end">
          {controls}
        </div>
      )}
      {action && (
        <div className="col-start-2 row-start-1 justify-self-end lg:col-start-3 lg:row-span-2 lg:self-end">{action}</div>
      )}
    </header>
  );
}
