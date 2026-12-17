import { z } from "zod";

/** Schema for reports produced by diagnostics/opsdesk_diag.py. Bounded everywhere: the file is untrusted input. */
const str = (max = 200) => z.string().max(max);
const optStr = (max = 200) => z.string().max(max).nullable().optional();
const num = (min: number, max: number) => z.number().min(min).max(max);
const optNum = (min: number, max: number) => z.number().min(min).max(max).nullable().optional();

export const DIAGNOSTIC_SCHEMA_ID = "opsdesk.diagnostic/v1";

export const diagnosticReportSchema = z.object({
  schema: z.literal(DIAGNOSTIC_SCHEMA_ID),
  tool: z.object({ name: str(60), version: str(30) }),
  collectedAt: z.iso.datetime({ offset: true }),
  consent: z.object({
    granted: z.literal(true, { error: "Report was not collected with consent." }),
    grantedAt: z.iso.datetime({ offset: true }),
    categories: z.array(str(30)).max(10),
  }),
  system: z.object({
    hostname: z
      .string()
      .min(1)
      .max(63)
      .regex(/^[A-Za-z0-9][A-Za-z0-9-_.]*$/, "Hostname contains invalid characters."),
    os: z.object({ name: str(60), version: str(120), release: optStr(60), build: optStr(60), architecture: optStr(30) }),
    manufacturer: optStr(80),
    model: optStr(120),
    serialNumber: optStr(80),
    bootTime: z.iso.datetime({ offset: true }).nullable().optional(),
    uptimeSeconds: optNum(0, 10 * 365 * 86400),
  }),
  cpu: z.object({
    model: str(160),
    physicalCores: optNum(0, 1024),
    logicalCores: optNum(0, 4096),
    utilizationPercent: optNum(0, 100),
    frequencyMhz: optNum(0, 20000),
  }),
  memory: z.object({ totalGb: num(0, 16384), availableGb: num(0, 16384), usedPercent: num(0, 100) }),
  storage: z
    .array(
      z.object({
        device: str(120),
        mountpoint: str(260),
        filesystem: optStr(30),
        totalGb: num(0, 1_000_000),
        freeGb: num(0, 1_000_000),
        usedPercent: num(0, 100),
        isSystem: z.boolean(),
      }),
    )
    .max(64),
  gpu: z.array(z.object({ name: str(160), driverVersion: optStr(60), memoryGb: optNum(0, 1024) })).max(16).default([]),
  network: z.object({
    interfaces: z
      .array(
        z.object({
          name: str(120),
          macAddress: optStr(40),
          ipv4: z.array(str(45)).max(16),
          ipv6: z.array(str(64)).max(16).default([]),
          isUp: z.boolean(),
          speedMbps: optNum(0, 1_000_000),
        }),
      )
      .max(64),
    dns: z.array(z.object({ host: str(253), resolved: z.boolean(), addresses: z.array(str(64)).max(16), ms: optNum(0, 120_000), error: optStr(200) })).max(20),
    connectivity: z
      .array(z.object({ host: str(253), port: num(1, 65535), reachable: z.boolean(), ms: optNum(0, 120_000), error: optStr(200) }))
      .max(20),
  }),
  battery: z.object({ percent: optNum(0, 100), pluggedIn: z.boolean().nullable().optional() }).nullable().optional(),
  software: z.array(z.object({ name: str(200), version: optStr(60), publisher: optStr(160) })).max(2000).nullable().optional(),
  warnings: z.array(str(300)).max(50).default([]),
});

export type DiagnosticReportPayload = z.infer<typeof diagnosticReportSchema>;
