import "server-only";
/**
 * The Yalla Circle questions, for the landing page's short list and the full /circle/questions page: the starting
 * entries (content/circle-faq.ts) with staff edits from Admin → FAQs laid over them. Drafts never show.
 */
import { FaqAnswer } from "@/components/faq/FaqAnswer";
import { CIRCLE_FAQ_GROUPS, CIRCLE_FAQS } from "@/content/circle-faq";
import { allFaqs } from "@/lib/faq";
import type { CircleFaqItem } from "./CircleFaq";

export async function circleFaqData() {
  const groupOf = new Map(CIRCLE_FAQS.map((f) => [f.id, f.group]));
  const published = (await allFaqs()).filter((f) => f.status === "published" && (f.category === "play-pass" || f.alsoIn?.includes("play-pass")));
  const toItem = (f: (typeof published)[number]): CircleFaqItem => ({
    id: f.id,
    question: f.question,
    text: f.answer.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, ""),
    group: groupOf.get(f.id) ?? "getting-started",
    body: <FaqAnswer faq={f} />,
  });
  const items = [...published].sort((a, b) => a.order - b.order).map(toItem);
  // The questions families ask before joining, answered on the Circle page itself (Admin → FAQs → "Yalla Circle page" positions).
  const top = published
    .filter((f) => f.pages?.["play-pass"] != null)
    .sort((a, b) => a.pages!["play-pass"]! - b.pages!["play-pass"]!)
    .slice(0, 13)
    .map(toItem);
  const groups = CIRCLE_FAQ_GROUPS.filter((g) => items.some((f) => f.group === g.key));
  return { items, top, groups };
}
