"use client";

import { startTransition, useEffect, useOptimistic } from "react";
import { useRouter } from "next/navigation";
import { ChevronDownIcon } from "@/lib/icons";
import { ColorDot } from "@/components/ds";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { buildExpensesUrl, type ExpensesSearchParams } from "@/lib/build-expenses-url";
import { ALL_WALLETS, LEDGER_WALLET_COOKIE, type WalletChipOption } from "@/lib/expenses-ledger-display";

type Props = {
  wallets: WalletChipOption[];
  selectedId: string | undefined;
  /** Kept in the URL on /expenses; other pages (Trends) leave them out. */
  month?: number;
  year?: number;
  currentParams: ExpensesSearchParams;
  /** Page the menu navigates on (default /expenses). */
  basePath?: string;
  /** Small print under the list, e.g. that the pick is remembered. */
  footnote?: string;
  /** 36px trigger for the phone's collapsed sticky bar; default 40px. */
  compact?: boolean;
  className?: string;
};

/**
 * Remembers the ledger's wallet (last one picked, or the wallet an Overview
 * card linked to) so /expenses opens on it next time. Render once per page.
 */
export function RememberLedgerWallet({ walletId }: { walletId: string | undefined }) {
  useEffect(() => {
    document.cookie = `${LEDGER_WALLET_COOKIE}=${walletId ?? ALL_WALLETS};path=/;max-age=31536000;SameSite=Lax`;
  }, [walletId]);
  return null;
}

/**
 * The page's wallet scope, a header control (DESIGN.md §7 "Page actions"):
 * an outline button naming the wallet, opening every wallet with a check on
 * the current one. "All wallets" is sent as an explicit `walletId=all` so the
 * remembered wallet doesn't override it. The label changes on pick; the page
 * catches up after navigation.
 */
export function WalletMenu({
  wallets,
  selectedId,
  month,
  year,
  currentParams,
  basePath,
  footnote,
  compact = false,
  className,
}: Props) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(selectedId ?? ALL_WALLETS);
  const current = wallets.find((w) => w.id === shown);
  const label = current?.name ?? "All wallets";

  function select(value: string) {
    if (value === shown) return;
    const url = buildExpensesUrl(
      currentParams,
      {
        month: month === undefined ? undefined : String(month),
        year: year === undefined ? undefined : String(year),
        walletId: value,
        groupBy: undefined,
      },
      basePath,
    );
    startTransition(() => {
      setShown(value);
      router.push(url);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size={compact ? "default" : "lg"}
            aria-label={`Wallet: ${label}`}
            className={cn("min-w-0 max-w-56 justify-start", className)}
          />
        }
      >
        {current && <ColorDot color={current.color} />}
        <span className="truncate">{label}</span>
        <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuRadioGroup value={shown} onValueChange={(value: string) => select(value)}>
          <DropdownMenuRadioItem value={ALL_WALLETS} closeOnClick>All wallets</DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {wallets.map((wallet) => (
            <DropdownMenuRadioItem key={wallet.id} value={wallet.id} closeOnClick>
              <ColorDot color={wallet.color} />
              {wallet.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {footnote && (
          <>
            <DropdownMenuSeparator />
            <p className="max-w-56 px-1.5 py-1 text-xs text-muted-foreground">{footnote}</p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
