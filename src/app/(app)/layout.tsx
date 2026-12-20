import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { ChatProvider } from "@/components/chat/chat-provider";
import { AddTransactionProvider } from "@/components/expenses/add-transaction-provider";
import type { AddTransactionData } from "@/components/expenses/add-transaction-dialog";
import { getCategories } from "@/lib/queries/expenses";
import { getTags } from "@/lib/queries/tags";
import { getWalletBalances } from "@/lib/queries/wallets";

export const dynamic = "force-dynamic";

/** What the shell's one Add transaction dialog needs (header actions + the phones' "+"). */
async function loadAddTransactionData(): Promise<AddTransactionData> {
  const [categories, tags, walletBalances] = await Promise.all([getCategories(), getTags(), getWalletBalances()]);
  const walletOptions = walletBalances.accounts.flatMap((account) =>
    account.wallets.map((wallet) => ({ id: wallet.id, name: wallet.name })),
  );
  return { categories, tags, walletOptions };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const addTransactionData = await loadAddTransactionData();
  return (
    <ChatProvider>
      <AddTransactionProvider data={addTransactionData}>
        <SidebarProvider>
          <AppSidebar />
          {/* A page with `data-fill-page` (the Advisor) gets exactly the screen height and scrolls inside itself.
              With the keyboard up it takes the visible area instead (useKeyboardLayout). */}
          <SidebarInset className="group/inset min-w-0 has-data-[fill-page]:h-dvh in-data-keyboard:has-data-[fill-page]:fixed in-data-keyboard:has-data-[fill-page]:inset-x-0 in-data-keyboard:has-data-[fill-page]:top-(--vv-top) in-data-keyboard:has-data-[fill-page]:h-(--vv-height)">
            <header className="flex h-13 shrink-0 items-center gap-3 border-b border-border/60 px-5 backdrop-blur-sm">
              <SidebarTrigger className="-ml-1 hidden text-muted-foreground hover:text-foreground lg:inline-flex" />
              <div className="hidden h-4 w-px bg-border lg:block" />
              <span className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
                Finance Lab
              </span>
            </header>
            <main className="min-h-0 flex-1 overflow-auto p-6 pb-28 lg:pb-6 in-data-keyboard:py-3">
              <div className="mx-auto w-full max-w-7xl group-has-data-[fill-page]/inset:h-full">{children}</div>
            </main>
          </SidebarInset>
          <MobileBottomNav />
        </SidebarProvider>
      </AddTransactionProvider>
    </ChatProvider>
  );
}
