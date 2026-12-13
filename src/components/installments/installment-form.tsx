"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ColorDot,
  DateField,
  Field,
  FieldGroupLabel,
  FormDialog,
  FormFooter,
  FormReadout,
  MoneyInput,
  Money,
  OptionSelect,
  SegmentedControl,
} from "@/components/ds";
import { createInstallment, updateInstallment, deleteInstallment } from "@/lib/actions/installments";
import { computeInstallmentDue, eaToMonthly, monthlyToEA } from "@/lib/installment-utils";
import { amountToDigits, localISODate, parseISODate } from "@/lib/form-format";
import type { InstallmentRow } from "@/lib/queries/installments";

type RateType = "monthly" | "annual_ea";

type FormCard = { id: string; name: string; color: string | null; billingClosingDay?: number | null };

type FormState = {
  description: string;
  totalAmount: string;
  numInstallments: string;
  interestRate: string; // always the value as displayed (m.v. or EA depending on rateType)
  rateType: RateType;
  startDate: string; // "YYYY-MM-DD"
  purchaseDate: string; // "YYYY-MM-DD" or "" (optional, ADR-075)
  notes: string;
  cardId: string | null;
  debtorId: string | null;
  fundingAccountId: string | null;
};

const EMPTY: FormState = {
  description: "",
  totalAmount: "",
  numInstallments: "1",
  interestRate: "",
  rateType: "monthly",
  startDate: "",
  purchaseDate: "",
  notes: "",
  cardId: null,
  debtorId: null,
  fundingAccountId: null,
};

function toFormState(row: InstallmentRow): FormState {
  return {
    description: row.description,
    totalAmount: amountToDigits(row.totalAmount),
    numInstallments: String(row.numInstallments),
    // stored value is always monthly — display as m.v.
    interestRate: row.monthlyInterestRate != null ? row.monthlyInterestRate.toFixed(4) : "",
    rateType: "monthly",
    startDate: localISODate(new Date(row.startDate)),
    purchaseDate: row.purchaseDate ? localISODate(new Date(row.purchaseDate)) : "",
    notes: row.notes ?? "",
    cardId: row.cardId,
    debtorId: row.debtorId,
    fundingAccountId: row.fundingAccountId,
  };
}

function initialForm(editing: InstallmentRow | null): FormState {
  return editing ? toFormState(editing) : EMPTY;
}

function dialogTitle(confirmingDelete: boolean, editing: boolean): string {
  if (confirmingDelete) return "Delete installment?";
  return editing ? "Edit installment" : "New installment";
}

