"use client";

import { AdminBottomNav } from "@/components/admin/admin-bottom-nav";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { CashierBottomNav } from "@/components/admin/cashier-bottom-nav";
import { CashierSidebar } from "@/components/admin/cashier-sidebar";
import { CashierRouteGuard } from "@/components/admin/cashier-route-guard";
import { CashierTransferRequestBanner } from "@/components/admin/cashier-transfer-request-banner";
import { OwnerRouteGuard } from "@/components/admin/owner-route-guard";
import { AdminHeader } from "@/components/layout/admin-header";
import { useBranchAccess } from "@/hooks/use-branch-access";
import { CASHIER_HOME } from "@/lib/post-login-redirect";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Badge } from "@/components/ui/badge";
import { UserMenu } from "@/components/layout/user-menu";
import { ViewAsBanner } from "@/components/layout/view-as-banner";
import { useAuthStore } from "@/stores/auth-store";

function CashierHeader() {
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-14 w-full items-center justify-between gap-3 px-4 sm:h-16">
        <div className="flex min-w-0 items-center gap-2">
          <BrandLogo href={CASHIER_HOME} size="sm" showImage={false} priority />
          <Badge variant="secondary" className="hidden sm:inline-flex">
            Cashier
          </Badge>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          {!loading && user && <UserMenu showAdminLink={false} />}
        </div>
      </div>
    </header>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { isCashier, isOwner } = useBranchAccess();

  if (isCashier) {
    return (
      <CashierRouteGuard>
        <div className="flex h-dvh min-h-0 w-full flex-col">
          <CashierHeader />
          <CashierTransferRequestBanner />
          <div className="flex min-h-0 w-full flex-1 flex-col lg:flex-row">
            <CashierSidebar />
            <div className="flex min-h-0 w-full flex-1 flex-col">
              <ViewAsBanner />
              <div className="flex min-h-0 w-full flex-1 flex-col overflow-auto p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-6 md:pt-6 lg:p-6 lg:pb-6">
                {children}
              </div>
            </div>
          </div>
          <CashierBottomNav />
        </div>
      </CashierRouteGuard>
    );
  }

  const shell = (
    <div className="flex min-h-screen w-full flex-col">
      <AdminHeader />
      <div className="flex w-full flex-1 flex-col lg:flex-row">
        <AdminSidebar />
        <div className="flex min-h-0 w-full flex-1 flex-col">
          <ViewAsBanner />
          <div className="flex min-h-0 w-full flex-1 flex-col overflow-auto p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-6 md:pt-6 lg:p-6">
            {children}
          </div>
        </div>
      </div>
      <AdminBottomNav />
    </div>
  );

  if (isOwner) {
    return <OwnerRouteGuard>{shell}</OwnerRouteGuard>;
  }

  return shell;
}
