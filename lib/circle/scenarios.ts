/**
 * Turn an illustrative month (content/circle.ts) into priced lines with today's prices (lib/circle/catalog
 * PriceBook). Pure, for the browser. A service that isn't Circle-eligible right now is simply left out, so an example
 * never shows something a family couldn't actually book with their balance.
 */
import type { PriceBook } from "./catalog";
import type { Line } from "./calculator";
import { SERVICE_KIND, SERVICE_SLUG, type Scenario, type ScenarioItem } from "@/content/circle";

const LABEL: Record<ScenarioItem["service"], string> = {
  "flex-full": "Weekday full day",
  "flex-half": "Weekday half day",
  weekend: "Weekend Play",
  evening: "After Hours evening",
  immersive: "Immersive Play",
  camp: "Camp Yalla day",
};

/** The live price of one service for one child (Flex by the child's age group). */
export function servicePrice(book: PriceBook, item: ScenarioItem["service"], flexGroup: string): { cents: number; detail: string } | null {
  if (item === "flex-full" || item === "flex-half") {
    const g = book.flex?.find((x) => x.key === flexGroup);
    if (!g) return null;
    return { cents: item === "flex-full" ? g.fullCents : g.halfCents, detail: `Yalla Flex · ${g.label}, ${g.ageLabel}` };
  }
  const s = book.services.find((x) => x.slug === SERVICE_SLUG[item]);
  return s ? { cents: s.cents, detail: s.name } : null;
}

export function scenarioLines(sc: Scenario, tier: string, book: PriceBook): Line[] {
  const items = sc.byTier[tier] ?? [];
  const out: Line[] = [];
  items.forEach((it, i) => {
    const child = it.child ?? 0;
    const p = servicePrice(book, it.service, sc.children[child]?.group ?? "saplings");
    if (!p) return;
    out.push({
      key: `${sc.key}-${tier}-${i}`,
      label: LABEL[it.service],
      detail: sc.children.length > 1 ? `${sc.children[child].name} · ${p.detail}` : p.detail,
      unitCents: p.cents,
      qty: it.qty,
      kind: SERVICE_KIND[it.service],
      child,
    });
  });
  return out;
}

export { LABEL as SERVICE_LABEL };
