"use client";

import { useState, useMemo } from "react";
import { PageHeader, SectionHeader, SegmentedControl } from "@/components/ds";
import { PrivacyToggle } from "@/components/shared/privacy-toggle";
import { cardStatus, filterByWhose, interestSummary, nextCardDue, whoseCounts, type Whose } from "@/lib/installment-display";
import { Button } from "@/components/ui/button";
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel";
import { MonthNav } from "./month-nav";
import { InstallmentActions } from "./installment-actions";
import { InstallmentsSummary } from "./installments-summary";
import { DueThisMonthTable } from "./due-this-month-table";
import { AllInstallmentsTable } from "./all-installments-table";
import { CreditCardTile } from "./credit-card-tile";
import { CreditCardManager } from "./credit-card-manager";
import { computeMonthSummary, overdueSlots } from "@/lib/installment-utils";
import type { InstallmentRow, MonthSummary, CreditCardSummary } from "@/lib/queries/installments";
import type { WalletOption } from "@/components/shared/wallet-select";
import type { CategoryOption } from "@/lib/queries/expenses";

// ─── Filters ──────────────────────────────────────────────────────────────────

/**
 * A selected card filters the whole page; the interest follows it. The whose
 * filter narrows both tables (To pay, All installments), not the hero (ADR-075).
 */
function useInstallmentFilters(allInstallments: InstallmentRow[], summary: MonthSummary, month: number, year: number) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [whose, setWhose] = useState<Whose>("all");

  const installments = useMemo(
    () => (selectedCardId ? allInstallments.filter((i) => i.cardId === selectedCardId) : allInstallments),
    [allInstallments, selectedCardId],
  );
  const activeSummary = useMemo(
    () => (selectedCardId ? computeMonthSummary(month, year, installments) : summary),
    [selectedCardId, installments, month, year, summary],
  );
  const interest = useMemo(
    () => interestSummary(installments, activeSummary.dueThisMonth, "all"),
    [installments, activeSummary],
  );
  const tableInstallments = useMemo(() => filterByWhose(installments, whose), [installments, whose]);
  const tableSummary = useMemo(
    () => (whose === "all" ? activeSummary : computeMonthSummary(month, year, tableInstallments)),
    [whose, activeSummary, month, year, tableInstallments],
  );

  return {
    selectedCardId,
    toggleCard: (cardId: string) => setSelectedCardId((prev) => (prev === cardId ? null : cardId)),
    activeSummary,
    interest,
    whose,
    setWhose,
    counts: whoseCounts(installments),
    tableInstallments,
    tableSummary,
  };
}

function WhoseControl({
  value,
  onChange,
  counts,
  className,
}: {
  value: Whose;
  onChange: (w: Whose) => void;
  counts: Record<Whose, number>;
  className?: string;
}) {
  return (
    <SegmentedControl
      size="sm"
      ariaLabel="Whose installments"
      value={value}
      onChange={onChange}
      options={[
        { value: "all", label: `All · ${counts.all}` },
        { value: "mine", label: `Mine · ${counts.mine}` },
        { value: "debtors", label: `For debtors · ${counts.debtors}` },
      ]}
      className={className}
    />
  );
}

