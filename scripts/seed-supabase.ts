/**
 * Seeds a Supabase project with the same synthetic demo data the in-memory mode uses.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… SEED_DEMO_PASSWORD=… npm run seed:supabase
 *
 * Creates five auth users (admin, technician, viewer and two extra technicians) with SEED_DEMO_PASSWORD,
 * then inserts tickets, assets, KB articles, workflows and history. Run once against an empty database.
 */
import { createClient } from "@supabase/supabase-js";
import { buildSeedData } from "../src/server/data/seed/seed";
import { rowToDb } from "../src/server/data/supabase-store";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.SEED_DEMO_PASSWORD;

if (!url || !key || !password || password.length < 12) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SEED_DEMO_PASSWORD (12+ characters).");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const { count } = await supabase.from("tickets").select("id", { count: "exact", head: true });
  if (count) {
    console.error(`Database already has ${count} tickets. Seed only an empty project.`);
    process.exit(1);
  }

  const seed = buildSeedData();
  const idMap = new Map<string, string>();

  for (const p of seed.profiles) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: p.email,
      password: password!,
      email_confirm: true,
      user_metadata: { full_name: p.fullName },
    });
    if (error || !data.user) throw new Error(`Creating ${p.email}: ${error?.message}`);
    idMap.set(p.id, data.user.id);
    console.log(`created ${p.role.padEnd(10)} ${p.email}`);
  }

  // Swap seed profile ids for the real auth user ids everywhere they appear.
  let json = JSON.stringify(seed);
  for (const [from, to] of idMap) json = json.split(from).join(to);
  const data = JSON.parse(json) as typeof seed;

  for (const p of data.profiles) {
    const { error } = await supabase.from("profiles").update({ role: p.role, title: p.title, full_name: p.fullName }).eq("id", p.id);
    if (error) throw new Error(`profile ${p.email}: ${error.message}`);
  }

  const insert = async (table: string, rows: object[]) => {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r) => rowToDb(r as Record<string, unknown>));
      const { error } = await supabase.from(table).insert(chunk);
      if (error) throw new Error(`${table}: ${error.message}`);
    }
    console.log(`inserted ${String(rows.length).padStart(4)} ${table}`);
  };

  await insert("assets", data.assets);
  await insert("kb_articles", data.kbArticles);
  await insert("tickets", data.tickets);
  await insert("ticket_comments", data.ticketComments);
  await insert("ticket_events", data.ticketEvents);
  await insert("ticket_kb_links", data.ticketKbLinks);
  await insert("asset_software", data.assetSoftware);
  await insert("maintenance_records", data.maintenance);
  await insert("diagnostic_reports", data.diagnostics);
  await insert("alerts", data.alerts);
  await insert("workflows", data.workflows);
  await insert("workflow_runs", data.workflowRuns);
  await insert("workflow_run_logs", data.workflowRunLogs);
  await insert("notifications", data.notifications);
  await insert("audit_log", data.auditLog);

  const maxNumber = Math.max(...data.tickets.map((t) => t.number));
  const { error } = await supabase.rpc("set_ticket_sequence", { value: maxNumber });
  if (error) console.warn(`Could not advance ticket_number_seq (${error.message}); run: select setval('ticket_number_seq', ${maxNumber});`);
  console.log("Done. Sign in with any seeded email and SEED_DEMO_PASSWORD.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
