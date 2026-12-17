import "server-only";
import { diagnosticReportSchema, type DiagnosticReportPayload } from "@/lib/diagnostic-schema";
import type { AlertSeverity, Asset, AssetHealth, DiagnosticFinding } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";
import { emit } from "@/server/events";
import { HttpError } from "@/server/http/errors";
import { audit } from "./audit";

export interface HealthAssessment {
  score: number;
  health: AssetHealth;
  findings: DiagnosticFinding[];
  systemDrive: { freeGb: number; totalGb: number; freePercent: number } | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Deterministic health score: start at 100 and subtract per finding. Thresholds match KB guidance. */
export function assessHealth(r: DiagnosticReportPayload): HealthAssessment {
  const findings: DiagnosticFinding[] = [];
  let score = 100;
  const add = (code: string, severity: AlertSeverity, message: string, penalty: number) => {
    findings.push({ code, severity, message });
    score -= penalty;
  };

  const sys = r.storage.find((s) => s.isSystem) ?? r.storage[0] ?? null;
  let systemDrive: HealthAssessment["systemDrive"] = null;
  if (sys && sys.totalGb > 0) {
    const freePercent = round1((sys.freeGb / sys.totalGb) * 100);
    systemDrive = { freeGb: round1(sys.freeGb), totalGb: round1(sys.totalGb), freePercent };
    if (freePercent < 10 || sys.freeGb < 10)
      add("disk.low_space", "critical", `System drive ${sys.mountpoint} has ${freePercent}% free (${round1(sys.freeGb)} GB of ${round1(sys.totalGb)} GB).`, 35);
    else if (freePercent < 15) add("disk.low_space", "warning", `System drive ${sys.mountpoint} has ${freePercent}% free.`, 15);
  }
  for (const d of r.storage.filter((s) => !s.isSystem && s.totalGb > 0)) {
    if (d.freeGb / d.totalGb < 0.05) add("disk.data_full", "warning", `${d.mountpoint} is ${round1(d.usedPercent)}% full.`, 5);
  }

  if (r.memory.usedPercent >= 90) add("memory.pressure", "warning", `Memory usage at ${round1(r.memory.usedPercent)}% of ${round1(r.memory.totalGb)} GB.`, 15);
  else if (r.memory.usedPercent >= 80) add("memory.elevated", "info", `Memory usage at ${round1(r.memory.usedPercent)}%.`, 5);
  if (r.memory.totalGb > 0 && r.memory.totalGb < 7.5) add("memory.undersized", "info", `Only ${round1(r.memory.totalGb)} GB RAM installed.`, 5);

  const cpu = r.cpu.utilizationPercent;
  if (cpu !== null && cpu !== undefined && cpu >= 90) add("cpu.saturated", "warning", `CPU utilization at ${round1(cpu)}% during collection.`, 10);

  const uptimeDays = r.system.uptimeSeconds ? r.system.uptimeSeconds / 86400 : 0;
  if (uptimeDays > 30) add("uptime.long", "warning", `Device has not restarted in ${Math.floor(uptimeDays)} days.`, 10);
  else if (uptimeDays > 14) add("uptime.long", "info", `Device has not restarted in ${Math.floor(uptimeDays)} days.`, 5);

  const dnsFail = r.network.dns.filter((d) => !d.resolved);
  if (dnsFail.length) add("network.dns_failure", "warning", `DNS failed for: ${dnsFail.map((d) => d.host).join(", ")}.`, Math.min(20, dnsFail.length * 10));
  const connFail = r.network.connectivity.filter((c) => !c.reachable);
  if (connFail.length) add("network.unreachable", "warning", `Unreachable: ${connFail.map((c) => `${c.host}:${c.port}`).join(", ")}.`, Math.min(20, connFail.length * 10));
  if (!r.network.interfaces.some((i) => i.isUp && i.ipv4.some((ip) => !ip.startsWith("127.")))) add("network.no_link", "critical", "No active network interface with an IPv4 address.", 25);
  if (r.network.interfaces.some((i) => i.ipv4.some((ip) => ip.startsWith("169.254.")))) add("network.apipa", "warning", "An interface has a 169.254.x.x (APIPA) address — DHCP failed.", 10);

  // Windows 11 and Server report "10.0.x" too; the build number is what distinguishes Windows 10 (< 22000).
  const build = Number(r.system.os.build ?? NaN);
  const isServer = /server/i.test(`${r.system.os.version} ${r.system.os.release ?? ""}`);
  if (/windows/i.test(r.system.os.name) && !isServer && Number.isFinite(build) && build > 0 && build < 22000) {
    add("os.end_of_support", "warning", "Windows 10 is past end of support (October 2025).", 10);
  }
  if (r.battery?.percent !== null && r.battery?.percent !== undefined && r.battery.percent < 15 && r.battery.pluggedIn === false) {
    add("battery.low", "info", `Battery at ${r.battery.percent}% and unplugged.`, 0);
  }

  score = Math.max(0, Math.min(100, score));
  const health: AssetHealth = score >= 80 ? "healthy" : score >= 60 ? "warning" : "critical";
  return { score, health, findings, systemDrive };
}

const MAX_REPORT_AGE_MS = 30 * 86_400_000;
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

export async function importDiagnosticReport(ctx: ServiceContext, raw: unknown) {
  const report = diagnosticReportSchema.parse(raw);
  const nowDate = nowOf(ctx);
  // Stale or future-dated reports would drive alerts and workflows from data that no longer describes the device.
  const ageMs = nowDate.getTime() - Date.parse(report.collectedAt);
  if (ageMs > MAX_REPORT_AGE_MS || ageMs < -MAX_CLOCK_SKEW_MS || Date.parse(report.consent.grantedAt) > Date.parse(report.collectedAt) + MAX_CLOCK_SKEW_MS) {
    throw new HttpError(400, "validation_error", "The request is invalid.", {
      issues: [{ path: "collectedAt", message: "Report must be collected within the last 30 days, after consent, and not in the future." }],
    });
  }
  const assessment = assessHealth(report);
  const now = nowDate.toISOString();
  const hostname = report.system.hostname.toUpperCase();

  let asset = (await ctx.store.assets.findOne({ name: hostname })) ?? (await ctx.store.assets.findOne({ name: report.system.hostname }));
  const totalStorage = report.storage.reduce((s, d) => s + d.totalGb, 0);
  const specs: Partial<Asset> = {
    os: [report.system.os.name, report.system.os.release, report.system.os.version].filter(Boolean).join(" ").slice(0, 120),
    cpu: report.cpu.model,
    ramGb: round1(report.memory.totalGb),
    storageGb: round1(totalStorage),
    storageFreeGb: assessment.systemDrive?.freeGb ?? null,
    health: assessment.health,
    lastSeenAt: report.collectedAt,
    updatedAt: now,
    ...(report.system.manufacturer ? { manufacturer: report.system.manufacturer } : {}),
    ...(report.system.model ? { model: report.system.model } : {}),
    ...(report.system.serialNumber ? { serialNumber: report.system.serialNumber } : {}),
  };
  let created = false;
  if (asset) {
    asset = await ctx.store.assets.update(asset.id, specs);
  } else {
    created = true;
    asset = await ctx.store.assets.insert({
      name: hostname,
      type: report.battery ? "laptop" : "desktop",
      manufacturer: report.system.manufacturer ?? null,
      model: report.system.model ?? null,
      serialNumber: report.system.serialNumber ?? null,
      os: specs.os ?? null,
      cpu: specs.cpu ?? null,
      ramGb: specs.ramGb ?? null,
      storageGb: specs.storageGb ?? null,
      storageFreeGb: specs.storageFreeGb ?? null,
      ownerName: null,
      ownerEmail: null,
      location: null,
      status: "active",
      health: assessment.health,
      warrantyExpires: null,
      purchasedAt: null,
      lastSeenAt: report.collectedAt,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (report.software) {
    await ctx.store.assetSoftware.deleteWhere({ assetId: asset.id });
    const seen = new Set<string>();
    const rows = report.software
      .filter((s) => {
        const k = `${s.name}|${s.version ?? ""}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((s) => ({ assetId: asset!.id, name: s.name, version: s.version ?? null, publisher: s.publisher ?? null, createdAt: now }));
    await ctx.store.assetSoftware.insertMany(rows);
  }

  const saved = await ctx.store.diagnostics.insert({
    assetId: asset.id,
    hostname: report.system.hostname,
    collectedAt: report.collectedAt,
    healthScore: assessment.score,
    findings: assessment.findings,
    report: report as unknown as Record<string, unknown>,
    importedBy: ctx.actor.id,
    createdAt: now,
  });

  // Raise alerts for warning/critical findings, skipping kinds that already have an open alert on this asset.
  const open = await ctx.store.alerts.list({ where: { assetId: asset.id, resolvedAt: { isNull: true } } });
  const openKinds = new Set(open.map((a) => a.kind));
  let alertsRaised = 0;
  for (const f of assessment.findings.filter((x) => x.severity !== "info")) {
    if (openKinds.has(f.code)) continue;
    await ctx.store.alerts.insert({ assetId: asset.id, severity: f.severity, kind: f.code, message: `${asset.name}: ${f.message}`, resolvedAt: null, createdAt: now });
    alertsRaised++;
  }
  // Findings that cleared since the last report resolve their alerts.
  const currentCodes = new Set(assessment.findings.map((f) => f.code));
  for (const a of open) {
    if (!currentCodes.has(a.kind) && /^(disk|memory|cpu|uptime|network)\./.test(a.kind)) await ctx.store.alerts.update(a.id, { resolvedAt: now });
  }

  await audit(ctx, "diagnostic.import", "asset", asset.id, { healthScore: assessment.score, created, reportId: saved.id });
  await emit(ctx, "diagnostic.imported", {
    asset,
    report: {
      id: saved.id,
      healthScore: assessment.score,
      collectedAt: report.collectedAt,
      systemDriveFreePercent: assessment.systemDrive?.freePercent ?? 100,
      systemDriveFreeGb: assessment.systemDrive?.freeGb ?? null,
      findings: assessment.findings,
      findingSummary: assessment.findings.map((f) => f.message).join(" ") || "No findings.",
    },
  });

  return { report: saved, asset, assessment, alertsRaised, created };
}
