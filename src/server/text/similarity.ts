const STOPWORDS = new Set(
  "a an and are as at be but by can cant could did do does dont for from had has have i im in is it its ive me my no not of on or our please since so that the then there this to too was we were what when where which while will with would you your yet just get got any all also again after before about into out up down very still".split(
    " ",
  ),
);

/** Lowercase word tokens with light stemming; keeps error codes like 0x80070002 and aadsts50126 intact. */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9._-]*[a-z0-9]|[a-z0-9]/g) ?? [])
    .map((t) => t.replace(/[._-]+$/g, ""))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

function stem(t: string): string {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 4 && t.endsWith("es")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

function termFreq(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
}

/** Cosine similarity over term-frequency vectors, weighted by IDF from the given corpus when provided. */
export function cosineSimilarity(a: string, b: string, idf?: Map<string, number>): number {
  const ta = termFreq(tokenize(a));
  const tb = termFreq(tokenize(b));
  if (!ta.size || !tb.size) return 0;
  const w = (t: string) => idf?.get(t) ?? 1;
  let dot = 0;
  for (const [t, ca] of ta) {
    const cb = tb.get(t);
    if (cb) dot += ca * w(t) * cb * w(t);
  }
  const norm = (m: Map<string, number>) => Math.sqrt([...m].reduce((s, [t, c]) => s + (c * w(t)) ** 2, 0));
  return dot / (norm(ta) * norm(tb));
}

export function buildIdf(docs: string[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(tokenize(d))) df.set(t, (df.get(t) ?? 0) + 1);
  const n = docs.length || 1;
  const idf = new Map<string, number>();
  for (const [t, c] of df) idf.set(t, Math.log(1 + n / c));
  return idf;
}

export interface Bm25Doc {
  id: string;
  fields: { text: string; weight: number }[];
}

/** Okapi BM25 with per-field weights (title and tags count more than body). */
export function bm25Rank(query: string, docs: Bm25Doc[], k1 = 1.2, b = 0.75): { id: string; score: number }[] {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !docs.length) return [];
  const docTf = docs.map((d) => {
    const tf = new Map<string, number>();
    let len = 0;
    for (const f of d.fields) {
      for (const t of tokenize(f.text)) {
        tf.set(t, (tf.get(t) ?? 0) + f.weight);
        len += f.weight;
      }
    }
    return { id: d.id, tf, len };
  });
  const avgLen = docTf.reduce((s, d) => s + d.len, 0) / docTf.length;
  const N = docTf.length;
  const df = new Map<string, number>();
  for (const t of q) df.set(t, docTf.filter((d) => d.tf.has(t)).length);
  return docTf
    .map((d) => {
      let score = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const n = df.get(t)!;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avgLen)));
      }
      return { id: d.id, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score);
}
