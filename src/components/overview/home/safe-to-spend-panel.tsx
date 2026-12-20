import Link from "next/link";
import { SafeToSpendIcon } from "@/lib/icons";
import { PayBills } from "@/components/bills/pay-bills";
import { INLINE_LINK_CLASSES, Money, StatusChip, TEXT_LINK_CLASSES, TextLinkArrow } from "@/components/ds";
import type { WalletOption } from "@/components/shared/wallet-select";
import type { BillsForMonth } from "@/lib/queries/bills";
import type { SafeToSpendResult } from "@/lib/queries/safe-to-spend";
import {
  COMMITMENT_LABELS,
  daysUntil,
  namesSummary,
  needsCoverUntilIncome,
  shortDayLabel,
  type CommitmentKind,
} from "@/lib/safe-to-spend-display";
import { TONE_CLASSES, toneForSafeToSpend } from "@/lib/status";
import { cn } from "@/lib/utils";
import { InfoPopover } from "./info-popover";
import { InstallmentSuggestionLink } from "./make-installment-dialog";
import { Panel } from "./panel";
import { SafeToSpendSheet } from "./safe-to-spend-sheet";
import { appToday } from "@/lib/financial-period-utils";

// Chart series colours per commitment kind (DESIGN.md: never status colours).
const KIND_CLASSES: Record<CommitmentKind, string> = {
  bill: "bg-chart-2",
  installment: "bg-chart-5",
  vault: "bg-chart-3",
  essential: "bg-chart-7",
  card: "bg-chart-4",
  recurring: "bg-chart-6",
  savings: "bg-chart-1",
};
// Inferred amounts (expected, not certain) get a dashed swatch.
const DASHED: Partial<Record<CommitmentKind, string>> = { card: "border border-dashed border-chart-4" };
const HATCH = "bg-[repeating-linear-gradient(135deg,var(--chart-3)_0_3px,transparent_3px_6px)]";
const DEBTORS = "For debtors";

export type PayBillsData = { bills: BillsForMonth; walletOptions: WalletOption[] };

function optionalTotal(data: SafeToSpendResult): number {
  return Math.min(Math.max(0, data.safe), data.optional.reduce((s, o) => s + o.amount, 0));
}

function Projection({ data }: { data: SafeToSpendResult }) {
  const payday = shortDayLabel(data.periodEnd);
  if (data.safe < 0) return <>What&apos;s committed before payday is more than your spending wallets hold.</>;
  if (data.usualDailySpend === null) return <>Until payday on {payday}.</>;
  const optSum = data.optional.reduce((s, o) => s + o.amount, 0);
  const after = data.safe - optSum;
  const optNames = namesSummary(data.optional.map((o) => o.name), 2);
  return (
    <>
      At your usual <Money value={data.usualDailySpend} className="text-foreground" />/day{" "}
      {data.runsOutOn ? (
        <>
          it runs out around <b className="font-semibold">{shortDayLabel(data.runsOutOn)}</b>, before payday on {payday}.
        </>
      ) : (
        <>it lasts until payday on {payday}.</>
      )}
      {optSum > 0 && after >= 0 && (
        <>
          {" "}
          Funding {optNames} too would leave <Money value={after / data.daysLeft} className="text-foreground" />
          /day.
        </>
      )}
      {optSum > 0 && after < 0 && (
        <>
          {" "}
          Funding {optNames} too would put you <Money value={-after} className="text-foreground" /> short.
        </>
      )}
    </>
  );
}

function IncomeNotes({ data }: { data: SafeToSpendResult }) {
  const late = data.lateIncome[0];
  const first = data.incoming[0];
  return (
    <>
      {needsCoverUntilIncome(data) && first && (
        <p className={cn("text-sm leading-relaxed", TONE_CLASSES.danger.text)}>
          Until {first.name} lands you have <Money value={data.base} />: cover{" "}
          {daysUntil(appToday(), first.expectedOn)} {daysUntil(appToday(), first.expectedOn) === 1 ? "day" : "days"} from
          Savings.
        </p>
      )}
      {late && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {late.name} was expected around {shortDayLabel(late.expectedOn)} and isn&apos;t in yet, so it&apos;s no longer
          counted.{" "}
          <Link href={late.source === "declared" ? "/income" : "/expenses"} className={INLINE_LINK_CLASSES}>
            {late.source === "declared" ? "Check Income →" : "Log the income →"}
          </Link>
        </p>
      )}
    </>
  );
}

