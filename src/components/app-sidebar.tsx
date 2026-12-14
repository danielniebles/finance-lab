"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ExpensesIcon, InstallmentsIcon, LoansIcon, VaultIcon, SettingsIcon, ChevronDownIcon, AdvisorIcon, TrendsIcon, LightThemeIcon, DarkThemeIcon, OverviewIcon, IncomeIcon } from "@/lib/icons";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

const navItems = [
  { title: "Overview", href: "/overview", icon: OverviewIcon },
  { title: "Expenses", href: "/expenses", icon: ExpensesIcon },
  { title: "Trends", href: "/trends", icon: TrendsIcon },
  { title: "Installments", href: "/installments", icon: InstallmentsIcon },
  { title: "Loans", href: "/loans", icon: LoansIcon },
  { title: "Vaults", href: "/vaults", icon: VaultIcon },
  { title: "Income", href: "/income", icon: IncomeIcon },
  { title: "Advisor", href: "/chat", icon: AdvisorIcon },
];

const settingsItems = [
  { title: "Categories", href: "/settings/categories" },
  { title: "Tags", href: "/settings/tags" },
  { title: "Wallets", href: "/settings/wallets" },
  // Legacy: only maps categories of historical MoneyLover imports (import is deprecated).
  { title: "Legacy mappings", href: "/settings/mappings" },
  { title: "Rules", href: "/settings/rules" },
];

export function AppSidebar() {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  const [theme, setThemeState] = useState<"dark" | "light">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("light") ? "light" : "dark"
  );

  // Close the mobile sheet whenever the route changes — nothing else does
  // this today, so a nav click on mobile navigates but leaves the sheet open.
  useEffect(() => {
    if (isMobile) setOpenMobile(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setThemeState(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    document.documentElement.classList.toggle("light", next === "light");
    document.cookie = `theme=${next};path=/;max-age=31536000;SameSite=Lax`;
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-5">
        <span className="font-heading text-base font-semibold tracking-tight text-foreground group-data-[collapsible=icon]:hidden">
          Finance Lab
        </span>
        <span className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground group-data-[collapsible=icon]:hidden">
          Personal Tracker
        </span>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Modules</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = pathname.startsWith(item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      render={<Link href={item.href} />}
                      isActive={isActive}
                      tooltip={item.title}
                    >
                      <item.icon className="size-5" weight={isActive ? "fill" : "regular"} />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <Collapsible defaultOpen={pathname.startsWith("/settings")}>
            <CollapsibleTrigger className="flex w-full items-center justify-between px-2 py-1 text-xs font-medium text-sidebar-foreground/70 group-data-[collapsible=icon]:justify-center">
              <span className="flex items-center gap-2">
                <SettingsIcon className="size-5" weight={pathname.startsWith("/settings") ? "fill" : "regular"} />
                <span className="group-data-[collapsible=icon]:hidden">Settings</span>
              </span>
              <ChevronDownIcon className="size-3.5 transition-transform data-[state=open]:rotate-180 group-data-[collapsible=icon]:hidden" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuSub>
                      {settingsItems.map((item) => (
                        <SidebarMenuSubItem key={item.href}>
                          <SidebarMenuSubButton
                            render={<Link href={item.href} />}
                            isActive={pathname === item.href}
                          >
                            {item.title}
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="px-3 py-3">
        <button
          onClick={toggleTheme}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors group-data-[collapsible=icon]:justify-center"
        >
          {theme === "dark" ? <LightThemeIcon className="size-4" /> : <DarkThemeIcon className="size-4" />}
          <span className="group-data-[collapsible=icon]:hidden">
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </span>
        </button>
      </SidebarFooter>
    </Sidebar>
  );
}
