import "server-only";
import type { Role } from "@/lib/types";

const RANK: Record<Role, number> = { viewer: 0, technician: 1, admin: 2 };

export const PERMISSIONS = {
  "ticket.read": "viewer",
  "ticket.write": "technician",
  "kb.read": "viewer",
  "kb.write": "technician",
  "kb.delete": "admin",
  "asset.read": "viewer",
  "asset.write": "technician",
  "diagnostic.import": "technician",
  "workflow.read": "viewer",
  "workflow.run": "technician",
  "workflow.manage": "admin",
  "run.approve": "admin",
  "ai.use": "technician",
  "audit.read": "admin",
  "scheduler.run": "admin",
  "demo.reset": "admin",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof PERMISSIONS;

export function roleAtLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

export function can(user: { role: Role } | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  return roleAtLeast(user.role, PERMISSIONS[permission]);
}

/** Second-person rule for approval-gated runs. */
export function canApproveRun(approver: { id: string; role: Role }, run: { requestedBy: string | null; status: string }): { ok: true } | { ok: false; reason: string } {
  if (!can(approver, "run.approve")) return { ok: false, reason: "Only admins can approve workflow runs." };
  if (run.status !== "pending_approval") return { ok: false, reason: "Run is not awaiting approval." };
  if (run.requestedBy && run.requestedBy === approver.id) return { ok: false, reason: "You cannot approve a run you requested." };
  return { ok: true };
}
