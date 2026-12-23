"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorDot, Field, FormDialog, FormFooter, FormReadout, Money, OptionSelect, SegmentedControl } from "@/components/ds";
import { UNDO_TOAST_MS } from "@/components/cost-plan/use-plan-action";
import { archiveVault, undoArchiveVault, type ArchiveUndo } from "@/lib/actions/vaults";
import { formatCOP } from "@/lib/format";
import { PERIODIC_VAULT } from "@/lib/periodic-purchases";
import type { VaultWithMetrics } from "@/lib/queries/vaults";
import type { AccountWithWallets } from "@/lib/queries/wallets";
import { TONE_CLASSES } from "@/lib/status";
import type { ArchiveMoney } from "@/lib/vault-money";
import { walletOptions } from "./entry-form";

export type ArchiveTargets = { vaults: VaultWithMetrics[]; walletAccounts: AccountWithWallets[] };

type Choice = { to: ArchiveMoney["to"]; walletId: string | null; vaultId: string | null };

/** The chosen destination, or null while something is still missing. */
export function moneyFor(choice: Choice, onlyWrittenDown: boolean): ArchiveMoney | null {
  if (choice.to === "vault") return choice.vaultId ? { to: "vault", vaultId: choice.vaultId } : null;
  if (onlyWrittenDown) return { to: "wallet", walletId: null };
  return choice.walletId ? { to: "wallet", walletId: choice.walletId } : null;
}

function walletHint(unsourced: number, onlyWrittenDown: boolean): string {
  if (onlyWrittenDown) return "No wallet ever gave this money, so it only leaves the vault: no balance changes.";
  const refund = "It comes off what you spent in the category it was set aside under. It isn't income.";
  return unsourced > 0 ? `${refund} ${formatCOP(unsourced)} never came from a wallet, so that part only leaves the vault.` : refund;
}

async function undo(step: ArchiveUndo) {
  try {
    const res = await undoArchiveVault(step);
    if (res.error) toast.error(res.error);
    else toast.success("Undone");
  } catch {
    toast.error("Couldn't undo it. Try again.");
  }
}

type MoneyFieldsProps = { vault: VaultWithMetrics; targets: ArchiveTargets; choice: Choice; onChange: (c: Choice) => void; onlyWrittenDown: boolean; disabled: boolean };

/** Where the balance goes: nothing is archived with money inside (ADR-094). */
function MoneyFields({ vault, targets, choice, onChange, onlyWrittenDown, disabled }: MoneyFieldsProps) {
  const others = targets.vaults.filter((v) => v.id !== vault.id);
  const hint = walletHint(vault.origin.unsourced, onlyWrittenDown);
  return (
    <>
      <FormReadout label="Still in the vault">
        <Money value={vault.balance} />
      </FormReadout>
      <Field label="What happens to it" hint={choice.to === "wallet" && onlyWrittenDown ? hint : undefined}>
        <SegmentedControl
          ariaLabel="What happens to the money"
          value={choice.to}
          onChange={(to) => onChange({ ...choice, to })}
          options={[
            { value: "wallet" as const, label: onlyWrittenDown ? "Take it out" : "Back to a wallet" },
            { value: "vault" as const, label: "To another vault" },
          ]}
        />
      </Field>
      {choice.to === "wallet" && !onlyWrittenDown && (
        <Field label="Wallet" hint={hint}>
          <OptionSelect
            ariaLabel="Wallet that gets the money back"
            value={choice.walletId}
            onChange={(walletId) => onChange({ ...choice, walletId })}
            options={walletOptions(targets.walletAccounts)}
            placeholder="Choose a wallet"
            disabled={disabled}
          />
        </Field>
      )}
      {choice.to === "vault" && (
        <Field label="Vault" hint="No wallet changes.">
          <OptionSelect
            ariaLabel="Vault that gets the money"
            value={choice.vaultId}
            onChange={(vaultId) => onChange({ ...choice, vaultId })}
            options={others.map((v) => ({ value: v.id, label: `${v.name} — ${formatCOP(v.balance)}`, leading: <ColorDot color={v.color} /> }))}
            placeholder="Choose a vault"
            disabled={disabled}
          />
        </Field>
      )}
    </>
  );
}

function ArchiveNote({ vault }: { vault: VaultWithMetrics }) {
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{vault.name}</span> will be hidden from the dashboard. Its entries are kept.
      {vault.goalType === "RECURRING" && " Its costs leave the recurring list and wait in Expenses › Analysis › Blocks › To plan."}
      {vault.name === PERIODIC_VAULT && " Their part of the monthly budgets goes too."}
    </p>
  );
}

type Props = ArchiveTargets & { open: boolean; vault: VaultWithMetrics; onBack: () => void; onClose: () => void };

export function ArchiveVaultDialog({ open, vault, vaults, walletAccounts, onBack, onClose }: Props) {
  const [choice, setChoice] = useState<Choice>({ to: "wallet", walletId: vault.origin.walletId, vaultId: null });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const hasMoney = vault.balance > 0;
  const onlyWrittenDown = vault.origin.unsourced >= vault.balance;
  const money = hasMoney ? moneyFor(choice, onlyWrittenDown) : null;

  function archive() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await archiveVault(vault.id, money ?? undefined);
        if (res.error) return setError(res.error);
        const step = res.undo;
        toast.success(`${vault.name} archived`, step && { duration: UNDO_TOAST_MS, action: { label: "Undo", onClick: () => void undo(step) } });
        onClose();
      } catch {
        setError("Couldn't archive it. Try again.");
      }
    });
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Archive vault?"
      footer={
        <FormFooter hint={error ? <span className={TONE_CLASSES.danger.text}>{error}</span> : undefined}>
          <Button type="button" variant="outline" onClick={onBack} disabled={pending} autoFocus>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={pending || (hasMoney && !money)} onClick={archive}>
            {pending ? "Archiving…" : "Archive"}
          </Button>
        </FormFooter>
      }
    >
      <ArchiveNote vault={vault} />
      {hasMoney && (
        <MoneyFields vault={vault} targets={{ vaults, walletAccounts }} choice={choice} onChange={setChoice} onlyWrittenDown={onlyWrittenDown} disabled={pending} />
      )}
    </FormDialog>
  );
}
