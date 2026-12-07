"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatUserRole } from "@/components/layout/user-avatar";
import { getBranches } from "@/lib/firestore/branches";
import { resolvePostLoginRedirect } from "@/lib/post-login-redirect";
import { roleNeedsBranchAssignment } from "@/lib/roles";
import {
  VIEW_AS_ROLES,
  useAuthStore,
  type ViewAsRole,
} from "@/stores/auth-store";
import type { Branch } from "@/types";

/** Mounted only while open so the form starts from the current view. */
export function ViewAsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!open) return null;
  return <ViewAsDialogContent onOpenChange={onOpenChange} />;
}

function ViewAsDialogContent({
  onOpenChange,
}: {
  onOpenChange: (open: boolean) => void;
}) {
  const open = true;
  const router = useRouter();
  const viewAs = useAuthStore((s) => s.viewAs);
  const [role, setRole] = useState<ViewAsRole>(viewAs?.role ?? "owner");
  const [branchId, setBranchId] = useState(viewAs?.branchId ?? "");
  const [branches, setBranches] = useState<Branch[]>([]);

  const needsBranch = roleNeedsBranchAssignment(role);

  useEffect(() => {
    getBranches(true).then(setBranches).catch(console.error);
  }, []);

  const branchLabel = (value: string | null) => {
    if (!value) return null;
    const row = branches.find((b) => b.id === value);
    return row ? `${row.name} (${row.code})` : null;
  };

  const handleApply = () => {
    const branch = branches.find((b) => b.id === branchId) ?? null;
    if (needsBranch && !branch) {
      toast.error("Select a branch to preview this role");
      return;
    }
    useAuthStore.getState().setViewAs({
      role,
      branchId: needsBranch ? (branch?.id ?? null) : null,
      branchName: needsBranch ? (branch?.name ?? null) : null,
    });
    onOpenChange(false);
    router.push(resolvePostLoginRedirect(true, "", role));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>View as another role</DialogTitle>
          <DialogDescription>
            Preview the links and features another role sees. This only changes
            what you see; your master admin account and permissions stay the
            same.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(v) => setRole((v as ViewAsRole) ?? "owner")}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select role">
                  {(value) =>
                    value ? formatUserRole(value as ViewAsRole) : null
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {VIEW_AS_ROLES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {formatUserRole(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {needsBranch ? (
            <div className="space-y-2">
              <Label>Assigned branch</Label>
              <Select
                value={branchId}
                onValueChange={(v) => setBranchId(v ?? "")}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select branch">
                    {(value) => branchLabel(value as string | null)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {branches.map((row) => (
                    <SelectItem key={row.id} value={row.id}>
                      {row.name} ({row.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {formatUserRole(role)} accounts are tied to one branch.
              </p>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleApply}>
            <Eye className="mr-1.5 h-4 w-4" />
            Switch view
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
