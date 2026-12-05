"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { OpsError } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { invoices } from "@/lib/db/schema";
import { mayViewStatus } from "@/lib/booking-access";
import { invoiceStatusPath } from "@/lib/links";
import { payInvoiceOnline } from "@/lib/ops/billing";
import { requestContext } from "../portal/session";

/**
 * "Try again" after leaving checkout without paying. Works from the private invoice link (no sign-in needed),
 * and goes straight back to checkout for whatever is still due.
 */
export async function retryInvoicePaymentAction(form: FormData) {
  const number = String(form.get("invoice") ?? "").slice(0, 60);
  const key = String(form.get("k") ?? "").slice(0, 200);
  const [inv] = await getDb().select({ id: invoices.id, familyId: invoices.familyId }).from(invoices).where(eq(invoices.number, number));
  if (!inv || !(await mayViewStatus("invoice", number, key, inv.familyId))) redirect(invoiceStatusPath(number));
  let to: string;
  try {
    const r = await payInvoiceOnline(getDb(), { type: "system", name: "Family (invoice link)" }, inv.id, (await requestContext()).baseUrl);
    to = r.url ?? invoiceStatusPath(number);
  } catch (e) {
    const msg = e instanceof OpsError ? e.message : "Something went wrong and nothing was charged. Please try again.";
    if (!(e instanceof OpsError)) console.error("[invoice retry failed]", (e as Error).message?.slice(0, 200));
    to = invoiceStatusPath(number, { cancelled: "1", error: msg });
  }
  redirect(to);
}
