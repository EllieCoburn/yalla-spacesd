/**
 * A sent message as the designed email its recipient got, rebuilt from the saved subject and wording. Staff without
 * billing access see amounts hidden, as everywhere else in Admin.
 */
import { DEFAULT_TEMPLATES, type TemplateKey } from "@/lib/notify";
import { assetBase, emailHtml } from "@/lib/notify/html";

type Sent = { templateKey: string | null; subject: string; body: string };

export const hideAmounts = (t: string) => t.replace(/[−-]?\$\s?\d[\d,]*(?:\.\d{1,2})?/g, "$•••");

export function sentEmailHtml(m: Sent, opts: { seeMoney: boolean }) {
  const show = (t: string) => (opts.seeMoney ? t : hideAmounts(t));
  const def = m.templateKey ? DEFAULT_TEMPLATES[m.templateKey as TemplateKey] : undefined;
  const html = emailHtml({ key: m.templateKey ?? "custom", subject: show(m.subject), body: show(m.body), audience: def?.audience ?? "family" });
  // Viewed inside Admin, the email's images come from this site (the same files), as Admin's security policy allows.
  // Its web fonts aren't loaded here (they fall back to similar ones, as in many email apps).
  return html
    .split(`${assetBase()}/email/`)
    .join("/email/")
    .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/g, "");
}
