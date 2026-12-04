"use client";

/** The Yalla Circle support centre: search every question, or browse by topic. Answers are rendered on the server. */
import { useMemo, useState, type ReactNode } from "react";
import { FaqAccordion } from "@/components/faq/FaqAccordion";

export type CircleFaqItem = { id: string; question: string; text: string; group: string; body: ReactNode };

export function CircleFaq({ groups, items }: { groups: { key: string; label: string }[]; items: CircleFaqItem[] }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("all");
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((f) => (group === "all" || f.group === group || words.length > 0) && words.every((w) => `${f.question} ${f.text}`.toLowerCase().includes(w)));
  }, [q, group, items]);
  const present = groups.filter((g) => items.some((f) => f.group === g.key));

  return (
    <div>
      <label className="relative block max-w-xl">
        <span className="sr-only">Search Yalla Circle questions</span>
        <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 left-5 h-4 w-4 -translate-y-1/2 text-ink-soft" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="8.5" cy="8.5" r="6" />
          <path d="M13 13l5 5" />
        </svg>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search: siblings, cancel, weekends, rollover…"
          className="h-14 w-full rounded-full border border-ink/20 bg-paper pr-5 pl-12 text-[1rem] placeholder:text-ink-soft/70 focus:border-ink"
        />
      </label>

      {!q ? (
        <div role="tablist" aria-label="Topics" className="no-scrollbar -mx-5 mt-8 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0">
          {[{ key: "all", label: "All topics" }, ...present].map((g) => (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={group === g.key}
              onClick={() => setGroup(g.key)}
              className={`h-10 shrink-0 rounded-full border px-4 text-[0.84rem] transition-colors ${group === g.key ? "border-ink bg-ink text-chalk" : "border-ink/20 hover:border-ink"}`}
            >
              {g.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-8 text-[0.9rem] text-ink-soft" aria-live="polite">
          {shown.length ? `${shown.length} ${shown.length === 1 ? "answer" : "answers"} for “${q}”` : `Nothing matches “${q}” yet.`}
        </p>
      )}

      <div className="mt-8">
        {group === "all" && !q ? (
          present.map((g) => {
            const list = shown.filter((f) => f.group === g.key);
            return list.length ? (
              <section key={g.key} className="mb-12" aria-labelledby={`circle-faq-${g.key}`}>
                <h3 id={`circle-faq-${g.key}`} className="eyebrow mb-3 text-[0.62rem] text-blue">
                  {g.label}
                </h3>
                <FaqAccordion size="md" items={list.map((f) => ({ id: f.id, question: f.question, body: f.body }))} />
              </section>
            ) : null;
          })
        ) : shown.length ? (
          <FaqAccordion size="md" items={shown.map((f) => ({ id: f.id, question: f.question, body: f.body }))} />
        ) : (
          <p className="text-ink-soft">
            Try another word, or write to us at{" "}
            <a href="mailto:membership@yallaspacesd.com" className="text-ink underline underline-offset-4">
              membership@yallaspacesd.com
            </a>
            .
          </p>
        )}
      </div>
    </div>
  );
}