/** Credit cards — click one to filter the whole page to it. */
function CardsSection({
  cards,
  dues,
  month,
  year,
  masked,
  selectedCardId,
  onCardClick,
  onManage,
}: {
  cards: CreditCardSummary[];
  dues: MonthSummary["dueThisMonth"];
  month: number;
  year: number;
  masked: boolean;
  selectedCardId: string | null;
  onCardClick: (cardId: string) => void;
  onManage: () => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader
        title="Credit cards"
        trailing={
          <Button variant="outline" size="sm" onClick={onManage}>
            Manage cards
          </Button>
        }
      />
      {cards.length > 0 ? (
        <Carousel opts={{ align: "start" }}>
          <CarouselContent>
            {cards.map((c) => (
              // py-1: room for the selected tile's border — the viewport's
              // overflow-hidden otherwise clips it at the top/bottom edge.
              <CarouselItem key={c.id} className="basis-auto py-1">
                <CreditCardTile
                  card={c}
                  status={cardStatus(c, dues, month, year)}
                  masked={masked}
                  selected={selectedCardId === null ? undefined : selectedCardId === c.id}
                  onCardClick={() => onCardClick(c.id)}
                />
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      ) : (
        <p className="text-sm text-muted-foreground">
          No credit cards yet. Add one via{" "}
          <button onClick={onManage} className="underline underline-offset-2 transition-colors hover:text-foreground">
            Manage cards
          </button>
          .
        </p>
      )}
    </section>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

type Props = {
  month: number;
  year: number;
  /** The running financial month (MonthNav's "Today"). */
  currentMonth: { month: number; year: number };
  allInstallments: InstallmentRow[];
  summary: MonthSummary;
  cards: CreditCardSummary[];
  formCards: { id: string; name: string; color: string | null }[];
  formDebtors: { id: string; name: string }[];
  formAccounts: { id: string; name: string }[];
  walletOptions: WalletOption[];
  categories: CategoryOption[];
};

export function InstallmentsDashboard({
  month,
  year,
  currentMonth,
  allInstallments,
  summary,
  cards,
  formCards,
  formDebtors,
  formAccounts,
  walletOptions,
  categories,
}: Props) {
  const [privacyMode, setPrivacyMode] = useState(false);
  const [cardManagerOpen, setCardManagerOpen] = useState(false);
  const [showOverdue, setShowOverdue] = useState(false);
  const filters = useInstallmentFilters(allInstallments, summary, month, year);
  const { activeSummary, tableSummary, tableInstallments } = filters;

  const overdue = useMemo(() => overdueSlots(month, year, tableInstallments), [month, year, tableInstallments]);
  const shownOverdue = showOverdue ? overdue : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Installments"
        description="Credit card installment tracker"
        controls={
          <>
            {/* Filters both tables (To pay, All installments), not the hero. */}
            <WhoseControl value={filters.whose} onChange={filters.setWhose} counts={filters.counts} className="max-sm:hidden" />
            <MonthNav month={month} year={year} current={currentMonth} />
            <PrivacyToggle on={privacyMode} onToggle={() => setPrivacyMode((prev) => !prev)} />
          </>
        }
        action={<InstallmentActions formCards={formCards} formDebtors={formDebtors} formAccounts={formAccounts} />}
      />
      {/* Phones: the header's control row has no room left, so the filter gets its own row. */}
      <WhoseControl
        value={filters.whose}
        onChange={filters.setWhose}
        counts={filters.counts}
        className="-mt-3 w-full sm:hidden"
      />

      <InstallmentsSummary
        summary={activeSummary}
        nextDue={nextCardDue(cards, activeSummary.dueThisMonth)}
        interest={filters.interest}
        month={month}
        year={year}
        masked={privacyMode}
      />

      <CardsSection
        cards={cards}
        dues={summary.dueThisMonth}
        month={month}
        year={year}
        masked={privacyMode}
        selectedCardId={filters.selectedCardId}
        onCardClick={filters.toggleCard}
        onManage={() => setCardManagerOpen(true)}
      />

      {/* Due this month — unpaid first, paid folded away */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          title={`To pay this month · ${tableSummary.dueThisMonth.filter((d) => d.payment === null).length}`}
          trailing={
            overdue.length > 0 && (
              <Button variant="outline" size="sm" aria-pressed={showOverdue} onClick={() => setShowOverdue((v) => !v)}>
                {showOverdue ? "Hide earlier unpaid" : `Earlier unpaid · ${overdue.length}`}
              </Button>
            )
          }
        />
        {tableSummary.dueThisMonth.length === 0 && shownOverdue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No installments due this month.</p>
        ) : (
          <DueThisMonthTable
            dueThisMonth={tableSummary.dueThisMonth}
            overdue={shownOverdue}
            totalObligation={tableSummary.totalObligation}
            cardDueDays={new Map(cards.map((c) => [c.id, c.paymentDueDay]))}
            month={month}
            year={year}
            walletOptions={walletOptions}
            categories={categories}
          />
        )}
      </section>

      {/* All installments */}
      <AllInstallmentsTable
        installments={tableInstallments}
        formCards={formCards}
        formDebtors={formDebtors}
        formAccounts={formAccounts}
      />

      {/* Credit card manager dialog */}
      <CreditCardManager open={cardManagerOpen} onClose={() => setCardManagerOpen(false)} cards={cards} />
    </div>
  );
}
