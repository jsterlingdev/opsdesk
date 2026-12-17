import { assetQuerySchema, assetSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, parseQuery, route } from "@/server/http/handler";
import { createAsset, listAssets } from "@/server/services/assets";

export const GET = route(async (req) => {
  const { ctx } = await requirePermission("asset.read");
  return json({ items: await listAssets(ctx, parseQuery(req, assetQuerySchema)) });
});

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("asset.write");
  enforceRateLimit("write", user.id);
  return json(await createAsset(ctx, await parseJson(req, assetSchema)), { status: 201 });
});
