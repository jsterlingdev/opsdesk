"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

const Ctx = createContext<{ draft: string; setDraft: (s: string) => void } | null>(null);

/** Lets the AI panel hand a drafted reply to the comment box without auto-sending anything. */
export function ReplyDraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState("");
  return <Ctx.Provider value={{ draft, setDraft }}>{children}</Ctx.Provider>;
}

export function useReplyDraft() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useReplyDraft must be used inside ReplyDraftProvider");
  return v;
}
