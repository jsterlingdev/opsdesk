import "server-only";
import { z } from "zod";
import type { kbArticleSchema, kbArticleUpdateSchema } from "@/lib/schemas";
import { slugify } from "@/lib/format";
import type { KbArticle } from "@/lib/types";
import { nowOf, type ServiceContext } from "@/server/context";
import { notFound } from "@/server/http/errors";
import { bm25Rank } from "@/server/text/similarity";
import { audit } from "./audit";

export async function listArticles(ctx: ServiceContext, q: { q?: string; category?: string; tag?: string }) {
  let rows = await ctx.store.kbArticles.list({
    where: q.category ? { category: q.category } : undefined,
    orderBy: [{ field: "updatedAt", dir: "desc" }],
    limit: 1000,
  });
  if (q.tag) rows = rows.filter((a) => a.tags.includes(q.tag!));
  if (q.q) {
    const ranked = searchArticles(rows, q.q, rows.length);
    return ranked.map((r) => r.article);
  }
  return rows;
}

export function articleDocs(articles: KbArticle[]) {
  return articles.map((a) => ({
    id: a.id,
    fields: [
      { text: a.title, weight: 3 },
      { text: a.tags.join(" "), weight: 3 },
      { text: a.summary, weight: 2 },
      { text: a.body, weight: 1 },
    ],
  }));
}

export function searchArticles(articles: KbArticle[], query: string, k = 5) {
  const byId = new Map(articles.map((a) => [a.id, a]));
  return bm25Rank(query, articleDocs(articles))
    .slice(0, k)
    .map((r) => ({ article: byId.get(r.id)!, score: r.score }));
}

export async function retrieveArticles(ctx: ServiceContext, query: string, k = 4) {
  const all = await ctx.store.kbArticles.list({ limit: 1000 });
  return searchArticles(all, query, k);
}

export async function getArticle(ctx: ServiceContext, idOrSlug: string) {
  const isUuid = z.uuid().safeParse(idOrSlug).success;
  const a = isUuid ? await ctx.store.kbArticles.get(idOrSlug) : await ctx.store.kbArticles.findOne({ slug: idOrSlug });
  if (!a) throw notFound("Article");
  return a;
}

async function uniqueSlug(ctx: ServiceContext, title: string, excludeId?: string) {
  const base = slugify(title) || "article";
  let slug = base;
  for (let i = 2; ; i++) {
    const existing = await ctx.store.kbArticles.findOne({ slug });
    if (!existing || existing.id === excludeId) return slug;
    slug = `${base}-${i}`;
  }
}

export async function createArticle(ctx: ServiceContext, input: z.infer<typeof kbArticleSchema>) {
  const now = nowOf(ctx).toISOString();
  const article = await ctx.store.kbArticles.insert({
    ...input,
    tags: [...new Set(input.tags.map((t) => t.toLowerCase()))],
    slug: await uniqueSlug(ctx, input.title),
    authorId: ctx.actor.id,
    createdAt: now,
    updatedAt: now,
  });
  await audit(ctx, "kb.create", "kb_article", article.id, { title: article.title });
  return article;
}

export async function updateArticle(ctx: ServiceContext, id: string, patch: z.infer<typeof kbArticleUpdateSchema>) {
  const current = await ctx.store.kbArticles.get(id);
  if (!current) throw notFound("Article");
  const next: Partial<KbArticle> = { ...patch, updatedAt: nowOf(ctx).toISOString() };
  if (patch.tags) next.tags = [...new Set(patch.tags.map((t) => t.toLowerCase()))];
  if (patch.title && patch.title !== current.title) next.slug = await uniqueSlug(ctx, patch.title, id);
  const updated = await ctx.store.kbArticles.update(id, next);
  await audit(ctx, "kb.update", "kb_article", id, { fields: Object.keys(patch) });
  return updated;
}

export async function deleteArticle(ctx: ServiceContext, id: string) {
  const current = await ctx.store.kbArticles.get(id);
  if (!current) throw notFound("Article");
  await ctx.store.ticketKbLinks.deleteWhere({ articleId: id });
  await ctx.store.kbArticles.delete(id);
  await audit(ctx, "kb.delete", "kb_article", id, { title: current.title });
}

export async function articlesLinkedTo(ctx: ServiceContext, articleId: string) {
  const links = await ctx.store.ticketKbLinks.list({ where: { articleId } });
  if (!links.length) return [];
  return ctx.store.tickets.list({ where: { id: { in: links.map((l) => l.ticketId) } }, orderBy: [{ field: "createdAt", dir: "desc" }], limit: 20 });
}
