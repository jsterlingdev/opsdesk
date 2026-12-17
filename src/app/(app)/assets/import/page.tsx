import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { Card, CardHeader, PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { CSV_COLUMNS } from "@/server/services/assets";
import { CsvImport } from "./csv-import";

export const metadata: Metadata = { title: "Import assets" };

export default async function ImportAssetsPage() {
  const { can } = await requirePageUser();
  if (!can("asset.write")) return <NoAccess what="asset import" />;
  return (
    <>
      <PageHeader title="Import assets from CSV" breadcrumb={<Link href="/assets" className="hover:text-fg">Assets</Link>} description="Rows are matched by name. Existing assets are updated with only the columns present in the file; new names create new assets." />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <CsvImport />
        </div>
        <Card className="self-start">
          <CardHeader title="Format" />
          <div className="space-y-2 p-4 text-[13px] text-fg-2">
            <p>UTF-8 CSV with a header row. Required columns: <code className="font-mono text-xs">name</code>, <code className="font-mono text-xs">type</code>.</p>
            <p>Supported columns:</p>
            <p className="font-mono text-[11.5px] leading-relaxed break-words text-muted">{CSV_COLUMNS.join(", ")}</p>
            <p>Dates use YYYY-MM-DD. Up to 5,000 rows and 1 MB. Invalid rows are reported and skipped; valid rows still import.</p>
            <p>
              Tip: <a href="/api/v1/assets/export" download className="text-accent hover:underline">export the current inventory</a> to get a template.
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