export function InstallmentForm({
  open,
  onClose,
  editing,
  cards = [],
  debtors = [],
  accounts = [],
}: {
  open: boolean;
  onClose: () => void;
  editing: InstallmentRow | null;
  cards?: FormCard[];
  debtors?: { id: string; name: string }[];
  accounts?: { id: string; name: string }[];
}) {
  const [form, setForm] = useState<FormState>(() => initialForm(editing));
  const [pending, startTransition] = useTransition();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Re-sync whenever the dialog transitions to open — each row now owns a
  // dedicated form instance (editing is fixed per instance), so the reset
  // needs to key off `open`, not `editing` changing.
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(initialForm(editing));
      setConfirmingDelete(false);
    }
  }

  function set<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  /** Switch rate type, converting the displayed value so the user doesn't lose context. */
  function switchRateType(next: RateType) {
    if (next === form.rateType) return;
    setForm((prev) => ({ ...prev, rateType: next, interestRate: convertRateDisplay(prev.interestRate, next) }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const data = {
      description: form.description.trim(),
      totalAmount: parseFloat(form.totalAmount),
      numInstallments: parseInt(form.numInstallments, 10),
      monthlyInterestRate: monthlyRateOf(form),
      startDate: new Date(form.startDate + "T12:00:00"),
      purchaseDate: parseISODate(form.purchaseDate),
      notes: form.notes.trim() || undefined,
      cardId: form.cardId,
      debtorId: form.debtorId,
      fundingAccountId: form.fundingAccountId,
    };
    if (!data.description || isNaN(data.totalAmount) || isNaN(data.numInstallments)) return;

    startTransition(async () => {
      if (editing) {
        await updateInstallment(editing.id, data);
      } else {
        await createInstallment(data);
      }
      onClose();
    });
  }

  function handleDelete() {
    if (!editing) return;
    startTransition(async () => {
      await deleteInstallment(editing.id);
      onClose();
    });
  }

  const title = dialogTitle(confirmingDelete, editing !== null);

  if (confirmingDelete) {
    return (
      <DeleteConfirm
        open={open}
        onClose={onClose}
        title={title}
        description={editing?.description}
        pending={pending}
        onCancel={() => setConfirmingDelete(false)}
        onDelete={handleDelete}
      />
    );
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      onSubmit={handleSubmit}
      footer={
        <FormFooter>
          {editing && (
            <Button
              type="button"
              variant="destructive"
              className="sm:mr-auto"
              disabled={pending}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {editing ? "Save changes" : "Add installment"}
          </Button>
        </FormFooter>
      }
    >
      <PlanFields form={form} set={set} switchRateType={switchRateType} cards={cards} />
      <LinkFields form={form} set={set} cards={cards} debtors={debtors} accounts={accounts} />
    </FormDialog>
  );
}

/** Converts the displayed rate when switching m.v. ↔ EA, so the user doesn't lose context. */
function convertRateDisplay(value: string, next: RateType): string {
  const current = parseFloat(value);
  if (isNaN(current) || current <= 0) return "";
  return next === "annual_ea" ? monthlyToEA(current).toFixed(2) : (eaToMonthly(current) * 100).toFixed(4);
}

/** The monthly rate (% m.v.) to store, regardless of input mode. */
function monthlyRateOf(form: FormState): number | null {
  const v = parseFloat(form.interestRate);
  if (!form.interestRate.trim() || isNaN(v) || v <= 0) return null;
  if (form.rateType === "monthly") return v;
  return parseFloat((eaToMonthly(v) * 100).toFixed(4));
}

function DeleteConfirm({
  open,
  onClose,
  title,
  description,
  pending,
  onCancel,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string | undefined;
  pending: boolean;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <FormFooter>
          <Button type="button" variant="outline" onClick={onCancel} autoFocus>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={onDelete}>
            Delete
          </Button>
        </FormFooter>
      }
    >
      <p className="text-sm text-muted-foreground">
        This deletes <span className="font-medium text-foreground">{description}</span> and all its payment records.
      </p>
    </FormDialog>
  );
}

type SetField = <K extends keyof FormState>(field: K, value: FormState[K]) => void;

const RATE_OPTIONS = [
  { value: "monthly" as const, label: "% m.v." },
  { value: "annual_ea" as const, label: "% EA" },
];

/**
 * First / last cuota for the readout (German amortization decreases with
 * interest), billed by the card's period days once a card and date are set (ADR-071).
 */
function paymentPreview(form: FormState, monthlyRate: number | null, closingDay: number | null) {
  const total = parseFloat(form.totalAmount);
  const n = parseInt(form.numInstallments, 10);
  if (Number.isNaN(total) || total <= 0 || Number.isNaN(n) || n <= 0) return null;
  const startDate = parseISODate(form.startDate);
  const billing = startDate ? { startDate, closingDay } : undefined;
  const first = computeInstallmentDue(total, n, 1, monthlyRate, billing);
  const last = monthlyRate && n > 1 ? computeInstallmentDue(total, n, n, monthlyRate, billing) : null;
  return Number.isNaN(first) ? null : { first, last };
}

function PlanFields({
  form,
  set,
  switchRateType,
  cards,
}: {
  form: FormState;
  set: SetField;
  switchRateType: (next: RateType) => void;
  cards: FormCard[];
}) {
  const closingDay = cards.find((c) => c.id === form.cardId)?.billingClosingDay ?? null;
  const preview = paymentPreview(form, monthlyRateOf(form), closingDay);
  return (
    <>
      <Field label="Description" htmlFor="inst-description">
        <Input
          id="inst-description"
          value={form.description}
          onChange={(e) => set("description", e.target.value)}
          placeholder="e.g. iPhone"
          required
        />
      </Field>
      <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3">
        <Field label="Total amount" htmlFor="inst-total">
          <MoneyInput id="inst-total" value={form.totalAmount} onValueChange={(v) => set("totalAmount", v)} required />
        </Field>
        <Field label="Installments" htmlFor="inst-count">
          <div className="relative">
            <Input
              id="inst-count"
              inputMode="numeric"
              value={form.numInstallments}
              onChange={(e) => set("numInstallments", e.target.value.replace(/\D/g, "").slice(0, 3))}
              className="pr-16 font-mono"
              required
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
              months
            </span>
          </div>
        </Field>
      </div>
      {preview && (
        <FormReadout label={preview.last !== null ? "First → last payment (decreasing)" : "Monthly payment"}>
          <Money value={preview.first} />
          {preview.last !== null && (
            <>
              {" → "}
              <Money value={preview.last} />
            </>
          )}
        </FormReadout>
      )}
      <Field
        label="Interest rate"
        htmlFor="inst-rate"
        optional
        aside={
          <SegmentedControl
            size="sm"
            ariaLabel="Rate type"
            value={form.rateType}
            onChange={switchRateType}
            options={RATE_OPTIONS}
          />
        }
        hint={
          form.rateType === "monthly"
            ? "Mensual vencido — as shown on your statement."
            : "Efectiva anual — converted to monthly for the plan."
        }
      >
        <div className="relative">
          <Input
            id="inst-rate"
            inputMode="decimal"
            value={form.interestRate}
            onChange={(e) => set("interestRate", e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))}
            placeholder={form.rateType === "monthly" ? "e.g. 1.89" : "e.g. 25.37"}
            className="pr-8 font-mono"
          />
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">%</span>
        </div>
      </Field>
      <Field label="Purchase date" htmlFor="inst-purchase" optional>
        <DateField
          id="inst-purchase"
          value={form.purchaseDate}
          onChange={(v) => set("purchaseDate", v)}
          quickPicks={["today"]}
          placeholder="When you bought it"
          clearable
        />
      </Field>
      <Field label="First payment date" htmlFor="inst-start">
        <DateField id="inst-start" value={form.startDate} onChange={(v) => set("startDate", v)} required />
      </Field>
      <Field label="Notes" htmlFor="inst-notes" optional>
        <Input id="inst-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Anything to remember" />
      </Field>
    </>
  );
}

function LinkFields({
  form,
  set,
  cards,
  debtors,
  accounts,
}: {
  form: FormState;
  set: SetField;
  cards: FormCard[];
  debtors: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
}) {
  return (
    <>
      <FieldGroupLabel>Optional links</FieldGroupLabel>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Credit card">
          <OptionSelect
            ariaLabel="Credit card"
            value={form.cardId}
            onChange={(v) => set("cardId", v)}
            noneLabel="None"
            options={cards.map((c) => ({ value: c.id, label: c.name, leading: <ColorDot color={c.color} /> }))}
          />
        </Field>
        <Field label="For debtor">
          <OptionSelect
            ariaLabel="For debtor"
            value={form.debtorId}
            onChange={(v) => {
              set("debtorId", v);
              if (!v) set("fundingAccountId", null);
            }}
            noneLabel="None"
            options={debtors.map((d) => ({ value: d.id, label: d.name }))}
          />
        </Field>
      </div>
      {form.debtorId && (
        <Field label="Funding account" hint="The account you paid from. Each cuota paid creates a loan under this debtor.">
          <OptionSelect
            ariaLabel="Funding account"
            value={form.fundingAccountId}
            onChange={(v) => set("fundingAccountId", v)}
            noneLabel="None"
            options={accounts.map((a) => ({ value: a.id, label: a.name }))}
          />
        </Field>
      )}
    </>
  );
}
