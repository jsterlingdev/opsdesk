import { requirePermission } from "@/server/auth/session";
import { HttpError } from "@/server/http/errors";
import { enforceRateLimit, json, route } from "@/server/http/handler";
import { importAssetsCsv } from "@/server/services/assets";

const MAX_BYTES = 1024 * 1024;

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("asset.write");
  enforceRateLimit("import", user.id);
  const text = await req.text();
  if (text.length > MAX_BYTES) throw new HttpError(413, "payload_too_large", "CSV files are limited to 1 MB.");
  return json(await importAssetsCsv(ctx, text));
});
