import type { Metadata } from "next";
import Link from "next/link";
import { Markdown } from "@/components/markdown";
import { StatusBadge } from "@/components/status";
import { Badge, ButtonLink, Card, CardHeader, DescriptionList, PageHeader } from "@/components/ui/primitives";
import { formatDate, ticketRef } from "@/lib/format";
import { requirePageUser } from "@/server/auth/page";
import { orNotFound } from "@/server/page-helpers";
import { articlesLinkedTo, getArticle } from "@/server/services/kb";
import { DeleteArticleButton } from "./delete-button";

export const metadata: Metadata = { title: "Article" };

export default async function ArticlePage({ params }: PageProps<"/kb/[slug]">) {
  const { slug } = await params;
  const { ctx, can } = await requirePageUser();
  const article = await orNotFound(() => getArticle(ctx, decodeURIComponent(slug)));
  const [linked, author] = await Promise.all([articlesLinkedTo(ctx, article.id), article.authorId ? ctx.store.profiles.get(article.authorId) : Promise.resolve(null)]);

  return (
    <>
      <PageHeader
        breadcrumb={<><Link href="/kb" className="hover:text-fg">Knowledge base</Link> / {article.category}</>}
        title={article.title}
        description={article.summary}
        actions={
          <>
            {can("kb.write") ? <ButtonLink href={`/kb/${article.slug}/edit`}>Edit</ButtonLink> : null}
            {can("kb.delete") ? <DeleteArticleButton id={article.id} title={article.title} /> : null}
          </>
        }
      />
      <div className="grid gap-3 xl:grid-cols-[1fr_300px]">
        <Card className="min-w-0 px-5 py-4">
          <Markdown source={article.body} />
        </Card>
        <div className="flex flex-col gap-3">
          <Card>
            <CardHeader title="Details" />
            <div className="p-4">
              <DescriptionList
                items={[
                  ["Category", article.category],
                  ["Author", author?.fullName ?? "—"],
                  ["Created", formatDate(article.createdAt)],
                  ["Updated", formatDate(article.updatedAt)],
                ]}
              />
              <div className="mt-3 flex flex-wrap gap-1">
                {article.tags.map((t) => (
                  <Link key={t} href={`/kb?q=${encodeURIComponent(t)}`}>
                    <Badge>{t}</Badge>
                  </Link>
                ))}
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="Linked tickets" description={`${linked.length} ticket${linked.length === 1 ? "" : "s"} used this article`} />
            {linked.length ? (
              <ul>
                {linked.slice(0, 10).map((t) => (
                  <li key={t.id} className="border-b border-line last:border-0">
                    <Link href={`/tickets/${t.id}`} className="flex items-center gap-2 px-4 py-2 text-[13px] hover:bg-surface-2">
                      <span className="font-mono text-xs text-muted">{ticketRef(t.number)}</span>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      <StatusBadge status={t.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-xs text-muted">Not linked to any tickets yet.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
