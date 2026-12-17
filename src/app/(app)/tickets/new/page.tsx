import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { NewTicketForm } from "./new-ticket-form";

export const metadata: Metadata = { title: "New ticket" };

export default async function NewTicketPage() {
  const { ctx, can } = await requirePageUser();
  if (!can("ticket.write")) return <NoAccess what="ticket creation" />;
  const [assets, staff] = await Promise.all([
    ctx.store.assets.list({ where: { status: "active" }, orderBy: [{ field: "name", dir: "asc" }], limit: 2000 }),
    ctx.store.profiles.list({ where: { role: { in: ["technician", "admin"] } }, orderBy: [{ field: "fullName", dir: "asc" }] }),
  ]);
  return (
    <>
      <PageHeader title="New ticket" breadcrumb={<Link href="/tickets" className="hover:text-fg">Tickets</Link>} description="Leave category and priority empty to let AI triage suggest them. You can change them afterwards." />
      <NewTicketForm
        assets={assets.map((a) => ({ id: a.id, name: a.name, owner: a.ownerName, ownerEmail: a.ownerEmail }))}
        staff={staff.map((s) => ({ id: s.id, name: s.fullName }))}
      />
    </>
  );
}
