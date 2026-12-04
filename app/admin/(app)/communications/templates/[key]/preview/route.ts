import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DEFAULT_TEMPLATES, render, SAMPLE_VARIABLES, TEMPLATE_VARIABLES, templateFor, type TemplateKey } from "@/lib/notify";
import { emailHtml } from "@/lib/notify/html";
import { circleWelcomeHtml, type CircleWelcomeVars } from "@/lib/notify/circle-welcome";

/** The designed email for a template, filled with sample details, exactly as families will see it. */
export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  await requirePermission("communications.view");
  const { key } = await params;
  if (!(key in DEFAULT_TEMPLATES)) return new Response("Not found", { status: 404 });
  const t = await templateFor(getDb(), key as TemplateKey);
  const samples: Record<string, string> = Object.fromEntries(TEMPLATE_VARIABLES[key as TemplateKey].map((v) => [v, SAMPLE_VARIABLES[v] ?? v]));
  if (key.endsWith("_received") || key === "staff_new_enquiry")
    Object.assign(samples, { name: key === "staff_new_enquiry" ? "Jordan Rivera" : "Jordan", kind: "tour request", kind_label: "Tour request" });
  if (key === "staff_family_joined") samples.details = "Parent: Jordan Smith\nEmail: jordan@example.com\nChild 1: Ava, born Mar 14, 2024\nChild 2: Leo, born Jul 2, 2025";
  if (key === "family_welcome") samples.guardian_first_name = "Jordan";
  const subject = render(t.subject, samples);
  // The Circle welcome has its own design; the template's text is its plain-text version.
  const html =
    key === "playpass_welcome"
      ? circleWelcomeHtml({ ...(SAMPLE_VARIABLES as unknown as CircleWelcomeVars), ...samples, plan: "Circle 500", amount: "$451.61", added: "$496.77", balance: "$496.77", monthly_price: "$500", monthly_allocation: "$550", next_renewal: "Friday, January 1" } as CircleWelcomeVars, subject)
      : emailHtml({ key, subject, body: render(t.body, samples), audience: t.audience });
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
