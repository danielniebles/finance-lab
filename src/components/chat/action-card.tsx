"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheckIcon, CircleXIcon, ClockIcon, UndoIcon } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useChat } from "./chat-provider";
import type { ProposalEvent } from "./chat-provider";
import { BatchProposalTable } from "./batch-proposal-table";
import { DEFAULT_APPROVE_MESSAGE } from "@/lib/agent/types";
import type { EditableField, ProposalDescriptor, ProposalStatus } from "@/lib/agent/types";
import { TONE_CLASSES } from "@/lib/status";

// ─── Param display helpers ────────────────────────────────────────────────────

function formatParamKey(key: string): string {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}

function formatParamValue(key: string, value: unknown): string {
  if (value == null) return "—";
  if (
    (key === "amount" || key === "targetAmount") &&
    typeof value === "number"
  ) {
    return `$${new Intl.NumberFormat("es-CO").format(Math.round(value))} COP`;
  }
  if (key === "targetDate" || key === "date") {
    try {
      return new Date(value as string).toLocaleDateString("es-CO", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    } catch {
      return String(value);
    }
  }
  return String(value);
}

const OTHER_OPTION_ID = "__other__";

// ─── Editable field select ────────────────────────────────────────────────────

type EditableFieldSelectProps = {
  proposalId: string;
  field: EditableField;
  onUpdated: (descriptor: ProposalDescriptor) => void;
};

function EditableFieldSelect({ proposalId, field, onUpdated }: EditableFieldSelectProps) {
  const [showOtherHint, setShowOtherHint] = useState(false);

  async function handleChange(value: string | null) {
    if (!value || value === field.selectedId) return;

    if (value === OTHER_OPTION_ID) {
      setShowOtherHint(true);
      return;
    }

    setShowOtherHint(false);

    try {
      const res = await fetch("/api/proposals/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId, field: field.field, optionId: value }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        descriptor?: ProposalDescriptor;
        message?: string;
      };
      if (!data.ok || !data.descriptor) {
        throw new Error(data.message ?? "Could not update field");
      }
      onUpdated(data.descriptor);
    } catch (err) {
      console.error("[ActionCard] edit failed:", err);
      alert(`Could not apply: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  return (
    <div className="space-y-1">
      <label className="text-muted-foreground text-xs">{field.label}</label>
      <Select
        items={field.options.map((opt) => ({ value: opt.id, label: opt.label }))}
        value={field.selectedId}
        onValueChange={handleChange}
      >
        <SelectTrigger className="h-7 w-full text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {field.options.map((opt) => (
            <SelectItem key={opt.id} value={opt.id}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {showOtherHint && (
        <p className={cn("text-xs", TONE_CLASSES.caution.text)}>
          Escribe la categoría en el chat.
        </p>
      )}
    </div>
  );
}

// ─── Proposal fields display (enriched fields, or raw params fallback) ────────

function ProposalFieldsDisplay({ proposal }: { proposal: ProposalEvent }) {
  const hasFields = proposal.fields && proposal.fields.length > 0;
  const displayParams = hasFields
    ? null
    : Object.entries(proposal.params).filter(([k]) => k !== "vaultId" && k !== "id");

  if (hasFields) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {proposal.fields.map((f, i) => {
          const isWarning = f.value.startsWith("⚠");
          return (
            <Fragment key={i}>
              <dt className="text-muted-foreground text-xs pt-0.5">
                {f.label}
              </dt>
              <dd
                className={cn(
                  "font-mono text-xs whitespace-pre-line wrap-anywhere",
                  isWarning ? TONE_CLASSES.caution.text : "text-foreground",
                )}
              >
                {f.value}
              </dd>
            </Fragment>
          );
        })}
      </dl>
    );
  }

  if (!displayParams || displayParams.length === 0) return null;

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      {displayParams.map(([k, v]) => (
        <Fragment key={k}>
          <dt className="text-muted-foreground text-xs pt-0.5">
            {formatParamKey(k)}
          </dt>
          <dd className="font-mono text-xs text-foreground wrap-anywhere">
            {formatParamValue(k, v)}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

// ─── Editable fields section ───────────────────────────────────────────────────

function EditableFieldsSection({
  proposal,
  onFieldUpdated,
}: {
  proposal: ProposalEvent;
  onFieldUpdated: (descriptor: ProposalDescriptor) => void;
}) {
  if (!proposal.editable || proposal.editable.length === 0) return null;

  return (
    <div className="space-y-2">
      {proposal.editable.map((field) => (
        <EditableFieldSelect
          key={field.field}
          proposalId={proposal.proposalId ?? ""}
          field={field}
          onUpdated={onFieldUpdated}
        />
      ))}
    </div>
  );
}

/** An answered card has no pickers, so what was picked reads as plain fields. */
function withChosenOptions(proposal: ProposalEvent): ProposalEvent {
  const chosen = (proposal.editable ?? []).map((field) => ({
    label: field.label,
    value: field.options.find((opt) => opt.id === field.selectedId)?.label ?? "—",
  }));
  return { ...proposal, fields: [...proposal.fields, ...chosen] };
}

// ─── Proposal body (batch table, or fields + editable field) ─────────────────
//
// Batch proposals (propose_add_transactions_batch, ADR-034) render an
// interactive table from proposal.batch instead of the generic fields/
// editable display — branched cleanly so every other proposal type's
// rendering is completely unchanged.

function ProposalBody({
  proposal,
  isPending,
  onDescriptorUpdated,
}: {
  proposal: ProposalEvent;
  isPending: boolean;
  onDescriptorUpdated: (descriptor: ProposalDescriptor) => void;
}) {
  if (proposal.batch) {
    return (
      <BatchProposalTable
        proposalId={proposal.proposalId ?? ""}
        batch={proposal.batch}
        disabled={!isPending}
        onUpdated={onDescriptorUpdated}
      />
    );
  }

  return (
    <>
      <ProposalFieldsDisplay proposal={isPending ? proposal : withChosenOptions(proposal)} />
      {isPending && (
        <EditableFieldsSection proposal={proposal} onFieldUpdated={onDescriptorUpdated} />
      )}
    </>
  );
}

// ─── Outcome (what was answered) ──────────────────────────────────────────────

const OUTCOMES: Record<
  Exclude<ProposalStatus, "pending">,
  { label: string; Icon: typeof CircleCheckIcon }
> = {
  approved: { label: "Approved", Icon: CircleCheckIcon },
  dismissed: { label: "Dismissed", Icon: CircleXIcon },
  undone: { label: "Approved, then undone", Icon: UndoIcon },
  expired: { label: "Expired without an answer", Icon: ClockIcon },
};

function ProposalOutcome({ status, message }: { status: ProposalStatus; message?: string }) {
  if (status === "pending") return null;
  const { label, Icon } = OUTCOMES[status];
  return (
    <div className="space-y-1 pt-1">
      <div
        className={cn(
          "flex items-center gap-1.5 text-xs font-medium",
          status === "approved" ? "text-success" : "text-muted-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
        {label}
      </div>
      {message && message !== DEFAULT_APPROVE_MESSAGE && (
        <p className="text-muted-foreground text-xs">{message}</p>
      )}
    </div>
  );
}

// ─── Props ────────────────────────────────────────────────────────────────────

type Props = {
  proposal: ProposalEvent;
};

// ─── Component ────────────────────────────────────────────────────────────────

export function ActionCard({ proposal }: Props) {
  const router = useRouter();
  const { updateProposal, updateProposalDescriptor } = useChat();

  const isPending = proposal.status === "pending";
  const isApproved = proposal.status === "approved";

  // Both answers are stored: a card dismissed only on screen would come back on reload (ADR-086).
  async function handleResolve(choiceId: "approve" | "dismiss") {
    if (!proposal.proposalId) return;
    try {
      const res = await fetch("/api/proposals/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId: proposal.proposalId, choiceId }),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      if (!data.ok) throw new Error(data.message);
      if (choiceId === "dismiss") {
        updateProposal(proposal.id, "dismissed");
        return;
      }
      updateProposal(proposal.id, "approved", data.message);
      router.refresh();
    } catch (err) {
      console.error(`[ActionCard] ${choiceId} failed:`, err);
      alert(`Could not apply: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  }

  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 space-y-3 text-sm transition-colors",
        isPending
          ? "bg-muted/60 border-border"
          : isApproved
          ? "bg-success/5 border-success/30"
          : "bg-muted/30 border-border/50 opacity-60",
      )}
    >
      {/* Label */}
      <p className="font-heading font-semibold text-foreground leading-snug">
        {proposal.label}
      </p>

      <ProposalBody
        proposal={proposal}
        isPending={isPending}
        onDescriptorUpdated={(descriptor) => updateProposalDescriptor(proposal.id, descriptor)}
      />

      {/* Action state */}
      {isPending ? (
        <div className="flex gap-2 pt-1">
          <Button size="sm" className="h-7 text-xs" onClick={() => handleResolve("approve")}>
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => handleResolve("dismiss")}
          >
            Dismiss
          </Button>
        </div>
      ) : (
        <ProposalOutcome status={proposal.status} message={proposal.resolvedMessage} />
      )}
    </div>
  );
}
