import type { ReactNode } from "react";

/**
 * A sent email, shown in place as the family saw it. The email is rendered into a sandboxed frame (no scripts,
 * links don't navigate the admin page), with a link to open it on its own.
 */
export function SentEmail({ id, html, title }: { id: string; html: string; title: string }) {
  return (
    <div className="mt-3">
      <iframe title={title} srcDoc={html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-[36rem] w-full rounded-lg border border-ink/10 bg-[#f7f5ef]" />
      <a href={`/admin/communications/messages/${id}/email`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[0.78rem] text-blue hover:underline">
        Open in a new tab
      </a>
    </div>
  );
}

/** A message row that expands to show the email. */
export function ExpandableMessage({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">{summary}</div>
        <svg viewBox="0 0 12 12" aria-hidden className="mt-1.5 h-3 w-3 shrink-0 text-ink-soft transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M2 4.5l4 4 4-4" />
        </svg>
      </summary>
      {children}
    </details>
  );
}
