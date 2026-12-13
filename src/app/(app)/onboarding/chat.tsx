"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Send } from "lucide-react";
import clsx from "clsx";
import { buttonClass } from "@/components/ui";

interface Msg {
  role: "user" | "assistant";
  content: string;
  at: number;
}

export function Chat({ initialMessages, initialPct, initialGaps }: { initialMessages: Msg[]; initialPct: number; initialGaps: string[] }) {
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [pct, setPct] = useState(initialPct);
  const [gaps, setGaps] = useState(initialGaps);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  async function send(t: string | null) {
    setBusy(true);
    setError(null);
    if (t) setMessages((m) => [...m, { role: "user", content: t, at: Date.now() }]);
    try {
      const res = await fetch("/api/onboarding/message", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) });
      const j = (await res.json()) as { error?: string; messages?: Msg[]; pct?: number; gaps?: string[] };
      if (!res.ok || !j.messages) throw new Error(j.error ?? "Request failed");
      setMessages(j.messages);
      setPct(j.pct ?? 0);
      setGaps(j.gaps ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
      if (t) setMessages((m) => m.slice(0, -1));
      if (t) setText(t);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!started.current && messages.length === 0) {
      started.current = true;
      void send(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), [messages, busy]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="flex h-[70dvh] flex-col rounded-2xl border border-line bg-surface/80">
        <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
          {messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={clsx("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed", m.role === "user" ? "ml-auto bg-accent/20 ring-1 ring-accent/30" : "bg-white/[0.05] ring-1 ring-white/10")}
            >
              {m.content}
            </motion.div>
          ))}
          {busy && <p className="text-sm text-muted">Your marketing manager is thinking…</p>}
          <div ref={endRef} />
        </div>
        {error && (
          <p role="alert" className="mx-5 mb-3 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
        <form
          className="flex gap-3 border-t border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const t = text.trim();
            if (!t || busy) return;
            setText("");
            void send(t);
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
            placeholder="Type your answer…"
            aria-label="Your answer"
            className="min-w-0 flex-1 rounded-xl border border-line bg-bg px-4 py-2.5 text-sm outline-none transition focus:border-accent"
          />
          <button disabled={busy || !text.trim()} className={buttonClass()} aria-label="Send">
            <Send className="size-4" aria-hidden />
          </button>
        </form>
      </div>

      <aside className="space-y-4">
        <div className="rounded-2xl border border-line bg-surface/80 p-5">
          <p className="text-xs uppercase tracking-wider text-muted">Business understanding</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{pct}%</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-all" style={{ width: `${pct}%` }} />
          </div>
          {gaps.length > 0 ? (
            <>
              <p className="mt-4 text-xs text-muted">Still needed</p>
              <ul className="mt-1.5 space-y-1 text-sm">
                {gaps.map((g) => (
                  <li key={g} className="text-muted">
                    · {g}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-4 text-sm text-good">Everything required is captured.</p>
          )}
        </div>
        <Link href="/knowledge" className={buttonClass("ghost") + " w-full"}>
          Review and edit knowledge base
        </Link>
      </aside>
    </div>
  );
}
