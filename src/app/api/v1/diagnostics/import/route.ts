import { requirePermission } from "@/server/auth/session";
import { enforceRateLimit, json, parseJson, route } from "@/server/http/handler";
import { importDiagnosticReport } from "@/server/services/diagnostics";
import { z } from "zod";

export const POST = route(async (req) => {
  const { ctx, user } = await requirePermission("diagnostic.import");
  enforceRateLimit("import", user.id);
  const body = await parseJson(req, z.unknown(), 2 * 1024 * 1024);
  const result = await importDiagnosticReport(ctx, body);
  return json(
    {
      report: { id: result.report.id, healthScore: result.report.healthScore, findings: result.report.findings, collectedAt: result.report.collectedAt },
      asset: { id: result.asset.id, name: result.asset.name, health: result.asset.health, created: result.created },
      alertsRaised: result.alertsRaised,
    },
    { status: 201 },
  );
});