function Bar({ data }: { data: SafeToSpendResult }) {
  const { tone } = toneForSafeToSpend(data.state);
  const opt = optionalTotal(data);
  const safePart = Math.max(0, data.safe) - opt;
  if (data.committed + safePart + opt <= 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-meter-track"
        role="img"
        aria-label={`${data.committed} committed, ${Math.max(0, data.safe)} safe to spend${opt > 0 ? `, ${opt} of it if you fund optional vaults` : ""}`}
      >
        {data.groups.map((g) => (
          <div key={g.kind} className={KIND_CLASSES[g.kind]} style={{ flexGrow: g.total }} />
        ))}
        {opt > 0 && <div className={HATCH} style={{ flexGrow: opt }} />}
        {safePart > 0 && <div className={TONE_CLASSES[tone].fill} style={{ flexGrow: safePart }} />}
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          Committed <Money value={data.committed} className="text-foreground" />
        </span>
        <span>
          Safe <Money value={data.safe} tone={tone} />
          {opt > 0 && (
            <>
              {" "}
              · <Money value={data.safe - data.optional.reduce((s, o) => s + o.amount, 0)} className="text-foreground" />{" "}
              after{" "}
              {namesSummary(data.optional.map((o) => o.name), 2)}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function Row({
  swatch,
  label,
  sub,
  info,
  children,
  className,
}: {
  swatch?: string;
  label: React.ReactNode;
  sub?: React.ReactNode;
  info?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 py-2.5", className)}>
      <span className={cn("size-2.5 rounded-sm", swatch)} />
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
        {label}
        {info}
        {sub && <span className="text-xs">{sub}</span>}
      </span>
      {children}
    </div>
  );
}

function kindInfo(kind: CommitmentKind, data: SafeToSpendResult): React.ReactNode {
  if (kind === "card") {
    return (
      <InfoPopover title={COMMITMENT_LABELS.card}>
        Credit Cards payments with no installment linked that repeat in 2 of the last 3 periods, at their median. Left
        out of your usual pace, so they don&apos;t count twice.
      </InfoPopover>
    );
  }
  if (kind === "essential") {
    return (
      <InfoPopover title={COMMITMENT_LABELS.essential}>
        The Essentials block&apos;s budget minus what you&apos;ve spent on it this period, never below 0: one Essential
        over budget eats what another has left. Left out of your usual pace.
      </InfoPopover>
    );
  }
  if (kind === "savings" && data.savings) {
    return (
      <InfoPopover title={COMMITMENT_LABELS.savings}>
        <p>What the plan saves this period, held so it isn&apos;t spent.</p>
        <dl className="text-xs">
          <SumRow label="Income this period" value={<Money value={data.savings.income} />} />
          <SumRow label="− Budget" value={<Money value={data.savings.budget} />} />
          <SumRow label="− Already moved to savings" value={<Money value={data.savings.savedSoFar} />} />
          <SumRow
            label="Still to save"
            value={<Money value={data.savings.hold} />}
            total
          />
        </dl>
      </InfoPopover>
    );
  }
  if (kind !== "installment") return null;
  const debtors = data.notCounted.find((n) => n.label === DEBTORS);
  return (
    <InfoPopover title={COMMITMENT_LABELS.installment}>
      Slots due before payday.
      {data.installmentInterest > 0 && (
        <span>
          <Money value={data.installmentInterest} /> of it is interest.{" "}
          <Link href="/installments" className={INLINE_LINK_CLASSES}>
            See installments
          </Link>
        </span>
      )}
      {debtors && (
        <span>
          For debtors, not counted: <Money value={debtors.total} /> ({namesSummary(debtors.names)}), paid by them or from
          savings.
        </span>
      )}
    </InfoPopover>
  );
}

function IncomingRow({ data }: { data: SafeToSpendResult }) {
  if (data.incoming.length === 0) return null;
  const declared = data.incoming.every((f) => f.source === "declared");
  const sub = `${namesSummary(data.incoming.map((f) => f.name), 2)}${declared ? " · declared" : ""} ~${shortDayLabel(data.incoming[0].expectedOn)}`;
  return (
    <Row
      swatch="border border-dashed border-muted-foreground"
      label="Coming in"
      sub={sub}
      info={
        <InfoPopover title="Coming in">
          {declared ? (
            <>
              Income you declared in{" "}
              <Link href="/income" className={INLINE_LINK_CLASSES}>
                Income
              </Link>{" "}
              that lands in a spending wallet before payday. It stops counting once it&apos;s 3 days late.
            </>
          ) : (
            <>
              Income that arrived around the same day in each of the last 3 periods; this is the median. It stops
              counting once it&apos;s 3 days late. Declare it in Income to set it yourself.
            </>
          )}
        </InfoPopover>
      }
    >
      <Money value={data.incomingTotal} className="text-foreground" />
    </Row>
  );
}

function OptionalRows({ data }: { data: SafeToSpendResult }) {
  if (data.optional.length === 0) return null;
  const leaves = data.optional.map((_, i) => data.safe - data.optional.slice(0, i + 1).reduce((s, o) => s + o.amount, 0));
  return (
    <>
      <p className="pt-3.5 pb-1 font-heading text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Optional · leisure vaults
      </p>
      {data.optional.map((o, i) => (
        <Row
          key={o.name}
          swatch={HATCH}
          label={`Fund ${o.name}`}
          sub={
            <>
              leaves <Money value={leaves[i]} />
            </>
          }
          className="last:border-b-0"
        >
          <Money value={-o.amount} className="text-muted-foreground" />
        </Row>
      ))}
    </>
  );
}

function Breakdown({
  data,
  baseLabel,
  payBills,
  inSheet = false,
}: {
  data: SafeToSpendResult;
  baseLabel: string;
  payBills: PayBillsData;
  inSheet?: boolean;
}) {
  const { tone } = toneForSafeToSpend(data.state);
  const others = data.notCounted.filter((n) => n.label !== DEBTORS);
  return (
    <div className="flex min-w-0 flex-col text-sm">
      <div className="grid grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-border/60 pb-2.5">
        <span />
        <span className="font-medium">
          In spending wallets <span className="text-xs text-muted-foreground">· {baseLabel}</span>
        </span>
        <Money value={data.base} tone={data.base < 0 ? "danger" : undefined} className="font-semibold" />
      </div>
      <IncomingRow data={data} />
      {data.groups.map((g) => (
        <Row
          key={g.kind}
          swatch={DASHED[g.kind] ?? KIND_CLASSES[g.kind]}
          label={COMMITMENT_LABELS[g.kind]}
          sub={namesSummary(g.names)}
          info={kindInfo(g.kind, data)}
        >
          <Money value={-g.total} className="text-muted-foreground" />
        </Row>
      ))}
      <Row swatch={TONE_CLASSES[tone].fill} label={<span className="font-semibold text-foreground">Safe to spend</span>}>
        <Money value={data.safe} tone={tone} className="font-semibold" />
      </Row>
      <OptionalRows data={data} />
      {others.map((n) => (
        <p key={n.label} className="pt-2.5 text-xs text-muted-foreground">
          {n.label} · not counted: <Money value={n.total} /> ({namesSummary(n.names)})
        </p>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 pt-1.5">
        <InstallmentSuggestionLink context={data.suggestions} />
        {!inSheet && (
          <PayBills
            data={payBills.bills}
            walletOptions={payBills.walletOptions}
            className={cn(TEXT_LINK_CLASSES, "ml-auto cursor-pointer py-3")}
          >
            Pay bills
            <TextLinkArrow />
          </PayBills>
        )}
      </div>
    </div>
  );
}

/** One line of a worked-out sum inside an ⓘ popover; `total` closes it under a rule. */
function SumRow({ label, value, total = false }: { label: string; value: React.ReactNode; total?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-0.5", total && "mt-1 border-t border-border/60 pt-1.5 font-semibold text-foreground")}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** The card's label; the gauge marks the reading (DESIGN.md §7 "Icons"). */
function SafeToSpendTitle() {
  return (
    <h2 className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
      <SafeToSpendIcon className="size-4 shrink-0" aria-hidden="true" />
      Safe to spend until payday
    </h2>
  );
}

function SetupPrompt() {
  return (
    <Panel className="flex flex-col gap-2">
      <SafeToSpendTitle />
      <p className="text-sm text-muted-foreground">
        Mark your day-to-day wallets as Spending in{" "}
        <Link href="/settings/wallets" className={INLINE_LINK_CLASSES}>
          Settings › Wallets
        </Link>{" "}
        to see how much you can still spend before payday.
      </p>
    </Panel>
  );
}

/** Home card (ADR-067, ADR-068): spending wallets plus expected income, minus what's committed before payday. */
export function SafeToSpendPanel({ data, payBills }: { data: SafeToSpendResult; payBills: PayBillsData }) {
  const status = toneForSafeToSpend(data.state);
  const baseLabel = data.spendingWalletNames.join(", ");
  if (data.spendingWalletNames.length === 0) return <SetupPrompt />;

  return (
    <Panel className="grid gap-x-10 gap-y-5 md:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <SafeToSpendTitle />
          <StatusChip tone={status.tone}>{status.label}</StatusChip>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
          <Money
            value={data.safe}
            tone={data.safe < 0 ? "danger" : undefined}
            className="text-4xl font-semibold leading-none max-sm:text-3xl"
          />
          {data.safe >= 0 && (
            <span className="text-sm text-muted-foreground">
              <Money value={data.perDay} className="font-semibold text-foreground" /> a day · {data.daysLeft}{" "}
              {data.daysLeft === 1 ? "day" : "days"}
            </span>
          )}
        </div>
        <div className="max-md:hidden">
          <Bar data={data} />
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          <Projection data={data} />
        </p>
        <IncomeNotes data={data} />
        <SafeToSpendSheet
          period={`${shortDayLabel(appToday())} – ${shortDayLabel(data.periodEnd)}`}
          payBills={payBills}
        >
          <Breakdown data={data} baseLabel={baseLabel} payBills={payBills} inSheet />
        </SafeToSpendSheet>
      </div>
      <div className="max-md:hidden">
        <Breakdown data={data} baseLabel={baseLabel} payBills={payBills} />
      </div>
    </Panel>
  );
}
