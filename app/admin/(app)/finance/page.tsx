import { FinanceApp } from "@/components/admin/finance/FinanceApp";
import { getDb } from "@/lib/db";
import { requireFinance } from "@/lib/finance/access";
import { loadFinData, loadFinHistory, recordForecastSnapshot } from "@/lib/finance/load";

export const metadata = { title: "Finance" };
export const dynamic = "force-dynamic";

export default async function FinancePage() {
  // Only people an owner has turned Finance on for (Settings → Staff & roles); checked on the server.
  const staff = await requireFinance();
  const db = getDb();
  const data = await loadFinData(db);
  try {
    // Keeps a daily record of projected month-end cash, to show how the forecast moves over time.
    await recordForecastSnapshot(db, data, "2027-12-31");
  } catch (e) {
    console.error("[finance snapshot]", (e as Error).message?.slice(0, 160));
  }
  const history = await loadFinHistory(db, data.today);
  return <FinanceApp initialData={data} initialHistory={history} staffName={staff.name} />;
}
