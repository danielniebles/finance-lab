"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { UNDO_TOAST_MS } from "@/components/cost-plan/use-plan-action";
import { FormDialog, FormFooter, FormReadout, Money, MoneyInput, SectionHeader } from "@/components/ds";
import { Button } from "@/components/ui/button";
import { moveLeftover, undoLeftover, type LeftoverMoves, type LeftoverUndo } from "@/lib/actions/leftover";
import { costNeeds, shareByDate, type CostNeed, type DatedCost } from "@/lib/cost-plan";
import { spare } from "@/lib/leftover";
import type { Leftover } from "@/lib/queries/leftover";
import { shortDayLabel } from "@/lib/safe-to-spend-display";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";
import { Panel } from "./panel";

type Props = {
  leftover: Leftover;
  /** Costs due before the next prima, by date. */
  dated: DatedCost[];
  /** "the June prima" */
  until: string;
  savings: { name: string } | null;
};

/** Rows the Change dialog shows before "Also …". */
const FIRST_COSTS = 3;

function suggest(amount: number, dated: DatedCost[]): LeftoverMoves {
  const { byCost, rest } = shareByDate(amount, dated);
  return { costs: [...byCost].map(([id, part]) => ({ id, amount: part })), savings: rest };
}

function total(m: LeftoverMoves): number {
  return m.costs.reduce((s, c) => s + c.amount, m.savings);
}

async function undo(steps: LeftoverUndo) {
  try {
    await undoLeftover(steps);
    toast.success("Undone");
  } catch {
    toast.error("Couldn't undo it. Try again.");
  }
}

function useMove(walletId: string, onDone?: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const move = (moves: LeftoverMoves, done: string) =>
    startTransition(async () => {
      setError(null);
      try {
        const res = await moveLeftover(walletId, moves);
        if (res.error) return setError(res.error);
        const steps = res.undo;
        toast.success(done, steps && { duration: UNDO_TOAST_MS, action: { label: "Undo", onClick: () => void undo(steps) } });
        onDone?.();
      } catch {
        setError("Couldn't move it. Try again.");
      }
    });
  return { move, error, pending };
}

/** Why this amount: what's kept, and where that figure comes from. */
function Why({ leftover }: { leftover: Leftover }) {
  return (
    <>
      Keeps <Money value={leftover.reserve} className="text-foreground" /> until {shortDayLabel(leftover.payday)}: what you spent in these days in one of your higher months.
      {leftover.committed > 0 && (
        <>
          {" "}
          Also keeps <Money value={leftover.committed} className="text-foreground" /> still to pay.
        </>
      )}
    </>
  );
}

function MoveRow({ title, detail, amount, savings }: { title: string; detail: React.ReactNode; amount: number; savings?: boolean }) {
  return (
    <li className="grid min-h-14 grid-cols-[0.625rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
      <span aria-hidden className={cn("size-2.5 rounded-sm", savings ? "bg-chart-1" : "bg-chart-3")} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </span>
      <Money value={amount} className="text-sm font-medium" />
    </li>
  );
}

function costDetail(need: CostNeed, amount: number) {
  const left = need.toGo - amount;
  return (
    <>
      Due {shortDayLabel(need.dueOn)} ·{" "}
      {left < 1 ? (
        "covers it"
      ) : (
        <>
          <Money value={left} /> to go
        </>
      )}
    </>
  );
}

/** Home, last days of the month (ADR-093): what's left goes to what's due next, then to savings. */
export function LeftoverCard({ leftover, dated, until, savings }: Props) {
  const [editing, setEditing] = useState(false);
  const { move, error, pending } = useMove(leftover.wallet.id);
  const needs = costNeeds(dated);
  const moves = suggest(leftover.movable, dated);
  const toSavings = savings ? moves.savings : 0;
  return (
    <Panel>
      <div className="flex h-full flex-col gap-3">
        <SectionHeader title="Left over this month" trailing={<Money value={leftover.movable} className="text-xl font-semibold" />} />
        <p className="text-sm leading-relaxed text-muted-foreground">
          {needs.length === 0 && <>Every cost until {until} is covered. </>}
          <Why leftover={leftover} />
        </p>
        <ul className="flex flex-col">
          {moves.costs.map((c) => {
            const need = needs.find((n) => n.id === c.id);
            return need && <MoveRow key={c.id} title={need.name} detail={costDetail(need, c.amount)} amount={c.amount} />;
          })}
          {toSavings > 0 && <MoveRow title="Savings" detail={needs.length === 0 ? "All of it" : "Yours to keep"} amount={toSavings} savings />}
        </ul>
        {error && (
          <p role="alert" className={cn("text-sm", TONE_CLASSES.danger.text)}>
            {error}
          </p>
        )}
        <div className="mt-auto flex flex-wrap gap-2 max-sm:[&>*]:h-11 max-sm:[&>*]:flex-1">
          <Button disabled={pending || total({ ...moves, savings: toSavings }) <= 0} onClick={() => move({ ...moves, savings: toSavings }, "Moved")}>
            {pending ? "Moving…" : "Move it"}
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
      </div>
      {editing && <ChangeDialog leftover={leftover} dated={dated} needs={needs} savings={savings} onClose={() => setEditing(false)} />}
    </Panel>
  );
}

