import { z } from "zod";
import { assetUpdateSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { getAssetDetail, updateAsset } from "@/server/services/assets";

export const GET = route<{ id: string }>(async (_req, p) => {
  const { ctx } = await requirePermission("asset.read");
  return json(await getAssetDetail(ctx, z.uuid().parse(p.id)));
});

export const PATCH = route<{ id: string }>(async (req, p) => {
  const { ctx, user } = await requirePermission("asset.write");
  enforceRateLimit("write", user.id);
  return json(await updateAsset(ctx, z.uuid().parse(p.id), await parseJson(req, assetUpdateSchema)));
});
