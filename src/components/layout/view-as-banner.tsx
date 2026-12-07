"use client";

import { useRouter } from "next/navigation";
import { Eye, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatUserRole } from "@/components/layout/user-avatar";
import { useAuthStore } from "@/stores/auth-store";

/** Shown to a master admin while previewing another role. */
export function ViewAsBanner() {
  const router = useRouter();
  const viewAs = useAuthStore((s) => s.viewAs);
  const actualUser = useAuthStore((s) => s.actualUser);

  if (!viewAs || actualUser?.role !== "master-admin") return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b bg-amber-100 px-4 py-2 text-center text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
      <p className="flex items-center justify-center gap-2">
        <Eye className="h-4 w-4 shrink-0" />
        <span>
          Viewing as <strong>{formatUserRole(viewAs.role)}</strong>
          {viewAs.branchName ? ` · ${viewAs.branchName}` : ""}. You still have
          master admin permissions.
        </span>
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-7 bg-background"
        onClick={() => {
          useAuthStore.getState().setViewAs(null);
          router.push("/admin");
        }}
      >
        <X className="mr-1 h-3.5 w-3.5" />
        Exit view
      </Button>
    </div>
  );
}
