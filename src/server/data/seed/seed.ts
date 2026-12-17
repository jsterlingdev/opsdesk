import type {
  Alert,
  Asset,
  AssetSoftware,
  AuditEntry,
  DiagnosticReport,
  KbArticle,
  MaintenanceRecord,
  Notification,
  Profile,
  Ticket,
  TicketComment,
  TicketEvent,
  TicketKbLink,
  TicketStatus,
  Workflow,
  WorkflowRun,
  WorkflowRunLog,
} from "@/lib/types";
import { computeSlaDue, SLA_POLICY } from "@/lib/sla";
import { BUILTIN_WORKFLOWS } from "@/server/automation/builtin-workflows";
import { SEED_ARTICLES } from "./kb-articles";
import { TICKET_TEMPLATES } from "./ticket-templates";

export const DEMO_USERS = {
  admin: "00000000-0000-4000-8000-000000000001",
  technician: "00000000-0000-4000-8000-000000000002",
  viewer: "00000000-0000-4000-8000-000000000003",
} as const;

/** Deterministic PRNG so the demo looks the same on every start (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!,
    chance: (p: number) => next() < p,
  };
}

let idCounter = 0;
/** Stable, valid v4-shaped UUIDs for seed rows so links between records survive restarts. */
function sid(prefix: number): string {
  idCounter += 1;
  const n = idCounter.toString(16).padStart(12, "0");
  return `${prefix.toString(16).padStart(8, "0")}-0000-4000-8000-${n}`;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const PEOPLE = [
  ["Priya Shah", "Finance"],
  ["Marcus Johnson", "Sales"],
  ["Elena Petrova", "Engineering"],
  ["David Kim", "Operations"],
  ["Fatima Al-Sayed", "Human Resources"],
  ["Tom Becker", "Marketing"],
  ["Grace Liu", "Finance"],
  ["Oliver Grant", "Sales"],
  ["Aisha Bello", "Engineering"],
  ["Lucas Moreau", "Operations"],
  ["Hannah Wright", "Marketing"],
  ["Kenji Watanabe", "Engineering"],
  ["Sofia Rossi", "Sales"],
  ["Noah Fischer", "Finance"],
  ["Chloe Martin", "Human Resources"],
  ["Daniel Osei", "Operations"],
  ["Mia Andersson", "Marketing"],
  ["Ethan Brooks", "Engineering"],
] as const;

const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/\.+$/, "")}@northwind.example`;

export interface SeedData {
  profiles: Profile[];
  tickets: Ticket[];
  ticketComments: TicketComment[];
  ticketEvents: TicketEvent[];
  ticketKbLinks: TicketKbLink[];
  kbArticles: KbArticle[];
  assets: Asset[];
  assetSoftware: AssetSoftware[];
  maintenance: MaintenanceRecord[];
  diagnostics: DiagnosticReport[];
  alerts: Alert[];
  notifications: Notification[];
  auditLog: AuditEntry[];
  workflows: Workflow[];
  workflowRuns: WorkflowRun[];
  workflowRunLogs: WorkflowRunLog[];
}

export function buildSeedData(now: Date = new Date()): SeedData {
  idCounter = 0;
  const r = rng(20261217);
  const t0 = now.getTime();
  const iso = (ms: number) => new Date(ms).toISOString();

  const profiles: Profile[] = [
    { id: DEMO_USERS.admin, email: "alex.morgan@opsdesk.demo", fullName: "Alex Morgan", role: "admin", title: "IT Manager", createdAt: iso(t0 - 400 * DAY) },
    { id: DEMO_USERS.technician, email: "sam.patel@opsdesk.demo", fullName: "Sam Patel", role: "technician", title: "Service Desk Analyst", createdAt: iso(t0 - 300 * DAY) },
    { id: DEMO_USERS.viewer, email: "riley.chen@opsdesk.demo", fullName: "Riley Chen", role: "viewer", title: "IT Auditor", createdAt: iso(t0 - 120 * DAY) },
    { id: sid(1), email: "jamie.okafor@opsdesk.demo", fullName: "Jamie Okafor", role: "technician", title: "Desktop Support Technician", createdAt: iso(t0 - 250 * DAY) },
    { id: sid(1), email: "taylor.brooks@opsdesk.demo", fullName: "Taylor Brooks", role: "technician", title: "Systems Administrator", createdAt: iso(t0 - 500 * DAY) },
  ];
  const technicians = profiles.filter((p) => p.role !== "viewer");

  // ---- Knowledge base
  const kbArticles: KbArticle[] = SEED_ARTICLES.map((a, i) => ({
    id: sid(2),
    ...a,
    authorId: pickAuthor(i),
    createdAt: iso(t0 - (200 - i * 7) * DAY),
    updatedAt: iso(t0 - (30 - i) * DAY),
  }));
  function pickAuthor(i: number) {
    return technicians[i % technicians.length]!.id;
  }
  const kbBySlug = new Map(kbArticles.map((a) => [a.slug, a]));

  // ---- Assets
  const assets: Asset[] = [];
  const laptopModels = [
    ["Dell", "Latitude 7450", "Intel Core Ultra 7 165U"],
    ["Lenovo", "ThinkPad T14 Gen 5", "AMD Ryzen 7 PRO 8840U"],
    ["HP", "EliteBook 840 G11", "Intel Core Ultra 5 135U"],
    ["Dell", "Latitude 5440", "Intel Core i5-1345U"],
  ] as const;
  PEOPLE.forEach(([name, dept], i) => {
    const [mfr, model, cpu] = laptopModels[i % laptopModels.length]!;
    const ram = i % 5 === 0 ? 8 : i % 3 === 0 ? 32 : 16;
    const storage = i % 4 === 0 ? 256 : 512;
    const free = Math.round(storage * (i === 4 ? 0.06 : i === 9 ? 0.12 : 0.25 + r.next() * 0.45));
    const purchased = t0 - r.int(120, 1300) * DAY;
    assets.push({
      id: sid(3),
      name: `NW-LT-${String(101 + i).padStart(4, "0")}`,
      type: "laptop",
      manufacturer: mfr,
      model,
      serialNumber: `${mfr.slice(0, 2).toUpperCase()}${(7340000 + i * 7919).toString(36).toUpperCase()}`,
      os: i % 6 === 5 ? "Windows 10 Pro 22H2 (19045)" : "Windows 11 Pro 24H2 (26100)",
      cpu,
      ramGb: ram,
      storageGb: storage,
      storageFreeGb: free,
      ownerName: name,
      ownerEmail: emailOf(name),
      location: i % 3 === 0 ? "Remote" : `HQ — Floor ${1 + (i % 3)}`,
      status: "active",
      health: i === 4 ? "critical" : i === 9 || i === 11 ? "warning" : "healthy",
      warrantyExpires: iso(purchased + 3 * 365 * DAY).slice(0, 10),
      purchasedAt: iso(purchased).slice(0, 10),
      lastSeenAt: iso(t0 - r.int(1, 72) * HOUR),
      createdAt: iso(purchased),
      updatedAt: iso(t0 - r.int(1, 20) * DAY),
    });
  });
  const fixed: Array<Omit<Asset, "id" | "createdAt" | "updatedAt">> = [
    { name: "NW-DT-0201", type: "desktop", manufacturer: "Dell", model: "OptiPlex 7020", serialNumber: "DL8Q2M7", os: "Windows 11 Pro 24H2 (26100)", cpu: "Intel Core i7-14700", ramGb: 32, storageGb: 1024, storageFreeGb: 610, ownerName: "Front desk", ownerEmail: "reception@northwind.example", location: "HQ — Floor 1", status: "active", health: "healthy", warrantyExpires: iso(t0 + 600 * DAY).slice(0, 10), purchasedAt: iso(t0 - 480 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 2 * HOUR) },
    { name: "NW-DT-0202", type: "desktop", manufacturer: "HP", model: "EliteDesk 800 G6", serialNumber: "HPCZC0412", os: "Windows 10 Pro 22H2 (19045)", cpu: "Intel Core i5-10500", ramGb: 16, storageGb: 512, storageFreeGb: 88, ownerName: "Finance shared", ownerEmail: "finance@northwind.example", location: "HQ — Floor 2", status: "active", health: "warning", warrantyExpires: iso(t0 - 90 * DAY).slice(0, 10), purchasedAt: iso(t0 - 1500 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 5 * HOUR) },
    { name: "NW-SRV-DC01", type: "server", manufacturer: "Dell", model: "PowerEdge R660xs", serialNumber: "DLSRV2201", os: "Windows Server 2022 Datacenter", cpu: "2x Intel Xeon Silver 4410Y", ramGb: 128, storageGb: 1920, storageFreeGb: 1310, ownerName: "Infrastructure", ownerEmail: "infra@northwind.example", location: "HQ — Server room", status: "active", health: "healthy", warrantyExpires: iso(t0 + 900 * DAY).slice(0, 10), purchasedAt: iso(t0 - 400 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 10 * 60_000) },
    { name: "NW-SRV-FS01", type: "server", manufacturer: "Dell", model: "PowerEdge R750", serialNumber: "DLSRV1987", os: "Windows Server 2019 Standard", cpu: "Intel Xeon Silver 4314", ramGb: 64, storageGb: 16000, storageFreeGb: 2100, ownerName: "Infrastructure", ownerEmail: "infra@northwind.example", location: "HQ — Server room", status: "active", health: "warning", warrantyExpires: iso(t0 + 120 * DAY).slice(0, 10), purchasedAt: iso(t0 - 1000 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 10 * 60_000) },
    { name: "NW-SRV-RPT01", type: "server", manufacturer: "HPE", model: "ProLiant DL360 Gen10", serialNumber: "HPE7731Q", os: "Windows Server 2019 Standard", cpu: "Intel Xeon Gold 5218", ramGb: 96, storageGb: 2400, storageFreeGb: 1500, ownerName: "Finance systems", ownerEmail: "finance-systems@northwind.example", location: "HQ — Server room", status: "active", health: "healthy", warrantyExpires: iso(t0 + 200 * DAY).slice(0, 10), purchasedAt: iso(t0 - 1300 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 15 * 60_000) },
    { name: "NW-PRN-2F", type: "printer", manufacturer: "HP", model: "LaserJet Enterprise M611dn", serialNumber: "PHBXN32041", os: null, cpu: null, ramGb: null, storageGb: null, storageFreeGb: null, ownerName: "Floor 2", ownerEmail: null, location: "HQ — Floor 2", status: "active", health: "healthy", warrantyExpires: iso(t0 + 300 * DAY).slice(0, 10), purchasedAt: iso(t0 - 700 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 1 * HOUR) },
    { name: "NW-PRN-FIN", type: "printer", manufacturer: "Canon", model: "imageRUNNER ADVANCE DX C3926i", serialNumber: "CNX88213", os: null, cpu: null, ramGb: null, storageGb: null, storageFreeGb: null, ownerName: "Finance", ownerEmail: "finance@northwind.example", location: "HQ — Floor 2", status: "active", health: "healthy", warrantyExpires: iso(t0 + 500 * DAY).slice(0, 10), purchasedAt: iso(t0 - 300 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 3 * HOUR) },
    { name: "NW-FW01", type: "network_device", manufacturer: "Fortinet", model: "FortiGate 100F", serialNumber: "FG100FTK2201", os: "FortiOS 7.4.5", cpu: null, ramGb: null, storageGb: null, storageFreeGb: null, ownerName: "Infrastructure", ownerEmail: "infra@northwind.example", location: "HQ — Server room", status: "active", health: "healthy", warrantyExpires: iso(t0 + 400 * DAY).slice(0, 10), purchasedAt: iso(t0 - 600 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 5 * 60_000) },
    { name: "NW-SW-CORE", type: "network_device", manufacturer: "Aruba", model: "CX 6300M", serialNumber: "SG2ZKN04T", os: "ArubaOS-CX 10.13", cpu: null, ramGb: null, storageGb: null, storageFreeGb: null, ownerName: "Infrastructure", ownerEmail: "infra@northwind.example", location: "HQ — Server room", status: "active", health: "healthy", warrantyExpires: iso(t0 + 1000 * DAY).slice(0, 10), purchasedAt: iso(t0 - 500 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 5 * 60_000) },
    { name: "NW-MB-0301", type: "mobile", manufacturer: "Apple", model: "iPhone 15", serialNumber: "F2LXK8Q9P1", os: "iOS 18.2", cpu: null, ramGb: null, storageGb: 128, storageFreeGb: 41, ownerName: "Marcus Johnson", ownerEmail: emailOf("Marcus Johnson"), location: "Remote", status: "active", health: "healthy", warrantyExpires: iso(t0 + 200 * DAY).slice(0, 10), purchasedAt: iso(t0 - 165 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 8 * HOUR) },
    { name: "NW-LT-0090", type: "laptop", manufacturer: "Dell", model: "Latitude 5420", serialNumber: "DL5420X90", os: "Windows 11 Pro 23H2 (22631)", cpu: "Intel Core i5-1145G7", ramGb: 16, storageGb: 256, storageFreeGb: 180, ownerName: null, ownerEmail: null, location: "IT stock room", status: "in_storage", health: "unknown", warrantyExpires: iso(t0 + 30 * DAY).slice(0, 10), purchasedAt: iso(t0 - 1060 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 40 * DAY) },
    { name: "NW-LT-0088", type: "laptop", manufacturer: "Lenovo", model: "ThinkPad T14 Gen 2", serialNumber: "PF3A88KZ", os: "Windows 11 Pro 23H2 (22631)", cpu: "Intel Core i7-1165G7", ramGb: 16, storageGb: 512, storageFreeGb: 300, ownerName: null, ownerEmail: null, location: "Vendor repair", status: "in_repair", health: "critical", warrantyExpires: iso(t0 + 15 * DAY).slice(0, 10), purchasedAt: iso(t0 - 1080 * DAY).slice(0, 10), lastSeenAt: iso(t0 - 9 * DAY) },
  ];
  for (const a of fixed) {
    assets.push({ id: sid(3), ...a, createdAt: iso(t0 - 300 * DAY), updatedAt: iso(t0 - r.int(1, 30) * DAY) });
  }
  const laptops = assets.filter((a) => a.type === "laptop" && a.status === "active");

  // ---- Software inventory for laptops
  const baseline = [
    ["Microsoft 365 Apps for enterprise", "16.0.18227", "Microsoft Corporation"],
    ["Microsoft Teams", "24335.206", "Microsoft Corporation"],
    ["Google Chrome", "131.0.6778.140", "Google LLC"],
    ["GlobalProtect", "6.2.4", "Palo Alto Networks"],
    ["Microsoft Defender for Endpoint", "10.8760", "Microsoft Corporation"],
    ["7-Zip", "24.08", "Igor Pavlov"],
  ] as const;
  const extras = [
    ["Visual Studio Code", "1.96.0", "Microsoft Corporation"],
    ["Adobe Acrobat Reader", "24.005.20320", "Adobe"],
    ["Zoom Workplace", "6.3.0", "Zoom Video Communications"],
    ["Notepad++", "8.7.4", "Notepad++ Team"],
    ["Microsoft Visio", "16.0.18227", "Microsoft Corporation"],
    ["Python 3.12", "3.12.8", "Python Software Foundation"],
  ] as const;
  const assetSoftware: AssetSoftware[] = [];
  for (const a of laptops) {
    for (const [name, version, publisher] of baseline) assetSoftware.push({ id: sid(4), assetId: a.id, name, version, publisher, createdAt: a.updatedAt });
    for (const [name, version, publisher] of extras) if (r.chance(0.35)) assetSoftware.push({ id: sid(4), assetId: a.id, name, version, publisher, createdAt: a.updatedAt });
  }

  // ---- Maintenance records
  const maintenance: MaintenanceRecord[] = [];
  const maint = [
    ["Battery replacement", "Battery health at 61%; replaced under warranty."],
    ["RAM upgrade", "Upgraded from 8 GB to 16 GB after sustained memory pressure."],
    ["Dock firmware update", "Updated WD19 dock firmware to resolve display detection issue."],
    ["Thermal cleaning", "Cleared dust from vents and replaced thermal paste."],
    ["Fuser replacement", "Replaced fuser after 250k pages; test print OK."],
    ["Toner replacement", "Replaced black toner cartridge."],
  ] as const;
  for (let i = 0; i < 14; i++) {
    const a = i < 10 ? r.pick(laptops) : assets.find((x) => x.type === "printer")!;
    const [kind, notes] = i < 10 ? maint[i % 4]! : maint[4 + (i % 2)]!;
    const when = t0 - r.int(5, 300) * DAY;
    maintenance.push({ id: sid(5), assetId: a.id, kind, notes, performedBy: r.pick(technicians).fullName, performedAt: iso(when), createdAt: iso(when) });
  }

  // ---- Tickets
  const tickets: Ticket[] = [];
  const ticketComments: TicketComment[] = [];
  const ticketEvents: TicketEvent[] = [];
  const ticketKbLinks: TicketKbLink[] = [];
  let number = 1000;
  const TOTAL = 84;
  for (let i = 0; i < TOTAL; i++) {
    const tpl = TICKET_TEMPLATES[(i * 7 + r.int(0, 3)) % TICKET_TEMPLATES.length]!;
    const ageDays = Math.pow(r.next(), 1.3) * 45;
    const created = t0 - ageDays * DAY - r.int(0, 8) * HOUR;
    const [personName] = r.pick(PEOPLE);
    const ownerAsset = laptops.find((a) => a.ownerName === personName) ?? null;
    const priority = tpl.priority;
    const slaDue = computeSlaDue(new Date(created), priority);
    const window = SLA_POLICY[priority].resolutionMs;

    let status: TicketStatus;
    if (ageDays > 6) status = r.chance(0.85) ? "closed" : r.chance(0.85) ? "resolved" : "pending";
    else if (ageDays > 2) status = r.pick(["resolved", "resolved", "resolved", "closed", "pending", "in_progress"] as const);
    else status = r.pick(["new", "new", "open", "in_progress", "resolved"] as const);

    // Most tickets that have outlived their SLA window were worked in time; a few stay open and breached.
    if (status !== "resolved" && status !== "closed" && t0 - created > window && r.chance(priority === "critical" || priority === "high" ? 0.85 : 0.4)) status = "resolved";
    const resolved = status === "resolved" || status === "closed";
    // ~86% resolved inside SLA
    const resolveAfter = resolved ? (r.chance(0.86) ? window * (0.15 + r.next() * 0.8) : window * (1.05 + r.next() * 1.5)) : 0;
    const resolvedAt = resolved ? Math.min(created + resolveAfter, t0 - 10 * 60_000) : null;
    const assignee = status === "new" ? null : r.pick(technicians);
    const firstResponse = status === "new" ? null : created + Math.min(window * 0.1, r.int(5, 90) * 60_000);

    number += 1;
    const id = sid(6);
    const ticket: Ticket = {
      id,
      number,
      title: tpl.title,
      description: tpl.description,
      status,
      priority,
      category: tpl.category,
      requesterName: personName,
      requesterEmail: emailOf(personName),
      assigneeId: assignee?.id ?? null,
      assetId: tpl.assetBound && ownerAsset ? ownerAsset.id : null,
      slaDueAt: slaDue,
      firstResponseAt: firstResponse ? iso(firstResponse) : null,
      resolvedAt: resolvedAt ? iso(resolvedAt) : null,
      resolutionNotes: resolved ? tpl.resolution : null,
      aiTriage:
        i % 3 === 0
          ? { category: tpl.category, priority, confidence: 0.74 + r.next() * 0.2, rationale: "Matched symptoms to category keywords and linked KB article.", provider: "demo", createdAt: iso(created + 60_000) }
          : null,
      aiSummary: null,
      createdAt: iso(created),
      updatedAt: iso(resolvedAt ?? firstResponse ?? created),
    };
    tickets.push(ticket);

    const ev = (type: TicketEvent["type"], at: number, data: Record<string, unknown>, actor: Profile | null) =>
      ticketEvents.push({ id: sid(7), ticketId: id, actorId: actor?.id ?? null, actorName: actor?.fullName ?? "System", type, data, createdAt: iso(at) });

    ev("created", created, { priority, category: tpl.category }, null);
    if (assignee && firstResponse) {
      ev("assigned", firstResponse - 60_000, { assigneeId: assignee.id, assigneeName: assignee.fullName }, assignee);
      ev("status_changed", firstResponse, { from: "new", to: status === "pending" ? "in_progress" : "open" }, assignee);
      ticketComments.push({
        id: sid(8),
        ticketId: id,
        authorId: assignee.id,
        authorName: assignee.fullName,
        body: `Hi ${personName.split(" ")[0]}, thanks for reporting this. I'm looking into it now and will update you shortly.`,
        internal: false,
        createdAt: iso(firstResponse),
      });
      ev("commented", firstResponse, { internal: false }, assignee);
    }
    if (tpl.kb && assignee && r.chance(0.7)) {
      const art = kbBySlug.get(tpl.kb);
      if (art) {
        ticketKbLinks.push({ id: sid(9), ticketId: id, articleId: art.id, createdAt: iso((firstResponse ?? created) + 5 * 60_000) });
        ev("kb_linked", (firstResponse ?? created) + 5 * 60_000, { articleId: art.id, title: art.title }, assignee);
      }
    }
    if (assignee && (status === "in_progress" || resolved) && r.chance(0.6)) {
      const at = (firstResponse ?? created) + (resolvedAt ? (resolvedAt - (firstResponse ?? created)) / 2 : HOUR);
      ticketComments.push({ id: sid(8), ticketId: id, authorId: assignee.id, authorName: assignee.fullName, body: "Reproduced the issue remotely. Working through the KB steps.", internal: true, createdAt: iso(at) });
      ev("commented", at, { internal: true }, assignee);
    }
    if (resolvedAt && assignee) {
      ev("status_changed", resolvedAt, { from: "in_progress", to: "resolved" }, assignee);
      if (status === "closed") ev("status_changed", resolvedAt + DAY, { from: "resolved", to: "closed" }, null);
    }
  }

  // ---- Workflows
  const workflows: Workflow[] = BUILTIN_WORKFLOWS.map((w) => ({
    id: sid(10),
    ...w,
    enabled: w.enabled ?? true,
    lastScheduledAt: w.trigger.type === "schedule" ? iso(t0 - 40 * 60_000) : null,
    createdAt: iso(t0 - 180 * DAY),
    updatedAt: iso(t0 - 20 * DAY),
  }));
  const wfByKey = new Map(workflows.map((w) => [w.key, w]));

  // ---- Workflow run history
  const workflowRuns: WorkflowRun[] = [];
  const workflowRunLogs: WorkflowRunLog[] = [];
  const runPlan: Array<{ key: string; ageH: number; status: WorkflowRun["status"]; failStep?: string }> = [
    { key: "employee-onboarding", ageH: 30 * 24, status: "succeeded" },
    { key: "employee-onboarding", ageH: 19 * 24, status: "succeeded" },
    { key: "employee-offboarding", ageH: 16 * 24, status: "succeeded" },
    { key: "employee-onboarding", ageH: 9 * 24, status: "failed", failStep: "assign_license" },
    { key: "employee-onboarding", ageH: 9 * 24 - 2, status: "succeeded" },
    { key: "account-lockout-resolution", ageH: 8 * 24, status: "succeeded" },
    { key: "software-installation-request", ageH: 7 * 24, status: "succeeded" },
    { key: "low-disk-space", ageH: 6 * 24, status: "succeeded" },
    { key: "password-reset-request", ageH: 5 * 24, status: "rejected" },
    { key: "unhealthy-device-alert", ageH: 4 * 24, status: "succeeded" },
    { key: "weekly-it-report", ageH: 3 * 24, status: "succeeded" },
    { key: "employee-offboarding", ageH: 3 * 24, status: "failed", failStep: "mailbox" },
    { key: "software-installation-request", ageH: 2 * 24, status: "succeeded" },
    { key: "account-lockout-resolution", ageH: 30, status: "succeeded" },
    { key: "low-disk-space", ageH: 20, status: "succeeded" },
    { key: "password-reset-request", ageH: 6, status: "succeeded" },
  ];
  for (let h = 1; h <= 18; h++) runPlan.push({ key: "sla-escalation", ageH: h * 8, status: "succeeded" });
  runPlan.push({ key: "employee-onboarding", ageH: 3, status: "pending_approval" });
  runPlan.push({ key: "employee-offboarding", ageH: 1.5, status: "pending_approval" });

  const sampleInput: Record<string, Record<string, unknown>> = {
    "employee-onboarding": { fullName: "Jordan Rivera", email: "jordan.rivera@northwind.example", department: "Finance", jobTitle: "Financial Analyst", managerEmail: emailOf("Grace Liu"), startDate: iso(t0 + 6 * DAY).slice(0, 10) },
    "employee-offboarding": { fullName: "Chris Doyle", email: "chris.doyle@northwind.example", managerEmail: emailOf("David Kim"), lastDay: iso(t0 + 2 * DAY).slice(0, 10) },
  };
  for (const plan of runPlan) {
    const wf = wfByKey.get(plan.key)!;
    const start = t0 - plan.ageH * HOUR;
    const requester = wf.trigger.type === "manual" ? profiles[1]! : null;
    const runId = sid(11);
    const finished = plan.status === "succeeded" || plan.status === "failed" || plan.status === "rejected";
    const run: WorkflowRun = {
      id: runId,
      workflowId: wf.id,
      workflowKey: wf.key,
      workflowName: wf.name,
      status: plan.status,
      dryRun: false,
      triggerType: wf.trigger.type,
      context: { input: sampleInput[wf.key] ?? {} },
      output: plan.key === "sla-escalation" ? { escalated: r.int(0, 3) } : {},
      attempt: 1,
      retryOf: null,
      requestedBy: requester?.id ?? null,
      requestedByName: requester?.fullName ?? "Automation",
      approvedBy: wf.requiresApproval && plan.status !== "pending_approval" && plan.status !== "rejected" ? DEMO_USERS.admin : null,
      approvedAt: wf.requiresApproval && plan.status !== "pending_approval" && plan.status !== "rejected" ? iso(start + 20 * 60_000) : null,
      rejectionReason: plan.status === "rejected" ? "Requester could not be verified by manager callback." : null,
      error: plan.status === "failed" ? (plan.failStep === "assign_license" ? "No available Microsoft 365 E3 licenses (simulated)" : "Mailbox conversion timed out after 3 attempts (simulated)") : null,
      startedAt: plan.status === "pending_approval" || plan.status === "rejected" ? null : iso(start + 21 * 60_000),
      finishedAt: finished ? iso(start + 23 * 60_000) : null,
      createdAt: iso(start),
    };
    workflowRuns.push(run);
    if (plan.status === "succeeded" || plan.status === "failed") {
      let at = start + 21 * 60_000;
      for (const [idx, step] of wf.steps.entries()) {
        at += r.int(1, 8) * 1000;
        const failing = plan.failStep === step.key;
        const simulated = /^(directory|m365|endpoint|email)\./.test(step.action);
        workflowRunLogs.push({
          id: sid(12),
          runId,
          stepIndex: idx,
          stepKey: step.key,
          level: failing ? "error" : "info",
          message: failing ? `${step.name} failed: ${run.error}` : `${step.name} completed`,
          simulated,
          data: {},
          createdAt: iso(at),
        });
        if (failing) break;
      }
    }
  }

  // ---- Diagnostics + alerts
  const diagnostics: DiagnosticReport[] = [];
  const alerts: Alert[] = [];
  const critical = laptops[4]!;
  const warn = laptops[9]!;
  diagnostics.push({
    id: sid(13),
    assetId: critical.id,
    hostname: critical.name,
    collectedAt: iso(t0 - 20 * HOUR),
    healthScore: 42,
    findings: [
      { code: "disk.low_space", severity: "critical", message: "System drive has 6% free space (15 GB of 256 GB)." },
      { code: "memory.pressure", severity: "warning", message: "Memory usage at 91% of 8 GB." },
      { code: "uptime.long", severity: "warning", message: "Device has not restarted in 37 days." },
    ],
    report: { schema: "opsdesk.diagnostic/v1", note: "Seeded summary — import a real report to see full detail." },
    importedBy: DEMO_USERS.technician,
    createdAt: iso(t0 - 19 * HOUR),
  });
  diagnostics.push({
    id: sid(13),
    assetId: warn.id,
    hostname: warn.name,
    collectedAt: iso(t0 - 3 * DAY),
    healthScore: 71,
    findings: [{ code: "disk.low_space", severity: "warning", message: "System drive has 12% free space." }],
    report: { schema: "opsdesk.diagnostic/v1", note: "Seeded summary — import a real report to see full detail." },
    importedBy: DEMO_USERS.technician,
    createdAt: iso(t0 - 3 * DAY),
  });
  alerts.push(
    { id: sid(14), assetId: critical.id, severity: "critical", kind: "disk.low_space", message: `${critical.name}: system drive 6% free`, resolvedAt: null, createdAt: iso(t0 - 19 * HOUR) },
    { id: sid(14), assetId: critical.id, severity: "warning", kind: "memory.pressure", message: `${critical.name}: memory usage 91%`, resolvedAt: null, createdAt: iso(t0 - 19 * HOUR) },
    { id: sid(14), assetId: warn.id, severity: "warning", kind: "disk.low_space", message: `${warn.name}: system drive 12% free`, resolvedAt: null, createdAt: iso(t0 - 3 * DAY) },
    { id: sid(14), assetId: assets.find((a) => a.name === "NW-SRV-FS01")!.id, severity: "warning", kind: "warranty.expiring", message: "NW-SRV-FS01: warranty expires in 120 days", resolvedAt: null, createdAt: iso(t0 - 5 * DAY) },
    { id: sid(14), assetId: assets.find((a) => a.name === "NW-DT-0202")!.id, severity: "info", kind: "os.end_of_support", message: "NW-DT-0202: Windows 10 is past end of support", resolvedAt: iso(t0 - 2 * DAY), createdAt: iso(t0 - 12 * DAY) },
  );

  // ---- Notifications
  const notifications: Notification[] = [
    { id: sid(15), userId: null, kind: "approval", title: "Approval needed: New employee onboarding", body: "Sam Patel requested onboarding for Jordan Rivera.", link: "/automation/runs", readBy: [], createdAt: iso(t0 - 3 * HOUR) },
    { id: sid(15), userId: null, kind: "alert", title: `Device health critical: ${critical.name}`, body: "Health score 42. System drive 6% free.", link: `/assets/${critical.id}`, readBy: [], createdAt: iso(t0 - 19 * HOUR) },
    { id: sid(15), userId: null, kind: "run_failed", title: "Workflow failed: Employee offboarding", body: "Mailbox conversion timed out after 3 attempts (simulated).", link: "/automation/runs", readBy: [DEMO_USERS.admin], createdAt: iso(t0 - 3 * DAY) },
  ];

  // ---- Audit
  const auditLog: AuditEntry[] = [
    { id: sid(16), actorId: DEMO_USERS.admin, actorEmail: profiles[0]!.email, action: "workflow.approve", entityType: "workflow_run", entityId: workflowRuns[0]!.id, metadata: { workflow: "employee-onboarding" }, createdAt: iso(t0 - 30 * DAY + 20 * 60_000) },
    { id: sid(16), actorId: DEMO_USERS.admin, actorEmail: profiles[0]!.email, action: "workflow.reject", entityType: "workflow_run", entityId: workflowRuns.find((x) => x.status === "rejected")!.id, metadata: { reason: "Requester could not be verified by manager callback." }, createdAt: iso(t0 - 5 * DAY) },
    { id: sid(16), actorId: DEMO_USERS.technician, actorEmail: profiles[1]!.email, action: "diagnostic.import", entityType: "asset", entityId: critical.id, metadata: { healthScore: 42 }, createdAt: iso(t0 - 19 * HOUR) },
  ];

  return {
    profiles,
    tickets,
    ticketComments,
    ticketEvents,
    ticketKbLinks,
    kbArticles,
    assets,
    assetSoftware,
    maintenance,
    diagnostics,
    alerts,
    notifications,
    auditLog,
    workflows,
    workflowRuns,
    workflowRunLogs,
  };
}
