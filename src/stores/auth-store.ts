import { create } from "zustand";
import type { AppUser } from "@/types";
import {
  isElevatedAdminRole,
  isMasterAdminRole,
  isStaffRole,
  roleNeedsBranchAssignment,
} from "@/lib/roles";

/** Roles a master admin can preview the app as. */
export const VIEW_AS_ROLES = ["admin", "owner", "staff", "cashier"] as const;
export type ViewAsRole = (typeof VIEW_AS_ROLES)[number];

export interface ViewAs {
  role: ViewAsRole;
  /** Branch to simulate for branch-assigned roles (staff, cashier). */
  branchId: string | null;
  branchName: string | null;
}

const VIEW_AS_STORAGE_KEY = "emv-view-as";

function isViewAsRole(role: unknown): role is ViewAsRole {
  return (VIEW_AS_ROLES as readonly unknown[]).includes(role);
}

function readStoredViewAs(): ViewAs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(VIEW_AS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ViewAs>;
    if (!isViewAsRole(parsed.role)) return null;
    return {
      role: parsed.role,
      branchId: parsed.branchId ?? null,
      branchName: parsed.branchName ?? null,
    };
  } catch {
    return null;
  }
}

function writeStoredViewAs(viewAs: ViewAs | null) {
  if (typeof window === "undefined") return;
  try {
    if (viewAs) {
      window.sessionStorage.setItem(VIEW_AS_STORAGE_KEY, JSON.stringify(viewAs));
    } else {
      window.sessionStorage.removeItem(VIEW_AS_STORAGE_KEY);
    }
  } catch {
    // sessionStorage unavailable; the preview just won't survive a reload.
  }
}

/**
 * The user as the UI should see them. Only a real master admin can preview
 * another role; Firestore rules and server routes still use the real role.
 */
function applyViewAs(
  actual: AppUser | null,
  viewAs: ViewAs | null
): AppUser | null {
  if (!actual || !viewAs || !isMasterAdminRole(actual.role)) return actual;
  return {
    ...actual,
    role: viewAs.role,
    branchId: roleNeedsBranchAssignment(viewAs.role)
      ? viewAs.branchId
      : actual.branchId,
  };
}

interface AuthState {
  /** Effective user (reflects "view as" for master admins). */
  user: AppUser | null;
  /** The signed-in user's real profile. */
  actualUser: AppUser | null;
  viewAs: ViewAs | null;
  loading: boolean;
  /** Sets the real signed-in user; "view as" is re-applied on top. */
  setUser: (user: AppUser | null) => void;
  setViewAs: (viewAs: ViewAs | null) => void;
  setLoading: (loading: boolean) => void;
  clear: () => void;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  actualUser: null,
  viewAs: null,
  loading: true,
  setUser: (actual) => {
    if (!actual || !isMasterAdminRole(actual.role)) {
      writeStoredViewAs(null);
      set({ user: actual, actualUser: actual, viewAs: null });
      return;
    }
    const viewAs = get().viewAs ?? readStoredViewAs();
    set({
      actualUser: actual,
      viewAs,
      user: applyViewAs(actual, viewAs),
    });
  },
  setViewAs: (viewAs) => {
    const actual = get().actualUser;
    if (!actual || !isMasterAdminRole(actual.role)) return;
    writeStoredViewAs(viewAs);
    set({ viewAs, user: applyViewAs(actual, viewAs) });
  },
  setLoading: (loading) => set({ loading }),
  clear: () => {
    writeStoredViewAs(null);
    set({ user: null, actualUser: null, viewAs: null, loading: false });
  },
}));

export function useIsStaff(): boolean {
  const user = useAuthStore((s) => s.user);
  return isStaffRole(user?.role);
}

export function useIsMasterAdmin(): boolean {
  const user = useAuthStore((s) => s.user);
  return isMasterAdminRole(user?.role);
}

export function useIsElevatedAdmin(): boolean {
  const user = useAuthStore((s) => s.user);
  return isElevatedAdminRole(user?.role);
}

/** True when the real account is a master admin (even while previewing a role). */
export function useIsActualMasterAdmin(): boolean {
  const actualUser = useAuthStore((s) => s.actualUser);
  return isMasterAdminRole(actualUser?.role);
}

export function useAssignedBranchId(): string | null {
  const user = useAuthStore((s) => s.user);
  return user?.branchId ?? null;
}