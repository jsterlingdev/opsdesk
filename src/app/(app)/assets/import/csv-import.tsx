"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Card, Notice, Table, Td, Th } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";

type Result = { created: number; updated: number; errors: { row: number; message: string }[] };

export function CsvImport() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string[][]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(f: File | undefined) {
    setResult(null);
    setError(null);
    if (!f) return;
    if (f.size > 1024 * 1024) {
      setError("File is larger than 1 MB.");
      return;
    }
    setFile(f);
    const text = await f.text();
    setPreview(text.split(/\r?\n/).filter(Boolean).slice(0, 6).map((l) => l.split(",").slice(0, 8)));
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<Result>("/assets/import", { raw: await file.text() });
      setResult(r);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="p-4">
        <label
          htmlFor="csv-file"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void choose(e.dataTransfer.files[0]);
          }}
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-strong px-4 py-10 text-center hover:bg-surface-2"
        >
          <FileUp className="size-6 text-muted" aria-hidden />
          <span className="text-[13px] font-medium">{file ? file.name : "Choose a CSV file or drop it here"}</span>
          <span className="text-xs text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB` : ".csv, up to 1 MB"}</span>
          <input ref={input} id="csv-file" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
        </label>
        {error ? <Notice tone="bad" className="mt-3">{error}</Notice> : null}
        {preview.length ? (
          <div className="mt-4">
            <p className="mb-1 text-xs font-medium text-fg-2">Preview (first rows, first columns)</p>
            <div className="rounded-md border border-line">
              <Table>
                <thead>
                  <tr>{preview[0]!.map((h, i) => <Th key={i}>{h}</Th>)}</tr>
                </thead>
                <tbody>
                  {preview.slice(1).map((r, i) => (
                    <tr key={i}>{r.map((c, j) => <Td key={j} className="font-mono text-xs">{c}</Td>)}</tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="primary" onClick={upload} disabled={!file || busy}>{busy ? "Importing…" : "Import"}</Button>
        </div>
        {result ? (
          <div className="mt-4 flex flex-col gap-2">
            <Notice tone={result.errors.some((e) => e.row > 1) ? "warn" : "ok"} title={`${result.created} created · ${result.updated} updated · ${result.errors.length} message${result.errors.length === 1 ? "" : "s"}`}>
              <Link href="/assets" className="text-accent hover:underline">View assets</Link>
            </Notice>
            {result.errors.length ? (
              <ul className="max-h-64 overflow-y-auto rounded-md border border-line text-xs">
                {result.errors.map((e, i) => (
                  <li key={i} className="border-b border-line px-3 py-1.5 last:border-0">
                    <span className="font-mono text-muted">{e.row ? `Row ${e.row}` : "File"}</span> — {e.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
