import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { formatDate } from "@/lib/format";
import { kbQuerySchema } from "@/lib/schemas";
import { requirePageUser } from "@/server/auth/page";
import { flatParams } from "@/server/page-helpers";
import { listArticles } from "@/server/services/kb";

export const metadata: Metadata = { title: "Knowledge base" };

export default async function KbPage({ searchParams }: PageProps<"/kb">) {
  const { ctx, can } = await requirePageUser();
  const params = flatParams(await searchParams);
  const q = kbQuerySchema.safeParse(params);
  const [articles, all] = await Promise.all([listArticles(ctx, q.success ? q.data : {}), ctx.store.kbArticles.list({ limit: 1000 })]);
  const categories = [...new Set(all.map((a) => a.category))].sort();

  return (
    <>
      <PageHeader
        title="Knowledge base"
        description={`${all.length} internal articles. Search is ranked with BM25 across title, tags, summary and body; the AI assistant cites these articles.`}
        actions={can("kb.write") ? <ButtonLink href="/kb/new" variant="primary">New article</ButtonLink> : null}
      />
      <Card className="mb-3 p-3">
        <FilterBar values={params} searchPlaceholder="Search articles, e.g. “outlook offline”" filters={[{ name: "category", label: "All categories", options: categories.map((c) => ({ value: c, label: c })) }]} />
      </Card>
      {articles.length ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {articles.map((a) => (
            <Card key={a.id} className="flex flex-col p-4 transition-colors hover:border-line-strong">
              <p className="text-[11px] font-medium tracking-wide text-muted uppercase">{a.category}</p>
              <Link href={`/kb/${a.slug}`} className="mt-1 text-[14px] leading-snug font-semibold hover:text-accent">
                {a.title}
              </Link>
              <p className="mt-1.5 line-clamp-3 flex-1 text-[13px] text-fg-2">{a.summary}</p>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                {a.tags.slice(0, 4).map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
                <span className="ml-auto text-[11px] text-muted">Updated {formatDate(a.updatedAt)}</span>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState icon={<BookOpen className="size-6" />} title="No articles found" description="Try different keywords. Search matches title, tags, summary and body." />
        </Card>
      )}
    </>
  );
}
