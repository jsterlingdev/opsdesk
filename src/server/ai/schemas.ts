import "server-only";
import { z } from "zod";
import { TICKET_CATEGORIES, TICKET_PRIORITIES } from "@/lib/types";

/**
 * Wire schemas sent to providers as structured-output formats. They avoid numeric/length
 * constraints that strict JSON-schema modes reject; bounds are enforced afterwards in `normalize*`.
 */
export const classifyOutput = z.object({
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  confidence: z.number(),
  rationale: z.string(),
});
export type ClassifyOutput = z.infer<typeof classifyOutput>;

export const summarizeOutput = z.object({
  summary: z.string(),
  keyFacts: z.array(z.string()),
  nextAction: z.string(),
});
export type SummarizeOutput = z.infer<typeof summarizeOutput>;

const confidenceLevel = z.enum(["low", "medium", "high"]);

export const troubleshootOutput = z.object({
  likelyCause: z.string(),
  steps: z.array(z.object({ title: z.string(), detail: z.string() })),
  citations: z.array(z.string()),
  confidence: confidenceLevel,
  uncertainty: z.string(),
});
export type TroubleshootOutput = z.infer<typeof troubleshootOutput>;

export const draftReplyOutput = z.object({
  body: z.string(),
});
export type DraftReplyOutput = z.infer<typeof draftReplyOutput>;

export const assistantOutput = z.object({
  answer: z.string(),
  steps: z.array(z.string()),
  citations: z.array(z.string()),
  confidence: confidenceLevel,
  uncertainty: z.string(),
  suggestedWorkflows: z.array(z.string()),
});
export type AssistantOutput = z.infer<typeof assistantOutput>;

export const weeklyReportOutput = z.object({
  headline: z.string(),
  highlights: z.array(z.string()),
  risks: z.array(z.string()),
  recommendations: z.array(z.string()),
});
export type WeeklyReportOutput = z.infer<typeof weeklyReportOutput>;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function normalizeClassify(o: ClassifyOutput): ClassifyOutput {
  return { ...o, confidence: Math.max(0, Math.min(1, Number.isFinite(o.confidence) ? o.confidence : 0.5)), rationale: clip(o.rationale, 500) };
}

export function normalizeAssistant(o: AssistantOutput): AssistantOutput {
  return {
    answer: clip(o.answer, 4000),
    steps: o.steps.slice(0, 10).map((s) => clip(s, 500)),
    citations: o.citations.slice(0, 6),
    confidence: o.confidence,
    uncertainty: clip(o.uncertainty, 600),
    suggestedWorkflows: o.suggestedWorkflows.slice(0, 3),
  };
}
