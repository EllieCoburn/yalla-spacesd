import Link from "next/link";
import { fmtDate } from "@/lib/time";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Whole days from today to a local date. */
const daysUntil = (date: string, today: string) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);

/**
 * "Use your Yalla Wallet balance: $60 in promotional credit is set to expire in 60 days." Only promotional credit
 * with a real deadline is mentioned, by amount and exact date; the rest of the Wallet is said not to expire.
 * Different deadlines are listed separately, never added together.
 */
export function PromoExpiryNotice({ expiries, walletCents, today, link = true }: { expiries: { expiresOn: string; cents: number }[]; walletCents: number; today: string; link?: boolean }) {
  const live = expiries.filter((e) => e.cents > 0 && daysUntil(e.expiresOn, today) >= 0);
  if (!live.length) return null;
  const [first, ...rest] = live;
  const d = daysUntil(first.expiresOn, today);
  const when = d === 0 ? "expires today" : `is set to expire in ${d} ${d === 1 ? "day" : "days"}`;
  const promoTotal = live.reduce((s, e) => s + e.cents, 0);
  const steady = walletCents - promoTotal;
  return (
    <div role="status" className="border border-oxblood/30 bg-oxblood/[0.04] p-5 text-[0.92rem]">
      <p className="font-medium text-oxblood">
        Use your Yalla Wallet balance: {usd(first.cents)} in promotional credit {when}.
      </p>
      <p className="mt-1 text-ink-soft">
        It expires at the end of {fmtDate(first.expiresOn, "EEEE, MMMM d, yyyy")} (Pacific time) unless your Yalla Wallet is used on a Camp Yalla or Yalla Happenings booking before then. Each time you use it,
        the date moves to 24 months later.
      </p>
      {rest.length ? (
        <ul className="mt-2 list-disc pl-5 text-ink-soft">
          {rest.map((e) => (
            <li key={e.expiresOn}>
              {usd(e.cents)} expires {fmtDate(e.expiresOn, "MMMM d, yyyy")}
            </li>
          ))}
        </ul>
      ) : null}
      {steady > 0 ? <p className="mt-2 text-ink-soft">The rest of your Yalla Wallet ({usd(steady)}) isn’t promotional credit and doesn’t expire.</p> : null}
      {link ? (
        <Link href="/book" className="mt-3 inline-block text-blue underline underline-offset-4">
          Book Camp Yalla or a Yalla Happening
        </Link>
      ) : null}
    </div>
  );
}
