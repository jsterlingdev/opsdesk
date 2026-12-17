"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui/primitives";
import { api, ApiError } from "@/lib/api-client";
import { ASSET_STATUS_LABEL, ASSET_TYPE_LABEL } from "@/lib/labels";
import { ASSET_STATUSES, ASSET_TYPES, type Asset } from "@/lib/types";

const TEXT_FIELDS = [
  ["manufacturer", "Manufacturer"],
  ["model", "Model"],
  ["serialNumber", "Serial number"],
  ["os", "Operating system"],
  ["cpu", "CPU"],
  ["ownerName", "Owner name"],
  ["ownerEmail", "Owner email"],
  ["location", "Location"],
] as const;
const NUM_FIELDS = [
  ["ramGb", "RAM (GB)"],
  ["storageGb", "Storage (GB)"],
] as const;
const DATE_FIELDS = [
  ["purchasedAt", "Purchased"],
  ["warrantyExpires", "Warranty expires"],
] as const;

export function AssetForm({ initial }: { initial: Asset | null }) {
  const router = useRouter();
  const [f, setF] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = { name: initial?.name ?? "", type: initial?.type ?? "laptop", status: initial?.status ?? "active" };
    for (const [k] of [...TEXT_FIELDS, ...NUM_FIELDS, ...DATE_FIELDS]) base[k] = initial?.[k] != null ? String(initial[k]) : "";
    return base;
  });
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { name: f.name, type: f.type, status: f.status };
    for (const [k] of [...TEXT_FIELDS, ...DATE_FIELDS]) body[k] = f[k]!.trim() || null;
    for (const [k] of NUM_FIELDS) body[k] = f[k]!.trim() ? Number(f[k]) : null;
    try {
      const saved = await api<Asset>(initial ? `/assets/${initial.id}` : "/assets", { method: initial ? "PATCH" : "POST", body });
      router.push(`/assets/${saved.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "error", "Save failed."));
      setBusy(false);
    }
  }

  const input = (k: string, label: string, type = "text") => (
    <Field key={k} label={label} htmlFor={k} error={error?.fieldError(k)}>
      <Input id={k} type={type} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} step={type === "number" ? "any" : undefined} />
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate>
      <Card className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {error && !error.issues.length ? <Notice tone="bad" className="sm:col-span-2 lg:col-span-3">{error.message}</Notice> : null}
        <Field label="Name (hostname)" htmlFor="name" error={error?.fieldError("name")} hint="Must match the device hostname so diagnostic imports attach to it.">
          <Input id="name" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value.toUpperCase() }))} className="font-mono" />
        </Field>
        <Field label="Type" htmlFor="type">
          <Select id="type" value={f.type} onChange={(e) => setF((x) => ({ ...x, type: e.target.value }))}>
            {ASSET_TYPES.map((t) => <option key={t} value={t}>{ASSET_TYPE_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="Status" htmlFor="status">
          <Select id="status" value={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.value }))}>
            {ASSET_STATUSES.map((t) => <option key={t} value={t}>{ASSET_STATUS_LABEL[t]}</option>)}
          </Select>
        </Field>
        {TEXT_FIELDS.map(([k, l]) => input(k, l, k === "ownerEmail" ? "email" : "text"))}
        {NUM_FIELDS.map(([k, l]) => input(k, l, "number"))}
        {DATE_FIELDS.map(([k, l]) => input(k, l, "date"))}
      </Card>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Create asset"}</Button>
      </div>
    </form>
  );
}
