export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { cookies } from "next/headers";
import { TrendsDashboard } from "@/components/trends/trends-dashboard";
import { PeriodToggle } from "@/components/trends/period-toggle";
import { PaceView } from "@/components/trends/pace/pace-view";
import { TrendsViewToggle } from "@/components/trends/view-toggle";
import { WalletMenu } from "@/components/expenses/wallet-menu";
import { PageHeader } from "@/components/ds";
import { LEDGER_WALLET_COOKIE, resolveLedgerWallet, type WalletChipOption } from "@/lib/expenses-ledger-display";
import { getWalletBalances } from "@/lib/queries/wallets";

const PERIOD_WORDS: Record<number, string> = { 3: "three", 6: "six", 12: "twelve" };

type Params = { period?: string; view?: string; walletId?: string };

/**
 * Pace's wallet scope, read before the header renders (the WalletMenu sits
 * there). Same default as the ledger: the URL, else the wallet remembered
 * there. Picking one here doesn't change the ledger's remembered wallet.
 */
async function paceWallets(param: string | undefined): Promise<{ wallets: WalletChipOption[]; walletId: string | undefined }> {
  const [balances, cookieStore] = await Promise.all([getWalletBalances(), cookies()]);
  const wallets = balances.accounts.flatMap((account) =>
    account.wallets.map((wallet) => ({ id: wallet.id, name: wallet.name, color: account.color ?? wallet.color })),
  );
  const walletId = resolveLedgerWallet(param, cookieStore.get(LEDGER_WALLET_COOKIE)?.value, wallets.map((w) => w.id));
  return { wallets, walletId };
}

export default async function TrendsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const view = params.view === "months" ? "months" : "pace";
  const period = params.period === "3" ? 3 : params.period === "12" ? 12 : 6;
  const pace = view === "pace" ? await paceWallets(params.walletId) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Trends"
        description={
          view === "pace"
            ? "This period so far, against the same days last period"
            : `How the last ${PERIOD_WORDS[period]} months compare`
        }
        controls={
          <>
            <TrendsViewToggle current={view} walletId={params.walletId} period={period} />
            {pace && (
              <WalletMenu
                wallets={pace.wallets}
                selectedId={pace.walletId}
                currentParams={{ view: "pace" }}
                basePath="/trends"
              />
            )}
            {view === "months" && <PeriodToggle current={period} />}
          </>
        }
      />
      {pace ? (
        <Suspense fallback={<div className="text-sm text-muted-foreground">Loading pace…</div>}>
          <PaceView walletId={pace.walletId} walletName={pace.wallets.find((w) => w.id === pace.walletId)?.name} />
        </Suspense>
      ) : (
        <Suspense fallback={<div className="text-sm text-muted-foreground">Loading trends…</div>}>
          <TrendsDashboard period={period} />
        </Suspense>
      )}
    </div>
  );
}
