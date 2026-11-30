"use client";
import Link from "next/link";
import { useTransition } from "react";
import { financeUndo } from "@/app/admin/(app)/finance/actions";
import { SmallButton, Tag, useFin } from "./kit";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });

export function History() {
  const { history, absorb, whatIf } = useFin();
  const [pending, start] = useTransition();
  const latest = history.changes.find((c) => !c.undoneAt);
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 px-5 py-3.5">
        <div>
          <h2 className="text-[0.95rem] font-semibold text-ink">Edit history</h2>
          <p className="text-[0.75rem] text-ink-soft">Every saved change, newest first. Undo reverses the latest one exactly; repeat to go further back.</p>
        </div>
        <SmallButton tone="primary" disabled={pending || !latest || !!whatIf} onClick={() => start(async () => void absorb(await financeUndo()))}>
          Undo latest
        </SmallButton>
      </div>
      {history.changes.length ? (
        <ol className="divide-y divide-ink/6">
          {history.changes.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2.5 text-[0.84rem] ${c.undoneAt ? "text-ink-soft" : ""}`}>
              <span className="w-40 shrink-0 text-[0.78rem] text-ink-soft">{when(c.at)}</span>
              <span className={`min-w-0 flex-1 ${c.undoneAt ? "line-through" : ""}`}>{c.summary}</span>
              <span className="text-[0.78rem] text-ink-soft">{c.actorName}</span>
              {c.undoneAt ? <Tag>Undone{c.undoneBy ? ` by ${c.undoneBy}` : ""}</Tag> : c.id === latest?.id ? <Tag tone="info">Latest</Tag> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-5 py-5 text-[0.84rem] text-ink-soft">No changes yet.</p>
      )}
      <p className="border-t border-ink/8 px-5 py-2.5 text-[0.75rem] text-ink-soft">
        Showing the latest 100. The full record (including who turned Finance on for whom) is in the{" "}
        <Link href="/admin/audit" className="text-blue hover:underline">
          audit log
        </Link>
        .
      </p>
    </section>
  );
}
