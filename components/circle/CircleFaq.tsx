"use client";

/**
 * The Yalla Circle help centre (/circle/questions): search every answer, or pick a topic. Only one topic's questions
 * show at a time, so the page never becomes a wall of questions. Answers are rendered on the server.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FaqAccordion } from "@/components/faq/FaqAccordion";

export type CircleFaqItem = { id: string; question: string; text: string; group: string; body: ReactNode };

export function CircleFaq({ groups, items, initialTopic, initialQuery = "", openId }: { groups: { key: string; label: string }[]; items: CircleFaqItem[]; initialTopic?: string; initialQuery?: string; openId?: string | null }) {
  const [q, setQ] = useState(initialQuery);
  const [topic, setTopic] = useState(groups.some((g) => g.key === initialTopic) ? initialTopic! : groups[0]?.key);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const results = useMemo(() => (words.length ? items.filter((f) => words.every((w) => `${f.question} ${f.text}`.toLowerCase().includes(w))) : []), [items, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = words.length ? results : items.filter((f) => f.group === topic);
  const current = groups.find((g) => g.key === topic);

  // Keep the address in step, so a topic or search can be shared or bookmarked.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (words.length) url.searchParams.set("q", q);
      else url.searchParams.delete("q");
      url.searchParams.set("topic", topic ?? "");
      window.history.replaceState(null, "", url);
    } catch {
      /* the page works without it */
    }
  }, [topic, q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
      {/* Topics */}
      <nav aria-label="Topics" className="min-w-0 lg:col-span-4">
        <label className="relative block">
          <span className="sr-only">Search Yalla Circle questions</span>
          <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 left-5 h-4 w-4 -translate-y-1/2 text-ink-soft" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="8.5" cy="8.5" r="6" />
            <path d="M13 13l5 5" />
          </svg>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search questions"
            className="h-13 w-full rounded-full border border-ink/20 bg-paper py-3.5 pr-5 pl-12 text-[0.98rem] placeholder:text-ink-soft/70 focus:border-ink"
          />
        </label>
        <ul className="no-scrollbar -mx-5 mt-6 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:mt-8 lg:block lg:space-y-1 lg:overflow-visible lg:px-0">
          {groups.map((g) => {
            const on = !words.length && g.key === topic;
            const n = items.filter((f) => f.group === g.key).length;
            return (
              <li key={g.key} className="shrink-0">
                <button
                  type="button"
                  aria-current={on ? "true" : undefined}
                  onClick={() => {
                    setQ("");
                    setTopic(g.key);
                  }}
                  className={`flex w-full items-center justify-between gap-4 rounded-full border px-4 py-2 text-left text-[0.86rem] transition-colors lg:rounded-none lg:border-0 lg:border-l-2 lg:px-4 lg:py-2.5 lg:text-[0.95rem] ${
                    on ? "border-ink bg-ink text-chalk lg:border-blue lg:bg-transparent lg:text-ink" : "border-ink/20 text-ink-soft hover:text-ink lg:border-transparent"
                  }`}
                >
                  {g.label}
                  <span className={`hidden text-[0.75rem] tabular-nums lg:inline ${on ? "text-blue" : "text-ink-soft/70"}`}>{n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Answers */}
      <div className="min-w-0 lg:col-span-8" aria-live="polite">
        <p className="eyebrow text-[0.62rem] text-blue">{words.length ? `${results.length} ${results.length === 1 ? "answer" : "answers"} for “${q}”` : current?.label}</p>
        <div className="mt-4">
          {list.length ? (
            <FaqAccordion key={words.length ? "search" : topic} size="md" openId={openId} items={list.map((f) => ({ id: f.id, question: f.question, body: f.body }))} />
          ) : (
            <p className="border-t border-line pt-6 text-ink-soft">
              Nothing matches that yet. Try another word, or write to{" "}
              <a href="mailto:membership@yallaspacesd.com" className="text-ink underline underline-offset-4">
                membership@yallaspacesd.com
              </a>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