function AmountRow({ id, title, detail, value, disabled, onChange }: { id: string; title: string; detail: React.ReactNode; value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-3 border-t border-border/60 py-2 first:border-t-0">
      <label htmlFor={id} className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </label>
      <MoneyInput id={id} value={value} onValueChange={onChange} disabled={disabled} />
    </li>
  );
}

type Amounts = Record<string, string>;
const SAVINGS = "savings";

function toAmounts(m: LeftoverMoves): Amounts {
  return Object.fromEntries([...m.costs.map((c) => [c.id, String(c.amount)]), [SAVINGS, m.savings > 0 ? String(m.savings) : ""]]);
}

/** Why these amounts can't be moved, or null. */
function problem(moving: number, balance: number, needs: CostNeed[], amounts: Amounts): string | null {
  const over = needs.find((n) => Number(amounts[n.id] || 0) > n.toGo + 1);
  if (over) return `${over.name} needs less than that.`;
  if (moving > balance) return "That's more than the wallet holds.";
  return moving > 0 ? null : "Add an amount to move.";
}

/** "Change": the dates only make the first suggestion; the user puts the money where they want. */
function ChangeDialog({ leftover, dated, needs, savings, onClose }: Omit<Props, "until"> & { needs: CostNeed[]; onClose: () => void }) {
  const [keep, setKeep] = useState(String(leftover.reserve));
  const [amounts, setAmounts] = useState(() => toAmounts(suggest(leftover.movable, dated)));
  const [all, setAll] = useState(false);
  const { move, error, pending } = useMove(leftover.wallet.id, onClose);
  const { wallet, committed } = leftover;
  const visible = all ? needs : needs.filter((n, i) => i < FIRST_COSTS || Number(amounts[n.id] || 0) > 0);
  const hidden = needs.filter((n) => !visible.includes(n));
  const moves: LeftoverMoves = {
    costs: needs.flatMap((n) => (Number(amounts[n.id] || 0) > 0 ? [{ id: n.id, amount: Number(amounts[n.id]) }] : [])),
    savings: savings ? Number(amounts[SAVINGS] || 0) : 0,
  };
  const moving = total(moves);
  const issue = problem(moving, wallet.balance, needs, amounts);
  const set = (id: string) => (v: string) => setAmounts({ ...amounts, [id]: v });
  const changeKeep = (v: string) => {
    setKeep(v);
    setAmounts(toAmounts(suggest(spare(wallet.balance, committed, Number(v || 0)), dated)));
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Left over this month"
      description="Put it where you want. The dates decide only the first suggestion."
      onSubmit={(e) => {
        e.preventDefault();
        if (!issue) move(moves, "Moved");
      }}
      footer={
        <FormFooter hint={(error ?? issue) && <span className={TONE_CLASSES.danger.text}>{error ?? issue}</span>}>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || issue !== null}>
            Move <Money value={moving} />
          </Button>
        </FormFooter>
      }
    >
      <ul className="flex flex-col">
        <AmountRow id="leftover-keep" title="Keep until payday" detail="From your usual spending. Changes only this time." value={keep} disabled={pending} onChange={changeKeep} />
        {visible.map((n) => (
          <AmountRow
            key={n.id}
            id={`leftover-${n.id}`}
            title={n.name}
            detail={
              <>
                {shortDayLabel(n.dueOn)} · <Money value={n.toGo} /> to go
              </>
            }
            value={amounts[n.id] ?? ""}
            disabled={pending}
            onChange={set(n.id)}
          />
        ))}
        {savings && <AmountRow id="leftover-savings" title="Savings" detail="Not for a known cost" value={amounts[SAVINGS] ?? ""} disabled={pending} onChange={set(SAVINGS)} />}
      </ul>
      {hidden.length > 0 && (
        <Button type="button" variant="ghost" className="h-auto min-h-11 justify-start whitespace-normal px-0 text-left text-muted-foreground" onClick={() => setAll(true)}>
          Also {new Intl.ListFormat("en").format(hidden.map((n) => n.name))}
        </Button>
      )}
      <div className="flex flex-col gap-2">
        <FormReadout label="Moving">
          <Money value={moving} />
        </FormReadout>
        <FormReadout label={`Stays in ${wallet.name}`}>
          <Money value={wallet.balance - moving} />
        </FormReadout>
      </div>
    </FormDialog>
  );
}
