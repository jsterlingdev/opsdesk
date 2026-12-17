import "server-only";
import type { Notification, Role } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";

export type Audience = "admins" | "technicians" | "everyone" | { userId: string };

/**
 * Role-targeted notifications are expanded to one row per matching user so each can be read
 * independently and RLS can scope them by user. `everyone` writes a single broadcast row (userId null).
 */
export async function notify(
  ctx: ServiceContext,
  audience: Audience,
  n: { kind: string; title: string; body: string; link?: string | null },
): Promise<number> {
  const createdAt = nowOf(ctx).toISOString();
  let userIds: (string | null)[];
  if (typeof audience === "object") userIds = [audience.userId];
  else if (audience === "everyone") userIds = [null];
  else {
    const roles: Role[] = audience === "admins" ? ["admin"] : ["admin", "technician"];
    const users = await ctx.store.profiles.list({ where: { role: { in: roles } } });
    userIds = users.map((u) => u.id);
  }
  const rows = userIds.map((userId) => ({ userId, kind: n.kind, title: n.title, body: n.body, link: n.link ?? null, readBy: [], createdAt }));
  await ctx.store.notifications.insertMany(rows);
  return rows.length;
}

export async function listNotifications(ctx: ServiceContext, userId: string): Promise<(Notification & { read: boolean })[]> {
  const [mine, broadcast] = await Promise.all([
    ctx.store.notifications.list({ where: { userId }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 50 }),
    ctx.store.notifications.list({ where: { userId: { isNull: true } }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 50 }),
  ]);
  return [...mine, ...broadcast]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50)
    .map((n) => ({ ...n, read: n.readBy.includes(userId) }));
}

export async function markRead(ctx: ServiceContext, userId: string, ids: string[] | "all"): Promise<void> {
  const items = await listNotifications(ctx, userId);
  const targets = items.filter((n) => !n.read && (ids === "all" || ids.includes(n.id)));
  for (const n of targets) await ctx.store.notifications.update(n.id, { readBy: [...n.readBy, userId] });
}
