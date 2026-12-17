import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/ui/primitives";
import { requirePageUser } from "@/server/auth/page";
import { ArticleEditor } from "../article-editor";

export const metadata: Metadata = { title: "New article" };

export default async function NewArticlePage() {
  const { ctx, can } = await requirePageUser();
  if (!can("kb.write")) return <NoAccess what="the article editor" />;
  const all = await ctx.store.kbArticles.list({ limit: 1000 });
  return (
    <>
      <PageHeader title="New article" breadcrumb={<Link href="/kb" className="hover:text-fg">Knowledge base</Link>} />
      <ArticleEditor initial={null} categories={[...new Set(all.map((a) => a.category))].sort()} />
    </>
  );
}
