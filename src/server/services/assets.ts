import "server-only";
import type { z } from "zod";
import { assetSchema, type AssetInput, type assetUpdateSchema } from "@/lib/schemas";
import type { Asset } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";
import { conflict, notFound } from "@/server/http/errors";
import { audit } from "./audit";
import { parseCsv, toCsv } from "./csv";

export async function listAssets(ctx: ServiceContext, q: { q?: string; type?: Asset["type"]; health?: Asset["health"]; status?: Asset["status"] }) {
  return ctx.store.assets.list({
    where: {
      ...(q.type ? { type: q.type } : {}),
      ...(q.health ? { health: q.health } : {}),
      ...(q.status ? { status: q.status } : {}),
    },
    search: q.q ? { term: q.q, fields: ["name", "ownerName", "ownerEmail", "model", "serialNumber", "location"] } : undefined,
    orderBy: [{ field: "name", dir: "asc" }],
    limit: 2000,
  });
}

export async function getAssetDetail(ctx: ServiceContext, id: string) {
  const asset = await ctx.store.assets.get(id);
  if (!asset) throw notFound("Asset");
  const [software, maintenance, diagnostics, alerts, tickets] = await Promise.all([
    ctx.store.assetSoftware.list({ where: { assetId: id }, orderBy: [{ field: "name", dir: "asc" }] }),
    ctx.store.maintenance.list({ where: { assetId: id }, orderBy: [{ field: "performedAt", dir: "desc" }] }),
    ctx.store.diagnostics.list({ where: { assetId: id }, orderBy: [{ field: "collectedAt", dir: "desc" }], limit: 10 }),
    ctx.store.alerts.list({ where: { assetId: id }, orderBy: [{ field: "createdAt", dir: "desc" }] }),
    ctx.store.tickets.list({ where: { assetId: id }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 25 }),
  ]);
  return { asset, software, maintenance, diagnostics, alerts, tickets };
}

export async function createAsset(ctx: ServiceContext, input: AssetInput) {
  if (await ctx.store.assets.findOne({ name: input.name })) throw conflict(`An asset named ${input.name} already exists.`);
  const now = nowOf(ctx).toISOString();
  const asset = await ctx.store.assets.insert({ ...input, lastSeenAt: null, createdAt: now, updatedAt: now });
  await audit(ctx, "asset.create", "asset", asset.id, { name: asset.name });
  return asset;
}

export async function updateAsset(ctx: ServiceContext, id: string, patch: z.infer<typeof assetUpdateSchema>) {
  const current = await ctx.store.assets.get(id);
  if (!current) throw notFound("Asset");
  if (patch.name && patch.name !== current.name && (await ctx.store.assets.findOne({ name: patch.name }))) {
    throw conflict(`An asset named ${patch.name} already exists.`);
  }
  const updated = await ctx.store.assets.update(id, { ...patch, updatedAt: nowOf(ctx).toISOString() });
  await audit(ctx, "asset.update", "asset", id, { fields: Object.keys(patch) });
  return updated;
}

export async function addMaintenance(ctx: ServiceContext, assetId: string, input: { kind: string; notes: string; performedAt: string }) {
  if (!(await ctx.store.assets.get(assetId))) throw notFound("Asset");
  const rec = await ctx.store.maintenance.insert({
    assetId,
    kind: input.kind,
    notes: input.notes,
    performedBy: ctx.actor.name,
    performedAt: new Date(input.performedAt).toISOString(),
    createdAt: nowOf(ctx).toISOString(),
  });
  await audit(ctx, "asset.maintenance", "asset", assetId, { kind: input.kind });
  return rec;
}

export const CSV_COLUMNS = [
  "name",
  "type",
  "manufacturer",
  "model",
  "serialNumber",
  "os",
  "cpu",
  "ramGb",
  "storageGb",
  "storageFreeGb",
  "ownerName",
  "ownerEmail",
  "location",
  "status",
  "health",
  "warrantyExpires",
  "purchasedAt",
] as const;

export async function exportAssetsCsv(ctx: ServiceContext): Promise<string> {
  const assets = await ctx.store.assets.list({ orderBy: [{ field: "name", dir: "asc" }], limit: 10_000 });
  return toCsv([...CSV_COLUMNS], assets.map((a) => CSV_COLUMNS.map((c) => a[c])));
}

const NUMERIC = new Set(["ramGb", "storageGb", "storageFreeGb"]);

export interface ImportResult {
  created: number;
  updated: number;
  errors: { row: number; message: string }[];
}

/** Upserts by asset name. Each row is validated independently; invalid rows are reported and skipped. */
export async function importAssetsCsv(ctx: ServiceContext, text: string): Promise<ImportResult> {
  const rows = parseCsv(text);
  const result: ImportResult = { created: 0, updated: 0, errors: [] };
  if (!rows.length) {
    result.errors.push({ row: 0, message: "File is empty." });
    return result;
  }
  const header = rows[0]!.map((h) => h.trim());
  const unknown = header.filter((h) => !(CSV_COLUMNS as readonly string[]).includes(h));
  if (!header.includes("name") || !header.includes("type")) {
    result.errors.push({ row: 1, message: "Header must include at least 'name' and 'type' columns." });
    return result;
  }
  if (unknown.length) result.errors.push({ row: 1, message: `Ignored unknown columns: ${unknown.join(", ")}` });
  if (rows.length > 5001) {
    result.errors.push({ row: 0, message: "Import is limited to 5,000 rows." });
    return result;
  }

  for (let i = 1; i < rows.length; i++) {
    const raw: Record<string, unknown> = {};
    header.forEach((h, idx) => {
      if (!(CSV_COLUMNS as readonly string[]).includes(h)) return;
      const v = (rows[i]![idx] ?? "").trim();
      if (v === "") return;
      raw[h] = NUMERIC.has(h) ? Number(v) : v;
    });
    const parsed = assetSchema.safeParse(raw);
    if (!parsed.success) {
      result.errors.push({ row: i + 1, message: parsed.error.issues.map((x) => `${x.path.join(".") || "row"}: ${x.message}`).join("; ") });
      continue;
    }
    const existing = await ctx.store.assets.findOne({ name: parsed.data.name });
    if (existing) {
      // Only overwrite fields that were present in the file.
      const patch = Object.fromEntries(Object.keys(raw).map((k) => [k, parsed.data[k as keyof AssetInput]]));
      await ctx.store.assets.update(existing.id, { ...patch, updatedAt: nowOf(ctx).toISOString() });
      result.updated++;
    } else {
      const now = nowOf(ctx).toISOString();
      await ctx.store.assets.insert({ ...parsed.data, lastSeenAt: null, createdAt: now, updatedAt: now });
      result.created++;
    }
  }
  await audit(ctx, "asset.import", "asset", null, { created: result.created, updated: result.updated, errors: result.errors.length });
  return result;
}
