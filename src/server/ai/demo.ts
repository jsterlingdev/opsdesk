import "server-only";
import type { KbArticle, TicketCategory, TicketPriority } from "@/lib/types";
import { tokenize } from "@/server/text/similarity";
import type { ClassifyOutput } from "./schemas";

/**
 * Deterministic "demo provider". It is not a language model: it uses keyword rules and KB
 * retrieval so every AI feature works offline, produces stable output for tests, and is honest
 * about being heuristic (the UI labels results with the provider name).
 */

const CATEGORY_KEYWORDS: Record<TicketCategory, string[]> = {
  network: ["dns", "vpn", "wifi", "wi-fi", "network", "internet", "ethernet", "dhcp", "169.254", "nxdomain", "intranet", "rdp", "remote desktop", "gateway", "ping", "proxy", "firewall", "dock"],
  account_access: ["password", "locked", "lockout", "sign in", "signin", "login", "log in", "aadsts", "account", "access", "permission", "conditional access", "credential", "reset"],
  email_collaboration: ["outlook", "email", "mailbox", "teams", "sharepoint", "onedrive", "calendar", "exchange", "meeting", "microphone", "camera"],
  hardware: ["laptop", "monitor", "keyboard", "mouse", "battery", "blue screen", "bsod", "fan", "overheat", "disk", "ssd", "ram", "memory", "slow", "boot", "screen", "hardware", "shuts down"],
  software: ["install", "application", "app", "software", "update", "license", "visio", "adobe", "excel", "crash", "error 0x", "0x8", "company portal", "notepad"],
  printing: ["printer", "print", "toner", "spooler", "scan", "paper jam", "queue"],
  security: ["phish", "phishing", "suspicious", "malware", "virus", "ransomware", "mfa", "authenticator", "compromise", "hacked", "breach", "didn't request", "did not request", "lost phone", "stolen"],
  other: [],
};

const CRITICAL = ["ransomware", "breach", "everyone", "all users", "whole company", "entire company", "server down", "outage", "didn't request", "did not request", "hacked", "data loss"];
const HIGH = ["can't sign in", "cannot sign in", "can't log in", "locked out", "blue screen", "bsod", "whole floor", "several people", "multiple users", "can't work", "cannot work", "lost phone", "clicked a link", "phishing", "deadline", "ceo", "crash"];
const LOW = ["request", "install", "when you get a chance", "no rush", "how do i", "second monitor", "nice to have", "notepad++", "question"];

export function demoClassify(title: string, description: string): ClassifyOutput {
  const text = `${title} ${description}`.toLowerCase();
  const scores = (Object.keys(CATEGORY_KEYWORDS) as TicketCategory[]).map((c) => ({
    c,
    s: CATEGORY_KEYWORDS[c].reduce((acc, kw) => acc + (text.includes(kw) ? (title.toLowerCase().includes(kw) ? 2 : 1) : 0), 0),
  }));
  scores.sort((a, b) => b.s - a.s);
  const top = scores[0]!;
  const second = scores[1]!;
  const category: TicketCategory = top.s > 0 ? top.c : "other";

  let priority: TicketPriority = "medium";
  const hits = (list: string[]) => list.filter((k) => text.includes(k));
  const crit = hits(CRITICAL);
  const high = hits(HIGH);
  const low = hits(LOW);
  if (crit.length) priority = "critical";
  else if (high.length) priority = "high";
  else if (low.length) priority = "low";
  if (category === "security" && priority !== "critical") priority = "high";

  const margin = top.s === 0 ? 0 : (top.s - second.s) / top.s;
  const confidence = top.s === 0 ? 0.35 : Math.min(0.95, 0.55 + margin * 0.3 + Math.min(top.s, 5) * 0.03);
  const matched = CATEGORY_KEYWORDS[category].filter((k) => text.includes(k)).slice(0, 4);
  const reasons = [
    matched.length ? `keywords ${matched.map((m) => `"${m}"`).join(", ")} indicate ${category.replace("_", " ")}` : "no strong category keywords",
    crit.length ? `"${crit[0]}" suggests broad or security impact` : high.length ? `"${high[0]}" suggests the user is blocked` : low.length ? `"${low[0]}" suggests a non-urgent request` : "no urgency signals, defaulting to medium",
  ];
  return { category, priority, confidence: Math.round(confidence * 100) / 100, rationale: `Heuristic match: ${reasons.join("; ")}.` };
}

/** Pulls ordered steps out of a KB article's Markdown: numbered items first, then bullets. */
/** Shortens text at a word boundary so step titles never end mid-word. */
export function clipWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}

export function extractSteps(article: KbArticle, max = 6): { title: string; detail: string }[] {
  const lines = article.body.split("\n");
  const out: { title: string; detail: string }[] = [];
  let section = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("## ")) section = line.slice(3);
    const m = line.match(/^(\d+)\.\s+(.*)$/) ?? line.match(/^-\s+(.*)$/);
    if (!m) continue;
    const text = (m[2] ?? m[1])!.replace(/\*\*/g, "");
    if (text.length < 12) continue;
    let [head = text, ...rest] = text.split(/\s+[—–-]\s+|:\s+/);
    if (!rest.length) {
      // No explicit "title — detail" split: use the first sentence as the title, the remainder as detail.
      const sentence = head.match(/^(.{12,}?[.!?])\s+(.+)$/);
      if (sentence) [head, rest] = [sentence[1]!, [sentence[2]!]];
    }
    out.push({ title: clipWords(head, 90), detail: rest.length ? rest.join(" — ") : section ? `From "${section}".` : "" });
    if (out.length >= max) break;
  }
  return out;
}

export const WORKFLOW_HINTS: Array<{ key: string; patterns: RegExp }> = [
  { key: "employee-onboarding", patterns: /\b(new (hire|starter|employee)|onboard|starts? (on|next))\b/i },
  { key: "employee-offboarding", patterns: /\b(leaver|leaving|offboard|last day|terminat|departure)\b/i },
  { key: "account-lockout-resolution", patterns: /\b(locked out|lockout|account (is )?locked)\b/i },
  { key: "password-reset-request", patterns: /\b(forgot|reset).{0,20}password|password reset\b/i },
  { key: "software-installation-request", patterns: /\b(install|software request|need .{0,20}(app|software))\b/i },
  { key: "low-disk-space", patterns: /\b(disk (is )?(almost )?full|low disk|out of (disk )?space|c: (is )?full)\b/i },
];

export function suggestWorkflows(text: string): string[] {
  return WORKFLOW_HINTS.filter((h) => h.patterns.test(text)).map((h) => h.key);
}

export function keywordOverlap(query: string, article: KbArticle): number {
  const q = new Set(tokenize(query));
  const a = new Set(tokenize(`${article.title} ${article.tags.join(" ")} ${article.summary}`));
  let n = 0;
  for (const t of q) if (a.has(t)) n++;
  return q.size ? n / q.size : 0;
}
