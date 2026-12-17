"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { stroke: "var(--muted)", fontSize: 11, tickLine: false, axisLine: false } as const;
const grid = <CartesianGrid stroke="var(--line)" strokeDasharray="0" vertical={false} />;
const tooltipStyle = {
  contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 6, fontSize: 12, color: "var(--fg)" },
  labelStyle: { color: "var(--fg)", fontWeight: 600, marginBottom: 4 },
  itemStyle: { color: "var(--fg-2)", padding: 0 },
  cursor: { fill: "var(--surface-2)" },
};

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function VolumeChart({ data }: { data: { date: string; created: number; resolved: number }[] }) {
  return (
    <div className="h-64" role="img" aria-label="Tickets created and resolved per day over the last 30 days">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="gCreated" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          {grid}
          <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={24} {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip {...tooltipStyle} labelFormatter={(l) => shortDate(String(l))} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: "var(--fg-2)" }} />
          <Area type="monotone" dataKey="created" name="Created" stroke="var(--chart-1)" strokeWidth={2} fill="url(#gCreated)" />
          <Area type="monotone" dataKey="resolved" name="Resolved" stroke="var(--chart-3)" strokeWidth={2} fill="transparent" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryChart({ data }: { data: { label: string; count: number }[] }) {
  const height = Math.max(160, data.length * 30 + 20);
  return (
    <div style={{ height }} role="img" aria-label="Open tickets by category">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={6}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="label" width={140} {...axis} tick={{ fill: "var(--fg-2)", fontSize: 12 }} />
          <Tooltip {...tooltipStyle} />
          <Bar dataKey="count" name="Open tickets" fill="var(--chart-1)" radius={[0, 3, 3, 0]} label={{ position: "right", fill: "var(--fg-2)", fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SlaTrendChart({ data }: { data: { week: string; avgHours: number | null; compliance: number | null }[] }) {
  const rows = data.map((d) => ({ ...d, compliancePct: d.compliance === null ? null : Math.round(d.compliance * 100) }));
  return (
    <div className="h-64" role="img" aria-label="Weekly SLA compliance and average resolution time over 8 weeks">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 0, left: -18, bottom: 0 }}>
          {grid}
          <XAxis dataKey="week" tickFormatter={shortDate} {...axis} />
          <YAxis yAxisId="h" {...axis} tickFormatter={(v) => `${v}h`} />
          <YAxis yAxisId="p" orientation="right" domain={[0, 100]} {...axis} tickFormatter={(v) => `${v}%`} />
          <Tooltip
            {...tooltipStyle}
            labelFormatter={(l) => `Week of ${shortDate(String(l))}`}
            formatter={(v, name) => (v === null || v === undefined ? "—" : name === "SLA compliance" ? `${v}%` : `${Number(v).toFixed(1)}h`)}
          />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12, color: "var(--fg-2)" }} />
          <Bar yAxisId="h" dataKey="avgHours" name="Avg resolution" fill="var(--chart-2)" radius={[3, 3, 0, 0]} barSize={22} />
          <Line yAxisId="p" dataKey="compliancePct" name="SLA compliance" stroke="var(--chart-3)" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
