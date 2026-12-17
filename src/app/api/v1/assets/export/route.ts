import { requirePermission } from "@/server/auth/session";
import { route } from "@/server/http/handler";
import { exportAssetsCsv } from "@/server/services/assets";

export const GET = route(async () => {
  const { ctx } = await requirePermission("asset.read");
  const csv = await exportAssetsCsv(ctx);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="opsdesk-assets-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
