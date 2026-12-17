import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diagnosticReportSchema } from "@/lib/diagnostic-schema";

const root = path.resolve(__dirname, "../..");

function findPython(): string | null {
  for (const cmd of [process.env.PYTHON, "python3", "python"].filter(Boolean) as string[]) {
    try {
      execFileSync(cmd, ["--version"], { stdio: "ignore" });
      return cmd;
    } catch {
      /* try next */
    }
  }
  return null;
}

describe("diagnostic report contract", () => {
  it.each(["diagnostics/samples/sample-report.json", "public/samples/diagnostic-sample.json"])("%s matches the import schema", (file) => {
    const parsed = diagnosticReportSchema.safeParse(JSON.parse(readFileSync(path.join(root, file), "utf8")));
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  const python = findPython();
  it.skipIf(!python)("output of the Python utility on this machine matches the import schema", () => {
    const out = execFileSync(python!, [path.join(root, "diagnostics/opsdesk_diag.py"), "--yes", "--no-network", "--output", "-"], {
      encoding: "utf8",
      timeout: 60_000,
    });
    const parsed = diagnosticReportSchema.safeParse(JSON.parse(out));
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  }, 70_000);
});
