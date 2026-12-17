import "server-only";
import type { AuditEntry } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";
import type { Where } from "@/server/data/store";

export async function audit(
  ctx: ServiceContext,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await ctx.store.auditLog.insert({
    actorId: ctx.actor.id,
    actorEmail: ctx.actor.email,
    action,
    entityType,
    entityId,
    metadata,
    createdAt: nowOf(ctx).toISOString(),
  });
}

export async function listAudit(ctx: ServiceContext, q: { action?: string; entityType?: string; page: number }) {
  const pageSize = 50;
  const where: Where<AuditEntry> = {};
  if (q.action) where.action = q.action;
  if (q.entityType) where.entityType = q.entityType;
  const [items, total] = await Promise.all([
    ctx.store.auditLog.list({ where, orderBy: [{ field: "createdAt", dir: "desc" }], limit: pageSize, offset: (q.page - 1) * pageSize }),
    ctx.store.auditLog.count({ where }),
  ]);
  return { items, total, page: q.page, pageSize };
}
