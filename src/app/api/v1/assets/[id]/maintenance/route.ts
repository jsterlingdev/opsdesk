import { z } from "zod";
import { maintenanceSchema } from "@/lib/schemas";
import { requirePermission } from "@/server/auth/session";
import { json, parseJson, route } from "@/server/http/handler";
import { addMaintenance } from "@/server/services/assets";

export const POST = route<{ id: string }>(async (req, p) => {
  const { ctx } = await requirePermission("asset.write");
  return json(await addMaintenance(ctx, z.uuid().parse(p.id), await parseJson(req, maintenanceSchema)), { status: 201 });
});
