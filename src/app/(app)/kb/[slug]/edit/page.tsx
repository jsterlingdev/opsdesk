import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { orNotFound } from "@/server/page-helpers";
import { getArticle } from "@/server/services/kb";
import { ArticleEditor } from "../../article-editor";

export const metadata: Metadata = { title: "Edit article" };

export default async function EditArticlePage({ params }: PageProps<"/kb/[slug]/edit">) {
  const { slug } = await params;
  const { ctx, can } = await requirePageUser();
  if (!can("kb.write")) return <NoAccess what="the article editor" />;
  const [article, all] = await Promise.all([orNotFound(() => getArticle(ctx, decodeURIComponent(slug))), ctx.store.kbArticles.list({ limit: 1000 })]);
  return (
    <>
      <PageHeader title="Edit article" breadcrumb={<><Link href="/kb" className="hover:text-fg">Knowledge base</Link> / <Link href={`/kb/${article.slug}`} className="hover:text-fg">{article.title}</Link></>} />
      <ArticleEditor initial={article} categories={[...new Set(all.map((a) => a.category))].sort()} />
    </>
  );
}
