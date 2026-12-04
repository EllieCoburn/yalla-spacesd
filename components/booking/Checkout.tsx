"use client";

import { AttendanceTag } from "@/components/site/AttendanceTag";
import { attendanceOf } from "@/lib/programs/attendance";
import type { CheckoutWallet } from "@/lib/circle/checkout-wallet";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ineligibleReason } from "@/lib/booking/balance-eligibility";
import {
  agreementsAction,
  checkCouponAction,
  portalEmailCheckAction,
  submitBookingAction,
} from "@/app/(site)/book/actions";
import { Mark } from "@/components/brand/Mark";
import { AgreementFields } from "@/components/booking/AgreementFields";
import { CheckoutSignIn } from "@/components/booking/CheckoutSignIn";
import { validateAnswers, type Answers } from "@/lib/forms/fields";
import type { Agreement, PublicSession } from "@/lib/ops/public-booking";
import type { CouponPreview } from "@/lib/ops/coupons";
import { clearSavedCoupon, savedCoupon } from "@/lib/booking/saved-coupon";
import { ageInMonths, fmtDate, fmtTime } from "@/lib/time";
import { FLEX_SLUG } from "@/lib/booking/flex";
import { flexEligibility } from "@/lib/booking/flex-hold";
import { usd } from "./format";
import {
  FAMILY_RATE,
  familyRateKey,
  familyRateTotal,
} from "@/lib/booking/family-rate";
import { addonsFor, sessionAddonsCents } from "@/lib/booking/addons";

export type SavedChild = {
  id: string;
  firstName: string;
  lastName: string;
  preferredName: string | null;
  birthDate: string;
  /** Staff-set Yalla Flex cohort hold (lib/booking/flex-hold.ts). */
  flexHold?: string | null;
  /** "" = none known, text = details, null = not asked yet. */
  allergies?: string | null;
  medicalNotes?: string | null;
  /** Answers are on file even if this guardian can't see them: not asked again, never overwritten. */
  careOnFile?: boolean;
};
export type SignedInGuardian = {
  firstName: string;
  lastName: string;
  email: string;
  /** Phone on file; asked for at checkout when missing. */
  phone?: string | null;
};

/** At least 10 digits (the same rule the server checks). */
const phoneOk = (p: string) => {
  const n = p.replace(/\D/g, "").length;
  return n >= 10 && n <= 15;
};

type ChildDraft = {
  key: string;
  existingId: string | null;
  firstName: string;
  lastName: string;
  birthDate: string;
  flexHold?: string | null;
  /** Known allergies and medications, answered before payment ("no", or "yes" with details). */
  allergyAnswer: "" | "no" | "yes";
  allergies: string;
  medsAnswer: "" | "no" | "yes";
  medications: string;
  include: boolean;
  /** Allergies and medications are on file, hidden from this guardian: kept as they are. */
  careOnFile?: boolean;
};

const NO_CARE = { allergyAnswer: "" as const, allergies: "", medsAnswer: "" as const, medications: "" };
/** A saved child's answers on file, so families only confirm them. */
function careFromSaved(sc: SavedChild) {
  const a = sc.allergies ?? null;
  const m = sc.medicalNotes ?? null;
  // On file but not visible to this guardian: nothing to answer, and nothing is sent to change it.
  if (sc.careOnFile && a === null && m === null) return { allergyAnswer: "" as const, allergies: "", medsAnswer: "" as const, medications: "", careOnFile: true };
  return {
    allergyAnswer: a === null ? ("" as const) : a.trim() ? ("yes" as const) : ("no" as const),
    allergies: a ?? "",
    medsAnswer: m === null ? ("" as const) : m.trim() ? ("yes" as const) : ("no" as const),
    medications: m ?? "",
  };
}
const careDone = (k: ChildDraft) =>
  !!k.careOnFile ||
  (k.allergyAnswer === "no" || (k.allergyAnswer === "yes" && k.allergies.trim() !== "")) && (k.medsAnswer === "no" || (k.medsAnswer === "yes" && k.medications.trim() !== ""));

/** Asked for every child before payment: known allergies, and medications. */
function CareQuestions({ child, onChange }: { child: ChildDraft; onChange: (patch: Partial<ChildDraft>) => void }) {
  const name = child.firstName.trim() || "your child";
  if (child.careOnFile)
    return <p className="mt-3 text-[0.85rem] text-ink-soft">{name}’s allergies and medications are on file. The parent who manages health details can update them in the Family Portal.</p>;
  const rows = [
    { q: `Does ${name} have any known allergies?`, answer: "allergyAnswer", text: "allergies", detail: "Which allergies, and how do they react?" },
    { q: `Does ${name} take any medications?`, answer: "medsAnswer", text: "medications", detail: "Which medications, and anything our team should know" },
  ] as const;
  return (
    <div className="mt-5 space-y-4 border-t border-line pt-4">
      {rows.map((r) => (
        <fieldset key={r.answer}>
          <legend className="text-[0.92rem] text-ink">{r.q}</legend>
          <div className="mt-2 flex gap-5">
            {(["no", "yes"] as const).map((v) => (
              <label key={v} className="flex cursor-pointer items-center gap-2 text-[0.92rem]">
                <input type="radio" name={`${child.key}-${r.answer}`} checked={child[r.answer] === v} onChange={() => onChange({ [r.answer]: v })} className="h-4 w-4 accent-[var(--color-blue)]" />
                {v === "no" ? "No" : "Yes"}
              </label>
            ))}
          </div>
          {child[r.answer] === "yes" ? (
            <label className="mt-3 block">
              <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">{r.detail}</span>
              <textarea value={child[r.text]} onChange={(e) => onChange({ [r.text]: e.target.value })} rows={2} maxLength={1000} className={input} />
            </label>
          ) : null}
        </fieldset>
      ))}
    </div>
  );
}

const steps = ["Children", "Your details", "Review & agree"] as const;
const input =
  "w-full border-0 border-b border-ink/20 bg-transparent px-0 py-2.5 text-[1rem] focus:border-blue focus:ring-0 focus:outline-none";

/** Two sessions that happen at the same time on the same day. */
function overlaps(a: PublicSession, b: PublicSession) {
  return a.localDate === b.localDate && a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** How many different children the chosen spots need: the most spots at any one time. */
function childrenNeeded(sessions: PublicSession[], spots: Record<string, number>) {
  const fixed = sessions.filter((s) => (spots[s.id] ?? 1) > 0);
  return fixed.reduce((most, s) => Math.max(most, fixed.filter((o) => overlaps(o, s)).reduce((t, o) => t + (spots[o.id] ?? 1), 0)), 0);
}

/**
 * What a guest has typed at checkout (children, care answers and their own details), kept for this
 * browser tab so closing the panel, adding another day or reloading doesn't lose it. Cleared once
 * they go to payment. sessionStorage only: it never leaves the device and ends with the tab.
 */
const DRAFT_KEY = "yalla.checkout.draft.v1";
const DRAFT_TTL_MS = 6 * 3600_000;
type CheckoutDraft = { at: number; kids: ChildDraft[]; adult: { firstName: string; lastName: string; email: string; phone: string } };
function readDraft(): CheckoutDraft | null {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? "null") as CheckoutDraft | null;
    return d && Date.now() - d.at < DRAFT_TTL_MS && Array.isArray(d.kids) ? d : null;
  } catch {
    return null;
  }
}
/** A guest's saved children, or null when there are none to bring back. */
function draftKids(signedIn: unknown): ChildDraft[] | null {
  if (signedIn || typeof window === "undefined") return null;
  const kids = readDraft()?.kids.filter((k) => !k.existingId).map((k) => ({ ...k, include: true })) ?? [];
  return kids.length ? kids : null;
}
function writeDraft(d: Omit<CheckoutDraft, "at"> | null) {
  try {
    if (d) window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, at: Date.now() }));
    else window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Private browsing or storage blocked: checkout still works, it just won't remember.
  }
}

export function Checkout({
  sessions,
  guardian: guardianProp,
  savedChildren: savedChildrenProp,
  includeChildren = [],
  newChildren = [],
  includeExtras = [],
  wallet: walletProp = null,
  sibling = { percent: 0, withPass: false },
  spots = {},
  onSpots,
  defaultExtras = {},
  onClose,
  onRefresh,
  onSignedIn,
}: {
  sessions: PublicSession[];
  guardian: SignedInGuardian | null;
  savedChildren: SavedChild[];
  /** Saved children to start ticked (chosen by name on a program page). */
  includeChildren?: string[];
  /** Children added by name and birthday on a program page who aren't saved yet (ticked, ready for checkout). */
  newChildren?: { firstName: string; lastName: string; birthDate: string }[];
  /** Per-family extras chosen on a program page (e.g. coworking), on until changed here. */
  includeExtras?: string[];
  /** The signed-in family's Yalla Wallet: Circle balance and Yalla credits (null when not signed in). */
  wallet?: CheckoutWallet | null;
  /** The sibling discount (Settings → Billing), mirrored here so the total matches the invoice. */
  sibling?: { percent: number; withPass: boolean };
  /** Spots per session: one child each. 0 = an age group of a Happening, matched to children by age. */
  spots?: Record<string, number>;
  /** Change a session's spots from checkout (0 removes it from the selection). */
  onSpots?: (sessionId: string, n: number) => void;
  /** Extras chosen per session before checkout (e.g. Yalla Flex half day, Early Bird). */
  defaultExtras?: Record<string, string[]>;
  onClose: () => void;
  onRefresh: () => void;
  /** Called after a family signs in from inside checkout (the page can refresh what it shows). */
  onSignedIn?: () => void;
}) {
  // A family can sign in from inside checkout; their saved children, details and wallet then replace
  // the guest view without losing the selection.
  const [live, setLive] = useState<{ guardian: SignedInGuardian; savedChildren: SavedChild[]; wallet: CheckoutWallet | null } | null>(null);
  const guardian = live?.guardian ?? guardianProp;
  const savedChildren = live?.savedChildren ?? savedChildrenProp;
  const wallet = live ? live.wallet : walletProp;
  /** The email entered belongs to a Family Portal account, so that family signs in to continue. */
  const [mustSignIn, setMustSignIn] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [step, setStep] = useState(0);
  // The family's explicit choice to apply each balance (eligible items only; the server enforces it).
  const [useWallet, setUseWallet] = useState(true);
  const [usePass, setUsePass] = useState(true);
  const [kids, setKids] = useState<ChildDraft[]>(() =>
    savedChildren.length
      ? savedChildren.map((c): ChildDraft => ({
          key: c.id,
          existingId: c.id,
          firstName: c.preferredName || c.firstName,
          lastName: c.lastName,
          birthDate: c.birthDate,
          flexHold: c.flexHold ?? null,
          ...careFromSaved(c),
          include: includeChildren.includes(c.id),
        })).concat(
          newChildren.map((c, i): ChildDraft => ({ key: `added-${i + 1}`, existingId: null, firstName: c.firstName, lastName: c.lastName, birthDate: c.birthDate, ...NO_CARE, include: true })),
        )
      : draftKids(guardianProp) ??
        Array.from({ length: Math.max(1, childrenNeeded(sessions, spots)) }, (_, i) => ({
          key: `new-${i + 1}`,
          existingId: null,
          firstName: "",
          lastName: "",
          birthDate: "",
          ...NO_CARE,
          include: true,
        })),
  );
  /** Which child fills each spot, per session (fixed-spot sessions only). */
  const [slots, setSlots] = useState<Record<string, string[]>>({});
  const [assign, setAssign] = useState<Record<string, string[]>>({});
  const [adult, setAdult] = useState(() => {
    const draft = !guardian && typeof window !== "undefined" ? readDraft()?.adult : null;
    return draft ?? {
      firstName: guardian?.firstName ?? "",
      lastName: guardian?.lastName ?? "",
      email: guardian?.email ?? "",
      phone: "",
    };
  });
  // Remember what a guest has typed (see writeDraft).
  useEffect(() => {
    if (guardian) return;
    const typed = kids.filter((k) => !k.existingId && (k.firstName.trim() || k.lastName.trim() || k.birthDate));
    if (typed.length || adult.firstName || adult.email || adult.phone) writeDraft({ kids: typed, adult });
  }, [kids, adult, guardian]);
  const [agreements, setAgreements] = useState<Agreement[] | null>(null);
  /** The agreements couldn't be loaded (a dropped connection, or the site was updated mid-checkout). */
  const [agreementsFailed, setAgreementsFailed] = useState(false);
  const [agreementsTry, setAgreementsTry] = useState(0);
  const [signatures, setSignatures] = useState<
    Record<string, { text: string; consent: boolean }>
  >({});
  const [error, setError] = useState<{ text: string; devLink?: string } | null>(
    null,
  );
  const [pending, start] = useTransition();
  /** The cart list at the top: open while choosing children and details, folded on Review (which lists everything). */
  const [cartOpen, setCartOpen] = useState(true);
  useEffect(() => setCartOpen(step < 2), [step]);
  // Everything taken out of the cart: nothing left to book.
  useEffect(() => {
    if (!sessions.length) onClose();
  }, [sessions.length, onClose]);
  /** A coupon code, checked on the server before it's shown as applied. */
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, startCoupon] = useTransition();
  /** Optional extras chosen per session and child, e.g. Camp Yalla Early Bird. */
  const [extras, setExtras] = useState<
    Record<string, Record<string, string[]>>
  >({});

  /** Whether an extra can be added for this child on this day (age limit, seats opened by staff). */
  const addonOk = (s: PublicSession, a: ReturnType<typeof addonsFor>[number], key: string) => {
    if (a.limitedSeats && !s.earlyBirdOpen) return false;
    if (a.minAgeMonths != null) {
      const k = kids.find((x) => x.key === key);
      if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(k.birthDate) || ageInMonths(k.birthDate, s.localDate) < a.minAgeMonths) return false;
    }
    return true;
  };
  /** A child's extras for a session; extras chosen before checkout apply until changed here. */
  const extrasOf = (e: typeof extras, s: PublicSession, key: string) =>
    (
      e[s.id]?.[key] ??
      addonsFor(s.kind, s.programSlug)
        .filter((a) => includeExtras.includes(a.key) || (defaultExtras[s.id] ?? []).includes(a.key))
        .filter((a) => a.perFamily || a.dayLength || a.limitedSeats || a.minAgeMonths != null)
        .map((a) => a.key)
    ).filter((k) => {
      const a = addonsFor(s.kind, s.programSlug).find((x) => x.key === k);
      return !a || addonOk(s, a, key);
    });
  const sorted = useMemo(
    () => [...sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [sessions],
  );
  const chosen = kids.filter(
    (k) =>
      k.include &&
      k.firstName.trim() &&
      /^\d{4}-\d{2}-\d{2}$/.test(k.birthDate),
  );
  const spotsOf = (sid: string) => spots[sid] ?? 1;
  const fixed = sorted.filter((s) => spotsOf(s.id) > 0);
  const needed = childrenNeeded(sessions, spots);
  // A new child's form that's been started must be finished (first name, last name and date of birth).
  const unfinished = kids.some(
    (k) => !k.existingId && k.include && (k.firstName.trim() || k.lastName.trim() || k.birthDate) && !(k.firstName.trim() && k.lastName.trim() && /^\d{4}-\d{2}-\d{2}$/.test(k.birthDate)),
  );

  /** Closing by the backdrop or Escape asks first once signing has started (drawings can't be kept). */
  const [confirmClose, setConfirmClose] = useState(false);
  const signingStarted = () => Object.values(formAnswers).some((a) => Object.values(a ?? {}).some(Boolean)) || Object.values(signatures).some((x) => x.consent || x.text.trim());
  const requestClose = () => (step === 2 && signingStarted() ? setConfirmClose(true) : onClose());
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useEffect(() => {
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && requestCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Age, or for Yalla Flex a staff-set cohort hold (lib/booking/flex-hold.ts).
  const eligible = (s: PublicSession, k: ChildDraft) =>
    flexEligibility({ isFlex: s.programSlug === FLEX_SLUG, minAge: s.ages.min, ages: s.ages, age: ageInMonths(k.birthDate, s.localDate), hold: k.flexHold }).ok;
  // Before the last step assigns each spot, estimate it the same way (the first children who fit), so the
  // total and the sibling discount are right from the moment children are chosen.
  const previewSlots = (sid: string) => {
    const s = sorted.find((x) => x.id === sid);
    return s ? chosen.filter((c) => eligible(s, c)).slice(0, spotsOf(sid)).map((c) => c.key) : [];
  };
  const isOn = (sid: string, key: string) =>
    spotsOf(sid) > 0
      ? (slots[sid] ?? previewSlots(sid)).includes(key)
      : (assign[sid] ?? chosen.map((c) => c.key)).includes(key);
  // A Happening with several age groups arrives as one session per group: show only the groups
  // a chosen child fits, and say which chosen sessions none of the children can attend.
  const fits = (s: PublicSession) => chosen.some((c) => eligible(s, c));
  const shownSessions = sorted.filter((s) => spotsOf(s.id) > 0 || fits(s));
  const skipped = [
    ...new Map(
      sorted
        .filter((s) => spotsOf(s.id) === 0)
        .filter((s) => !sorted.some((o) => o.programId === s.programId && o.startsAt === s.startsAt && fits(o)))
        .map((s) => [`${s.programId}|${s.startsAt}`, s]),
    ).values(),
  ];
  const lines = sorted
    .map((s) => {
      const childKeys = chosen
        .filter((c) => isOn(s.id, c.key) && eligible(s, c))
        .map((c) => c.key);
      return {
        sessionId: s.id,
        childKeys,
        addons: Object.fromEntries(
          childKeys.map((k) => [k, extrasOf(extras, s, k)]),
        ),
      };
    })
    .filter((l) => l.childKeys.length);
  const addonTotal = sorted.reduce((sum, s) => {
    const l = lines.find((x) => x.sessionId === s.id);
    return (
      sum +
      (l
        ? sessionAddonsCents(
            s.kind,
            s.programSlug,
            l.childKeys.map((k) => l.addons[k] ?? []),
          )
        : 0)
    );
  }, 0);
  const toggleExtra = (sid: string, key: string, addon: string) =>
    setExtras((e) => {
      // Start from what's shown (including choices carried over from the program page).
      const sess = sorted.find((x) => x.id === sid);
      const cur = e[sid]?.[key] ?? (sess ? extrasOf(e, sess, key) : []);
      return {
        ...e,
        [sid]: {
          ...e[sid],
          [key]: cur.includes(addon)
            ? cur.filter((x) => x !== addon)
            : [...cur, addon],
        },
      };
    });
  /** One child's price for a session: a Yalla Flex half day uses the half-day rate. */
  const unitPrice = (s: PublicSession, key: string) =>
    s.halfPriceCents != null && extrasOf(extras, s, key).some((k) => addonsFor(s.kind, s.programSlug).some((a) => a.key === k && a.dayLength === "half"))
      ? s.halfPriceCents
      : (s.priceCents ?? 0);
  const childrenTotal = (s: PublicSession) => (lines.find((l) => l.sessionId === s.id)?.childKeys ?? []).reduce((t, k) => t + unitPrice(s, k), 0);
  // After Hours siblings on the same evening are capped at the family rate, matching the invoice.
  const evenings = new Map<string, number[]>();
  // The same sum over the sessions a balance may pay for (an estimate; the server decides the real amount).
  const eligibleSum = (fits: (s: PublicSession) => boolean) => {
  const eligibleEvenings = new Map<string, number[]>();
  return (
    sorted.reduce((sum, s) => {
      const l = lines.find((x) => x.sessionId === s.id);
      const n = l?.childKeys.length ?? 0;
      if (!fits(s) || !n) return sum;
      const extrasCents = sessionAddonsCents(s.kind, s.programSlug, l!.childKeys.map((k) => l!.addons[k] ?? []));
      if (s.kind === FAMILY_RATE.kind && s.bookingUnit === "per_child") {
        const k = familyRateKey(s.programId, s.localDate);
        eligibleEvenings.set(k, [...(eligibleEvenings.get(k) ?? []), ...Array<number>(n).fill(s.priceCents ?? 0)]);
        return sum + extrasCents;
      }
      return sum + (s.bookingUnit === "per_child" ? childrenTotal(s) : (s.priceCents ?? 0)) + extrasCents;
    }, 0) + [...eligibleEvenings.values()].reduce((sum, prices) => sum + familyRateTotal(prices), 0)
  );
  };
  const circleTotal = eligibleSum((s) => s.circleEligible);
  const walletTotal = eligibleSum((s) => s.walletEligible);
  const bothTotal = eligibleSum((s) => s.circleEligible && s.walletEligible);
  const eligibleTotal = eligibleSum((s) => s.circleEligible || s.walletEligible);
  const grossTotal =
    sorted.reduce((sum, s) => {
      const n = lines.find((l) => l.sessionId === s.id)?.childKeys.length ?? 0;
      if (s.kind === FAMILY_RATE.kind && s.bookingUnit === "per_child" && n) {
        const k = familyRateKey(s.programId, s.localDate);
        evenings.set(k, [
          ...(evenings.get(k) ?? []),
          ...Array<number>(n).fill(s.priceCents ?? 0),
        ]);
        return sum;
      }
      return sum + (s.bookingUnit === "per_child" ? childrenTotal(s) : n ? (s.priceCents ?? 0) : 0);
    }, 0) +
    [...evenings.values()].reduce(
      (sum, prices) => sum + familyRateTotal(prices),
      0,
    ) +
    addonTotal;
  const familySaving = [...evenings.values()].reduce(
    (sum, prices) =>
      sum + prices.reduce((a, b) => a + b, 0) - familyRateTotal(prices),
    0,
  );
  // Sibling discount: each additional child at the same program on the same day (across age
  // groups), the highest price paying in full. Mirrors the invoice; the server has the final say.
  const siblingByDay = new Map<string, { prices: number[]; eligible: boolean }>();
  if (sibling.percent > 0)
    for (const s of sorted) {
      const n = lines.find((l) => l.sessionId === s.id)?.childKeys.length ?? 0;
      if (!n || s.bookingUnit !== "per_child" || s.kind === FAMILY_RATE.kind || !s.priceCents) continue;
      if (!sibling.withPass && (wallet?.passCents ?? 0) > 0 && s.circleEligible) continue;
      const k = `${s.programId}|${s.localDate}`;
      const g = siblingByDay.get(k) ?? { prices: [], eligible: !!s.circleEligible };
      g.prices.push(...(lines.find((l) => l.sessionId === s.id)?.childKeys ?? []).map((k) => unitPrice(s, k)));
      siblingByDay.set(k, g);
    }
  let siblingSaving = 0;
  let siblingSavingEligible = 0;
  for (const g of siblingByDay.values()) {
    const off = [...g.prices].sort((a, b) => b - a).slice(1).reduce((sum, p) => sum + Math.round((p * sibling.percent) / 100), 0);
    siblingSaving += off;
    if (g.eligible) siblingSavingEligible += off;
  }
  // Coupon: off the sessions it covers (after any sibling discount), mirroring the invoice line.
  const couponFits = (s: PublicSession) => !!coupon && (!coupon.programIds || coupon.programIds.includes(s.programId));
  const couponBase =
    sorted.reduce((sum, s) => {
      const l = lines.find((x) => x.sessionId === s.id);
      if (!l || !couponFits(s)) return sum;
      return sum + (s.bookingUnit === "per_child" ? childrenTotal(s) : (s.priceCents ?? 0)) + sessionAddonsCents(s.kind, s.programSlug, l.childKeys.map((k) => l.addons[k] ?? []));
    }, 0) -
    [...siblingByDay.entries()]
      .filter(([k]) => coupon && (!coupon.programIds || coupon.programIds.includes(k.split("|")[0])))
      .reduce((sum, [, g]) => sum + [...g.prices].sort((a, b) => b - a).slice(1).reduce((t, p) => t + Math.round((p * sibling.percent) / 100), 0), 0);
  const couponSaving = !coupon || couponBase <= 0 ? 0 : coupon.kind === "percent" ? Math.round((couponBase * coupon.value) / 100) : Math.min(coupon.value, couponBase);
  const total = grossTotal - siblingSaving - couponSaving;
  function applyCoupon() {
    setCouponError(null);
    startCoupon(async () => {
      const res = await checkCouponAction(couponInput, sorted.map((s) => s.id));
      if (res.ok) setCoupon(res.coupon);
      else {
        setCoupon(null);
        setCouponError(res.error);
      }
    });
  }
  // A code saved from an email link is applied once, quietly: if it doesn't fit these sessions,
  // nothing is shown and the family can still type a code themselves.
  const triedSaved = useRef(false);
  useEffect(() => {
    if (triedSaved.current || coupon || !sorted.length) return;
    const saved = savedCoupon();
    if (!saved) return;
    triedSaved.current = true;
    startCoupon(async () => {
      const res = await checkCouponAction(saved, sorted.map((s) => s.id));
      if (res.ok) {
        setCouponInput(saved);
        setCoupon(res.coupon);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted.length]);
  // Yalla Wallet credit pays for Camp Yalla and Yalla Happenings; Circle balance for the services set in Admin → Yalla
  // Circle (an estimate here; the server decides the real amounts). Order: Yalla Wallet first, then Circle, as on the invoice.
  const eligibleNet = Math.min(total, Math.max(0, eligibleTotal - siblingSavingEligible));
  const walletNet = Math.min(total, walletTotal);
  const circleNet = Math.min(total, Math.max(0, circleTotal - siblingSavingEligible));
  const walletUse = useWallet ? Math.min(wallet?.creditCents ?? 0, walletNet) : 0;
  const walletOnCircle = Math.min(walletUse, bothTotal);
  const passUse = usePass ? Math.max(0, Math.min(wallet?.passCents ?? 0, circleNet - walletOnCircle)) : 0;
  const fromPass = walletUse + passUse;
  // Circle members: 5% (Settings) off whatever the balances don't cover, as well as any other discount.
  const memberPercent = wallet?.memberPercent ?? 0;
  const memberBase = memberPercent ? Math.max(0, total - fromPass) : 0;
  const memberSaving = memberBase > 0 ? Math.floor((memberBase * memberPercent * 100 + 5000) / 10000) : 0;
  const walletCents = wallet ? wallet.passCents + wallet.creditCents : null;
  const hasBalance = (wallet?.creditCents ?? 0) > 0 || (wallet?.passCents ?? 0) > 0;
  const ineligibleInCart = sorted.filter((s) => !s.circleEligible && !s.walletEligible && (lines.find((l) => l.sessionId === s.id)?.childKeys.length ?? 0) > 0);
  const sigKey = (a: Agreement) => `${a.templateId}:${a.childKey ?? "family"}`;

  // Load the agreements that must be signed before booking.
  useEffect(() => {
    if (step !== 2) return;
    let current = true;
    setAgreements(null);
    setAgreementsFailed(false);
    agreementsAction({
      sessionIds: lines.map((l) => l.sessionId),
      children: chosen.map((c) => ({
        key: c.key,
        existingId: c.existingId,
        firstName: c.firstName,
        birthDate: c.birthDate,
      })),
    }).then(
      (list) => {
        if (current) setAgreements(list);
      },
      () => {
        if (current) setAgreementsFailed(true);
      },
    );
    return () => {
      current = false;
    };
    // Refetch once each spot has its child (spots are filled just after this step opens).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, agreementsTry, JSON.stringify(lines.map((l) => [l.sessionId, l.childKeys]))]);

  // Online agreements (questions, initials, drawn signature): answers per agreement and child.
  const [formAnswers, setFormAnswers] = useState<Record<string, Answers>>({});
  const setAnswer = (k: string, id: string, v: string) => setFormAnswers((x) => ({ ...x, [k]: { ...(x[k] ?? {}), [id]: v } }));
  const agreementsDone = (agreements ?? []).every((a) => {
    if (!a.completableOnline) return false;
    const s = signatures[sigKey(a)];
    if (a.fields && !validateAnswers(a.fields, formAnswers[sigKey(a)] ?? {}).ok) return false;
    return s?.consent && (!a.requiresSignature || s.text.trim().length > 1);
  });
  /** On Review: the first thing still needed before payment, so a greyed-out button explains itself. */
  const stillNeeded = (): string | null => {
    if (agreementsFailed && agreements === null) return "The agreements didn’t load. Tap “Try again” above.";
    if (agreements === null) return null;
    for (const a of agreements) {
      if (!a.completableOnline) return `“${a.title}” needs to be completed with Yalla. Please get in touch.`;
      const problem = agreementProblem(a);
      if (problem) return problem;
      const sig = signatures[sigKey(a)];
      if (a.requiresSignature && !(sig?.text.trim().length > 1)) return "Please type your full name to sign.";
      if (!sig?.consent) return "Please tick the box to confirm your electronic signature.";
    }
    return null;
  };
  /** The first thing still missing on an online agreement, worded for families. */
  const agreementProblem = (a: Agreement) => {
    if (!a.fields) return null;
    const r = validateAnswers(a.fields, formAnswers[sigKey(a)] ?? {});
    return r.ok ? null : r.error;
  };

  // Fill each spot with a child who fits its age group and isn't already somewhere else at that time.
  useEffect(() => {
    if (step !== 2) return;
    setSlots((prev) => {
      const next: Record<string, string[]> = {};
      const busy = (key: string, s: PublicSession, self: number) =>
        fixed.some((o) => overlaps(o, s) && (next[o.id] ?? []).some((k, i) => k === key && !(o.id === s.id && i === self)));
      for (const s of fixed) {
        const n = spotsOf(s.id);
        const arr = (prev[s.id] ?? []).slice(0, n).map((k) => (chosen.some((c) => c.key === k && eligible(s, c)) ? k : ""));
        while (arr.length < n) arr.push("");
        next[s.id] = arr;
      }
      for (const s of fixed) {
        const arr = next[s.id];
        for (let i = 0; i < arr.length; i++) {
          if (arr[i] && arr.indexOf(arr[i]) === i && !busy(arr[i], s, i)) continue;
          arr[i] = "";
          arr[i] = chosen.find((c) => eligible(s, c) && !arr.includes(c.key) && !busy(c.key, s, i))?.key ?? "";
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, JSON.stringify(spots), chosen.length]);

  const slotProblem = (() => {
    for (const s of fixed) {
      const arr = slots[s.id] ?? [];
      const label = `${s.title} on ${fmtDate(s.localDate, "EEE, MMM d")}`;
      if (!chosen.some((c) => eligible(s, c))) return `None of the children you added are in the age group for ${label}. Remove that spot, or go back and add the child it’s for.`;
      if (arr.length < spotsOf(s.id) || arr.some((k) => !k)) return `Choose a child for each spot. ${label} still has an empty spot. Added one by mistake? Remove it.`;
      if (new Set(arr).size !== arr.length) return `Each spot needs a different child (${label}).`;
    }
    for (const a of fixed)
      for (const b of fixed)
        if (a.id < b.id && overlaps(a, b)) {
          const both = (slots[a.id] ?? []).find((k) => k && (slots[b.id] ?? []).includes(k));
          if (both) return `${chosen.find((c) => c.key === both)?.firstName ?? "A child"} can’t be in two places at once on ${fmtDate(a.localDate, "EEE, MMM d")}. Choose a different child for one of those spots.`;
        }
    return null;
  })();

  // Each chosen spot needs enough children who fit its age group on the day, checked as soon as
  // birth dates are entered, with the exact birth-date range for that session.
  const fmtBorn = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const bornRange = (sess: PublicSession) => {
    const [y, m, d] = sess.localDate.split("-").map(Number);
    const latest = sess.ages.min != null ? new Date(Date.UTC(y, m - 1 - sess.ages.min, d)) : null;
    const earliest = sess.ages.max != null ? new Date(Date.UTC(y, m - 1 - (sess.ages.max + 1), d + 1)) : null;
    if (latest && earliest) return `born between ${fmtBorn(earliest)} and ${fmtBorn(latest)}`;
    if (latest) return `born on or before ${fmtBorn(latest)}`;
    if (earliest) return `born on or after ${fmtBorn(earliest)}`;
    return null;
  };
  const ageProblem = (() => {
    if (!chosen.length) return null;
    for (const sess of fixed) {
      const fit = chosen.filter((c) => eligible(sess, c)).length;
      if (fit >= spotsOf(sess.id)) continue;
      const range = bornRange(sess);
      const label = `${sess.title} on ${fmtDate(sess.localDate, "EEE, MMM d")}`;
      const who = chosen.length === 1 ? `${chosen[0].firstName} isn’t in the age group for ${label}.` : `Not enough of the children you added are in the age group for ${label}.`;
      return `${who}${range ? ` To attend, a child must be ${range}.` : ""} Check the date of birth, or go back and choose the right age group.`;
    }
    return null;
  })();

  /** Brings a family that just signed in into checkout: their saved children and details. */
  function mergeFamily(g: SignedInGuardian, list: SavedChild[]) {
    // Children already added are matched to the family's saved children (first name + date of birth);
    // anyone new stays as a new child.
    setKids((prev) => {
      const same = (p: ChildDraft, sc: SavedChild) => p.birthDate === sc.birthDate && p.firstName.trim().toLowerCase() === (sc.preferredName || sc.firstName).toLowerCase();
      if (prev.some((p) => p.existingId)) return prev;
      const saved: ChildDraft[] = list.map((sc) => ({
        key: sc.id,
        existingId: sc.id,
        firstName: sc.preferredName || sc.firstName,
        lastName: sc.lastName,
        birthDate: sc.birthDate,
        ...careFromSaved(sc),
        include: prev.some((p) => p.include && same(p, sc)),
      }));
      const extra = prev.filter((p) => !p.existingId && p.firstName.trim() && !list.some((sc) => same(p, sc)));
      return [...saved, ...extra];
    });
    setSlots({});
    setAssign({});
    setAdult((a) => ({ ...a, firstName: g.firstName, lastName: g.lastName, email: g.email }));
    setMustSignIn(false);
  }

  // Signing in refreshes the page, so a signed-in family can arrive as new props (booking page) or
  // from the family API (program pages); either way they're merged in once.
  const mergedFor = useRef<string | null>(guardianProp?.email ?? null);
  useEffect(() => {
    if (!guardian || mergedFor.current === guardian.email) return;
    mergedFor.current = guardian.email;
    mergeFamily(guardian, savedChildren);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guardian, savedChildren]);

  async function afterSignIn() {
    const j = await fetch("/api/family/children", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    const c = j?.checkout;
    if (c?.guardian) setLive({ guardian: c.guardian, savedChildren: c.savedChildren, wallet: c.wallet });
    onSignedIn?.();
  }

  const canNext =
    step === 0
      ? chosen.length > 0 && chosen.length >= needed && !unfinished && !ageProblem && chosen.every(careDone)
      : step === 1
        ? guardian
          ? !!guardian.phone?.trim() || phoneOk(adult.phone)
          : !mustSignIn &&
            !checkingEmail &&
            adult.firstName.trim() !== "" &&
            adult.lastName.trim() !== "" &&
            /\S+@\S+\.\S+/.test(adult.email) &&
            phoneOk(adult.phone)
        : lines.length > 0 && !slotProblem && agreements !== null && agreementsDone;

  /**
   * Why the button can't go on yet, in plain words, and where on the page the problem is (so it can be
   * scrolled to and highlighted). Null when everything's ready.
   */
  const blocker = (): { text: string; target?: string } | null => {
    if (step === 0) {
      if (!chosen.length) return { text: "Choose who’s coming: tick a child, or add a new one.", target: "ck-kids" };
      if (unfinished) return { text: "Finish adding your new child: first name, last name and date of birth.", target: "ck-kids" };
      if (chosen.length < needed) return { text: `You’ve chosen ${needed} spots, so choose or add ${needed} children (${needed - chosen.length} more to go).`, target: "ck-kids" };
      if (ageProblem) return { text: ageProblem, target: "ck-kids" };
      const c = chosen.find((x) => !careDone(x));
      if (c) return { text: `Answer the allergy and medication questions for ${c.firstName || "your child"}.`, target: "ck-kids" };
      return null;
    }
    if (step === 1) {
      if (mustSignIn) return { text: "This email already has a Family Portal. Sign in above to continue.", target: "ck-details" };
      if (checkingEmail) return { text: "One moment, checking your email…" };
      if (guardian) return !!guardian.phone?.trim() || phoneOk(adult.phone) ? null : { text: "Add a phone number we can reach you on.", target: "ck-details" };
      if (!adult.firstName.trim() || !adult.lastName.trim()) return { text: "Add your first and last name.", target: "ck-details" };
      if (!/\S+@\S+\.\S+/.test(adult.email)) return { text: "Add a valid email address.", target: "ck-details" };
      if (!phoneOk(adult.phone)) return { text: "Add a phone number we can reach you on.", target: "ck-details" };
      return null;
    }
    if (!lines.length) return { text: "Your cart is empty. Go back and choose a day." };
    if (slotProblem) return { text: slotProblem };
    if (agreements === null) return { text: agreementsFailed ? "The agreements didn’t load. Tap “Try again” above." : "One moment, loading the agreements…" };
    for (const a of agreements) {
      const k = sigKey(a);
      const sig = signatures[k];
      const name = `“${a.title}”${a.childKey ? ` for ${chosen.find((c) => c.key === a.childKey)?.firstName ?? "your child"}` : ""}`;
      if (!a.completableOnline) return { text: `${name} needs a document from you. Please call us at 619.775.4008 and we’ll help.`, target: `ck-agr-${k}` };
      const problem = agreementProblem(a);
      if (problem) return { text: `${name}: ${problem}`, target: `ck-agr-${k}` };
      if (a.requiresSignature && !(sig?.text.trim().length > 1)) return { text: `${name}: type your full name to sign.`, target: `ck-agr-${k}` };
      if (!sig?.consent) return { text: `${name}: tick the box to agree.`, target: `ck-agr-${k}` };
    }
    return null;
  };
  /** Where the last "what's missing" message pointed, so that spot is outlined. */
  const [flagged, setFlagged] = useState<string | null>(null);
  /** True while the message shown is a "what's missing" one, which then follows what's still missing. */
  const [missingShown, setMissingShown] = useState(false);
  const showBlocker = (b: { text: string; target?: string }) => {
    setError({ text: b.text });
    setMissingShown(true);
    setFlagged(b.target ?? null);
    if (b.target) document.getElementById(b.target)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  function submit() {
    setError(null);
    start(async () => {
      const res = await submitBookingAction({
        guardian: adult,
        children: chosen.map((c) => ({
          key: c.key,
          existingId: c.existingId,
          firstName: c.firstName,
          lastName: c.lastName,
          birthDate: c.birthDate,
          // null = keep what's on file (a guardian who can't see care details never changes them).
          allergies: c.careOnFile ? null : c.allergyAnswer === "no" ? "" : c.allergies.trim(),
          medications: c.careOnFile ? null : c.medsAnswer === "no" ? "" : c.medications.trim(),
        })),
        lines,
        signatures: (agreements ?? []).map((a) => ({
          templateId: a.templateId,
          childKey: a.childKey,
          signatureText: signatures[sigKey(a)]?.text,
          consent: !!signatures[sigKey(a)]?.consent,
          answers: a.fields ? formAnswers[sigKey(a)] : undefined,
        })),
        couponCode: coupon && couponSaving > 0 ? coupon.code : null,
        balances: { wallet: useWallet, playPass: usePass },
      });
      if (res.ok) {
        if (coupon && couponSaving > 0) clearSavedCoupon();
        writeDraft(null);
        window.location.href = res.url;
        return;
      }
      setError({ text: res.error, devLink: res.devLink });
      setMissingShown(false);
      setFlagged(null);
      if (res.agreements) setAgreements(res.agreements);
      if (res.code === "capacity" || res.code === "closed") onRefresh();
    });
  }

  return (
    <div
      className="fixed inset-0 z-[55] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Book care"
    >
      <button
        aria-label="Close"
        onClick={requestClose}
        className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
      />
      <div className="relative flex h-full w-full flex-col bg-chalk shadow-2xl sm:max-w-xl">
        <div className="flex items-center justify-between border-b border-line px-6 py-5 sm:px-10">
          <div className="flex items-center gap-3">
            <Mark name="wordmark" className="h-6 w-auto text-blue" />
            <span className="eyebrow text-[0.58rem] text-ink-soft">
              Book care
            </span>
          </div>
          <button
            onClick={requestClose}
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-sand"
            aria-label="Close checkout"
          >
            <svg
              viewBox="0 0 12 12"
              className="h-3 w-3"
              stroke="currentColor"
              strokeWidth="1.3"
            >
              <path d="M1 1l10 10M11 1L1 11" />
            </svg>
          </button>
        </div>

        <div className="flex gap-2 border-b border-line/60 px-6 pt-6 pb-4 sm:border-b-0 sm:px-10 sm:pb-0">
          {steps.map((s, i) => (
            <div key={s} className="flex-1">
              <div
                className={`h-[2px] transition-colors duration-500 ${i <= step ? "bg-blue" : "bg-line"}`}
              />
              <p
                className={`eyebrow mt-2 hidden text-[0.55rem] sm:block ${i === step ? "text-ink" : "text-ink-soft/60"}`}
              >
                {s}
              </p>
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-8 sm:px-10">
          {/* The cart: everything being booked, by date, on every step, with a way to take things out. */}
          {(() => {
            const dates = [...new Set(sorted.map((x) => x.localDate))];
            const lineCents = (x: PublicSession) => (x.priceCents ?? 0) * Math.max(1, spotsOf(x.id));
            const subtotal = sorted.reduce((t, x) => t + lineCents(x), 0);
            return (
              <div className="mb-8">
                <div className="border border-line bg-paper">
                  <button
                    type="button"
                    onClick={() => setCartOpen((o) => !o)}
                    aria-expanded={cartOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <span className="eyebrow text-[0.62rem] text-ink">
                      Your cart · {sorted.length} {sorted.length === 1 ? "item" : "items"}
                      {dates.length > 1 ? ` · ${dates.length} dates` : ""}
                    </span>
                    <span className="flex items-center gap-2 text-[0.85rem] text-ink-soft">
                      {siblingSaving > 0 ? (
                        <>
                          <span className="line-through opacity-70">{usd(subtotal)}</span>
                          <span className="text-ink">{usd(subtotal - siblingSaving)}</span>
                        </>
                      ) : (
                        usd(subtotal)
                      )}
                      <svg viewBox="0 0 12 12" aria-hidden className={`h-3 w-3 transition-transform ${cartOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.4">
                        <path d="M2 4.5l4 4 4-4" />
                      </svg>
                    </span>
                  </button>
                  {cartOpen ? (
                    <div className="max-h-[15rem] overflow-y-auto border-t border-line">
                      {dates.map((d) => (
                        <div key={d} className="border-b border-line px-4 py-2.5 last:border-b-0">
                          <p className="text-[0.64rem] tracking-[0.16em] text-blue uppercase">{fmtDate(d, "EEEE, MMM d")}</p>
                          <ul className="mt-1">
                            {sorted
                              .filter((x) => x.localDate === d)
                              .map((x) => (
                                <li key={x.id} className="flex items-center justify-between gap-3 py-1.5">
                                  <span className="min-w-0">
                                    <span className="block text-[0.9rem] leading-snug text-ink">{x.title}</span>
                                    <span className="block text-[0.76rem] text-ink-soft">
                                      {fmtTime(x.startsAt)} – {fmtTime(x.endsAt)}
                                      {spotsOf(x.id) > 1 ? ` · ${spotsOf(x.id)} children` : ""}
                                      {x.priceCents != null ? ` · ${usd(lineCents(x))}` : ""}
                                    </span>
                                  </span>
                                  {onSpots ? (
                                    <button
                                      type="button"
                                      onClick={() => onSpots(x.id, 0)}
                                      aria-label={`Remove ${x.title} on ${fmtDate(d, "EEEE, MMMM d")}`}
                                      title="Remove"
                                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-sand hover:text-oxblood"
                                    >
                                      <svg viewBox="0 0 12 12" aria-hidden className="h-3 w-3" stroke="currentColor" strokeWidth="1.4">
                                        <path d="M2 2l8 8M10 2L2 10" />
                                      </svg>
                                    </button>
                                  ) : null}
                                </li>
                              ))}
                          </ul>
                        </div>
                      ))}
                      <button type="button" onClick={onClose} className="w-full border-t border-line px-4 py-2.5 text-left text-[0.82rem] text-blue hover:bg-sand/60">
                        + Add more
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })()}

          {error?.devLink ? (
            <div className="mb-6 border-l-2 border-oxblood/50 pl-4 text-[0.92rem] text-oxblood">
              {error.devLink ? (
                <p className="mt-2 text-[0.75rem] break-all text-ink-soft">
                  Local preview — the email was captured, not sent:{" "}
                  <a href={error.devLink} className="underline">
                    open sign-in link
                  </a>
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 0 ? (
            <div id="ck-kids" className="scroll-mt-6">
              <h2 className="display text-[2rem]">Who’s coming?</h2>
              <p className="mt-2 text-ink-soft">
                {savedChildren.length
                  ? "Choose from your children, or add another."
                  : "Add each child you’re booking for."}
              </p>
              {!guardian ? (
                <div className="mt-6">
                  <CheckoutSignIn onSignedIn={afterSignIn} />
                </div>
              ) : null}
              <div className="mt-8 space-y-4">
                {kids.map((c, i) =>
                  c.existingId ? (
                    <div key={c.key} className={`border transition-colors ${c.include ? "border-blue bg-blue/[0.05]" : "border-line bg-paper"}`}>
                    <label
                      className="flex cursor-pointer items-center justify-between p-5"
                    >
                      <span>
                        <span className="display block text-[1.3rem]">
                          {c.firstName}
                        </span>
                        <span className="text-[0.82rem] text-ink-soft">
                          Born {fmtDate(c.birthDate, "MMMM d, yyyy")}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={c.include}
                        onChange={(e) =>
                          setKids((ks) =>
                            ks.map((x) =>
                              x.key === c.key
                                ? { ...x, include: e.target.checked }
                                : x,
                            ),
                          )
                        }
                        className="h-5 w-5"
                      />
                    </label>
                    {c.include ? (
                      <div className="px-5 pb-5">
                        <CareQuestions child={c} onChange={(patch) => setKids((ks) => ks.map((x) => (x.key === c.key ? { ...x, ...patch } : x)))} />
                      </div>
                    ) : null}
                    </div>
                  ) : (
                    <div
                      key={c.key}
                      className="border border-line bg-paper p-6"
                    >
                      <div className="flex items-center justify-between">
                        <p className="eyebrow text-[0.6rem] text-ink-soft">
                          {savedChildren.length
                            ? "New child"
                            : `Child ${i + 1}`}
                        </p>
                        {kids.filter((k) => !k.existingId).length > 1 ||
                        savedChildren.length ? (
                          <button
                            onClick={() =>
                              setKids((ks) => ks.filter((x) => x.key !== c.key))
                            }
                            className="text-[0.75rem] text-ink-soft hover:text-ink"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-4 grid gap-5 sm:grid-cols-2">
                        {(
                          [
                            ["firstName", "First name", "text"],
                            ["lastName", "Last name", "text"],
                            ["birthDate", "Date of birth", "date"],
                          ] as const
                        ).map(([k, l, t]) => (
                          <label key={k} className="block">
                            <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">
                              {l}
                            </span>
                            <input
                              type={t}
                              value={c[k]}
                              onChange={(e) =>
                                setKids((ks) =>
                                  ks.map((x) =>
                                    x.key === c.key
                                      ? { ...x, [k]: e.target.value }
                                      : x,
                                  ),
                                )
                              }
                              className={input}
                            />
                          </label>
                        ))}
                      </div>
                      <CareQuestions child={c} onChange={(patch) => setKids((ks) => ks.map((x) => (x.key === c.key ? { ...x, ...patch } : x)))} />
                    </div>
                  ),
                )}
                <button
                  onClick={() =>
                    setKids((ks) => [
                      ...ks,
                      {
                        key: `new-${Date.now()}`,
                        existingId: null,
                        firstName: "",
                        lastName: "",
                        birthDate: "",
                        ...NO_CARE,
                        include: true,
                      },
                    ])
                  }
                  className="text-[0.9rem] text-blue underline-offset-4 hover:underline"
                >
                  + Add {savedChildren.length ? "a new child" : "another child"}
                </button>
                {needed > 1 && chosen.length < needed ? (
                  <p className="border-l-2 border-blue/40 pl-3 text-[0.88rem] text-ink-soft">
                    You’ve chosen {needed} spots at the same time, so {savedChildren.length ? "choose or add" : "add the name and date of birth for"} {needed} children
                    {chosen.length ? ` (${needed - chosen.length} more to go)` : ""}. Added a spot by mistake?{" "}
                    <button onClick={onClose} className="text-blue underline underline-offset-4">
                      Go back to your selection
                    </button>{" "}
                    and remove it.
                  </p>
                ) : null}
                {ageProblem && !unfinished && chosen.length >= needed ? (
                  <p role="alert" className="border-l-2 border-oxblood/50 pl-3 text-[0.88rem] text-oxblood">
                    {ageProblem}{" "}
                    <button onClick={onClose} className="underline underline-offset-4">
                      Go back to your selection
                    </button>
                  </p>
                ) : null}
                {!unfinished && chosen.length && !chosen.every(careDone) ? (
                  <p className="border-l-2 border-blue/40 pl-3 text-[0.88rem] text-ink-soft">Please answer the allergy and medication questions for each child (and add the details for any “Yes”) to continue.</p>
                ) : null}
                {unfinished ? (
                  <p className="border-l-2 border-oxblood/40 pl-3 text-[0.88rem] text-oxblood">Add a first name and date of birth for each child, or remove the extra form.</p>
                ) : null}
              </div>
              {/* The sibling discount, from the moment a second child is chosen. */}
              {sibling.percent > 0 ? (
                siblingSaving > 0 ? (
                  <div className="mt-6 rounded-xl border border-[#2c6447]/25 bg-[#e6f0ea] px-4 py-3 text-[0.9rem] text-[#2c6447]" aria-live="polite">
                    <p>
                      <span className="font-medium">Sibling discount applied:</span> {sibling.percent}% off each additional child on the same day. You save {usd(siblingSaving)}.
                    </p>
                    <p className="mt-1 text-[0.82rem]">It works with coupon codes too: add yours on the last step.</p>
                  </div>
                ) : chosen.length === 1 ? (
                  <p className="mt-5 text-[0.85rem] text-ink-soft">Bringing a sibling too? Each additional child gets {sibling.percent}% off, on top of any coupon code.</p>
                ) : null
              ) : null}
            </div>
          ) : step === 1 ? (
            <div id="ck-details" className="scroll-mt-6">
              <h2 className="display text-[2rem]">Your details</h2>
              {guardian ? (
                <p className="mt-4 text-ink-soft">
                  Booking as{" "}
                  <span className="text-ink">
                    {guardian.firstName} {guardian.lastName}
                  </span>{" "}
                  ({guardian.email}).
                </p>
              ) : null}
              {guardian && !guardian.phone?.trim() ? (
                <label className="mt-6 block max-w-sm">
                  <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">Mobile</span>
                  <input type="tel" autoComplete="tel" value={adult.phone} onChange={(e) => setAdult((g) => ({ ...g, phone: e.target.value }))} className={input} />
                  <span className="mt-1 block text-[0.78rem] text-ink-soft">We don’t have a phone number for you yet. We’ll save it to your Family Portal.</span>
                </label>
              ) : null}
              {guardian ? null : (
                <>
                  <p className="mt-2 text-ink-soft">
                    New to Yalla? Your Family Portal opens as soon as you check out, so you can manage your bookings any time.
                  </p>
                  {mustSignIn ? (
                    <div className="mt-6">
                      <CheckoutSignIn email={adult.email} required onSignedIn={afterSignIn} />
                    </div>
                  ) : null}
                  <div className="mt-8 grid gap-6 sm:grid-cols-2">
                    {(
                      [
                        ["firstName", "First name", "text", "given-name"],
                        ["lastName", "Last name", "text", "family-name"],
                        ["email", "Email", "email", "email"],
                        ["phone", "Mobile", "tel", "tel"],
                      ] as const
                    ).map(([k, l, t, ac]) => (
                      <label key={k} className="block">
                        <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">
                          {l}
                        </span>
                        <input
                          type={t}
                          autoComplete={ac}
                          value={adult[k]}
                          onChange={(e) => {
                            setAdult((g) => ({ ...g, [k]: e.target.value }));
                            if (k === "email") setMustSignIn(false);
                          }}
                          className={input}
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div>
              <h2 className="display text-[2rem]">Review</h2>
              <p className="mt-2 text-ink-soft">
                Check each day, choose who it’s for and add any extras. Remove anything you don’t want to book.
              </p>
              {skipped.length ? (
                <p className="mt-4 border-l-2 border-oxblood/40 pl-3 text-[0.85rem] text-oxblood">
                  Not included, as none of the children you chose are in its age range:{" "}
                  {skipped.map((s) => `${s.title.split(" · ")[0]} on ${fmtDate(s.localDate, "EEE, MMM d")}`).join(", ")}.
                </p>
              ) : null}
              <ul className="mt-6 space-y-3">
                {shownSessions.map((s, idx) => (
                  <li key={s.id}>
                    {idx === 0 || shownSessions[idx - 1].localDate !== s.localDate ? (
                      <p className={`eyebrow text-[0.62rem] text-blue ${idx === 0 ? "" : "pt-4"} pb-1`}>{fmtDate(s.localDate, "EEEE, MMMM d")}</p>
                    ) : null}
                    <div className="border border-line bg-paper p-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <p className="display text-[1.25rem]">{s.title}</p>
                      <span className="font-serif text-[0.95rem]">
                        {s.kind === FAMILY_RATE.kind
                          ? `${usd(s.priceCents)} per child · family rate applies`
                          : s.halfPriceCents != null
                            ? `${usd(s.priceCents)} full day · ${usd(s.halfPriceCents)} half day`
                            : `${usd(s.priceCents)}${spotsOf(s.id) > 1 ? ` × ${spotsOf(s.id)}` : ""}`}
                      </span>
                    </div>
                    {attendanceOf(s.programSlug) ? (
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.82rem] text-ink-soft">
                        <AttendanceTag slug={s.programSlug} />
                        {attendanceOf(s.programSlug) === "onsite" ? "You’ll stay onsite in our coworking space for the whole day, full or half." : "You’re free to head out. Just keep your phone nearby."}
                      </p>
                    ) : null}
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-[0.82rem] text-ink-soft">
                        {fmtTime(s.startsAt)} – {fmtTime(s.endsAt)}
                      </p>
                      {onSpots ? (
                        <button
                          type="button"
                          onClick={() => onSpots(s.id, 0)}
                          aria-label={`Remove ${s.title} on ${fmtDate(s.localDate, "EEEE, MMMM d")}`}
                          className="inline-flex items-center gap-1.5 text-[0.78rem] text-ink-soft underline-offset-4 hover:text-oxblood hover:underline"
                        >
                          <svg viewBox="0 0 12 12" aria-hidden className="h-2.5 w-2.5" stroke="currentColor" strokeWidth="1.4">
                            <path d="M2 2l8 8M10 2L2 10" />
                          </svg>
                          Remove
                        </button>
                      ) : null}
                    </div>
                    {spotsOf(s.id) > 0 ? (
                      <div className="mt-3 space-y-2">
                        {Array.from({ length: spotsOf(s.id) }, (_, i) => (
                          <div key={i} className="flex items-center gap-3">
                            <span className="w-14 shrink-0 text-[0.75rem] tracking-[0.12em] text-ink-soft uppercase">{spotsOf(s.id) > 1 ? `Child ${i + 1}` : "For"}</span>
                            <select
                              aria-label={`Child for spot ${i + 1}, ${s.title}`}
                              value={slots[s.id]?.[i] ?? ""}
                              onChange={(e) =>
                                setSlots((sl) => {
                                  const arr = [...(sl[s.id] ?? Array<string>(spotsOf(s.id)).fill(""))];
                                  arr[i] = e.target.value;
                                  return { ...sl, [s.id]: arr };
                                })
                              }
                              className={`h-10 min-w-0 flex-1 rounded-full border bg-paper px-4 text-[0.88rem] ${slots[s.id]?.[i] ? "border-ink/25" : "border-oxblood/50"}`}
                            >
                              <option value="">Choose a child</option>
                              {chosen
                                .filter((c) => eligible(s, c))
                                .map((c) => (
                                  <option key={c.key} value={c.key}>
                                    {c.firstName}
                                  </option>
                                ))}
                            </select>
                            {onSpots && spotsOf(s.id) > 1 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSlots((sl) => ({ ...sl, [s.id]: (sl[s.id] ?? []).filter((_, j) => j !== i) }));
                                  onSpots(s.id, spotsOf(s.id) - 1);
                                }}
                                aria-label={`Remove child ${i + 1} from ${s.title}`}
                                className="text-[0.75rem] text-ink-soft underline-offset-4 hover:text-oxblood hover:underline"
                              >
                                Remove child
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {chosen.map((c) => {
                        const ok = eligible(s, c);
                        const on = ok && isOn(s.id, c.key);
                        return (
                          <button
                            key={c.key}
                            disabled={!ok}
                            aria-pressed={on}
                            onClick={() =>
                              setAssign((a) => {
                                const cur = a[s.id] ?? chosen.map((x) => x.key);
                                return {
                                  ...a,
                                  [s.id]: on
                                    ? cur.filter((k) => k !== c.key)
                                    : [...cur, c.key],
                                };
                              })
                            }
                            className={`rounded-full border px-3.5 py-1.5 text-[0.8rem] transition-all ${on ? "border-ink bg-ink text-chalk" : "border-ink/20"} ${!ok ? "cursor-not-allowed opacity-40" : ""}`}
                          >
                            {c.firstName}
                            {!ok ? " · outside age range" : ""}
                          </button>
                        );
                      })}
                    </div>
                    )}
                    {(() => {
                      // Extras for the grown-up (e.g. coworking): one choice per session,
                      // kept on every child coming so it survives changes to who's coming.
                      const forFamily = addonsFor(s.kind, s.programSlug).filter((a) => a.perFamily);
                      const coming = chosen.filter((c) => eligible(s, c) && isOn(s.id, c.key));
                      if (!forFamily.length || !coming.length) return null;
                      return (
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.82rem]">
                          <span className="text-ink-soft">{forFamily[0].prompt ?? "Staying?"}</span>
                          {forFamily.map((a) => {
                            const on = coming.some((c) => extrasOf(extras, s, c.key).includes(a.key));
                            return (
                              <label key={a.key} className="inline-flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={() =>
                                    setExtras((e) => ({
                                      ...e,
                                      [s.id]: Object.fromEntries(
                                        coming.map((c) => {
                                          const cur = extrasOf(e, s, c.key).filter((k) => k !== a.key);
                                          return [c.key, on ? cur : [...cur, a.key]];
                                        }),
                                      ),
                                    }))
                                  }
                                  className="h-4 w-4 accent-[var(--color-blue)]"
                                />
                                <span>
                                  {a.label} <span className="text-ink-soft">({a.time})</span> +{usd(a.priceCents)}
                                  {a.note ? <span className="block text-[0.76rem] text-ink-soft">{a.note}</span> : null}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      );
                    })()}
                    {addonsFor(s.kind, s.programSlug).filter((a) => !a.perFamily).length
                      ? chosen
                          .filter((c) => eligible(s, c) && isOn(s.id, c.key))
                          .map((c) => (
                            <div
                              key={c.key}
                              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.82rem]"
                            >
                              {addonsFor(s.kind, s.programSlug).some((a) => a.dayLength) ? (
                                <>
                                  <span className="text-ink-soft">{c.firstName}:</span>
                                  {[null, ...addonsFor(s.kind, s.programSlug).filter((a) => a.dayLength)].map((a) => {
                                    const half = extrasOf(extras, s, c.key).includes(a?.key ?? "__none");
                                    const anyHalf = addonsFor(s.kind, s.programSlug).some((x) => x.dayLength && extrasOf(extras, s, c.key).includes(x.key));
                                    const on = a ? half : !anyHalf;
                                    return (
                                      <button
                                        key={a?.key ?? "full"}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() => {
                                          if (on) return;
                                          if (a) toggleExtra(s.id, c.key, a.key);
                                          else for (const x of addonsFor(s.kind, s.programSlug).filter((y) => y.dayLength && extrasOf(extras, s, c.key).includes(y.key))) toggleExtra(s.id, c.key, x.key);
                                        }}
                                        className={`rounded-full border px-3.5 py-1.5 transition-all ${on ? "border-ink bg-ink text-chalk" : "border-ink/20 hover:border-ink"}`}
                                      >
                                        {a ? a.label : "Full day"} <span className={on ? "text-chalk/70" : "text-ink-soft"}>{a ? a.time : "8:30am – 4:30pm"}</span> · {usd(a ? (s.halfPriceCents ?? s.priceCents) : s.priceCents)}
                                      </button>
                                    );
                                  })}
                                </>
                              ) : (
                              <span className="text-ink-soft">
                                Extras for {c.firstName}:
                              </span>
                              )}
                              {addonsFor(s.kind, s.programSlug).filter((a) => !a.perFamily && !a.dayLength && addonOk(s, a, c.key)).map((a) => (
                                <label
                                  key={a.key}
                                  className="inline-flex cursor-pointer items-center gap-2"
                                >
                                  <input
                                    type="checkbox"
                                    checked={(
                                      extrasOf(extras, s, c.key)
                                    ).includes(a.key)}
                                    onChange={() =>
                                      toggleExtra(s.id, c.key, a.key)
                                    }
                                    className="h-4 w-4 accent-[var(--color-blue)]"
                                  />
                                  {a.label}{" "}
                                  <span className="text-ink-soft">
                                    ({a.time})
                                  </span>{" "}
                                  +{usd(a.priceCents)}
                                </label>
                              ))}
                            </div>
                          ))
                      : null}
                    </div>
                  </li>
                ))}
              </ul>
              {onSpots ? (
                <button type="button" onClick={onClose} className="mt-4 text-[0.85rem] text-blue underline-offset-4 hover:underline">
                  + Add more days
                </button>
              ) : null}

              {slotProblem ? (
                <p role="alert" className="mt-5 border-l-2 border-oxblood/50 pl-3 text-[0.88rem] text-oxblood">
                  {slotProblem}
                </p>
              ) : null}
              <div className="mt-6 border-t border-line pt-5">
                <label htmlFor="coupon" className="eyebrow text-[0.6rem] text-ink-soft">
                  Coupon code
                </label>
                {coupon ? (
                  <p className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[0.92rem]">
                    <span>
                      <span className="font-medium">{coupon.code}</span> · {coupon.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCoupon(null);
                        setCouponInput("");
                      }}
                      className="text-[0.85rem] text-ink-soft underline underline-offset-4 hover:text-ink"
                    >
                      Remove
                    </button>
                  </p>
                ) : (
                  <div className="mt-2 flex gap-2">
                    <input
                      id="coupon"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (couponInput.trim()) applyCoupon();
                        }
                      }}
                      autoComplete="off"
                      autoCapitalize="characters"
                      placeholder="Enter code"
                      className="h-11 min-w-0 flex-1 border border-line bg-chalk px-3 text-[0.95rem] uppercase placeholder:normal-case"
                    />
                    <button
                      type="button"
                      onClick={applyCoupon}
                      disabled={!couponInput.trim() || checkingCoupon}
                      className="h-11 shrink-0 rounded-full border border-ink px-5 text-[0.88rem] transition-colors hover:bg-ink hover:text-chalk disabled:opacity-40"
                    >
                      {checkingCoupon ? "Checking…" : "Apply"}
                    </button>
                  </div>
                )}
                {couponError ? (
                  <p role="alert" className="mt-2 text-[0.85rem] text-oxblood">
                    {couponError}
                  </p>
                ) : null}
                {coupon && !couponSaving ? <p className="mt-2 text-[0.85rem] text-ink-soft">This code doesn’t apply to the sessions you’ve chosen.</p> : null}
              </div>
              {siblingSaving > 0 || couponSaving > 0 ? (
                <dl className="mt-6 space-y-1.5 text-[0.95rem]">
                  <div className="flex justify-between">
                    <dt className="text-ink-soft">Before discount</dt>
                    <dd>{usd(grossTotal)}</dd>
                  </div>
                  {siblingSaving > 0 ? (
                    <div className="flex justify-between text-blue">
                      <dt>Sibling discount ({sibling.percent}% off each additional child)</dt>
                      <dd>−{usd(siblingSaving)}</dd>
                    </div>
                  ) : null}
                  {couponSaving > 0 ? (
                    <div className="flex justify-between text-blue">
                      <dt>Coupon {coupon?.code}</dt>
                      <dd>−{usd(couponSaving)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {hasBalance ? (
                <fieldset className="mt-6 space-y-2 border-t border-line pt-4 text-[0.92rem]">
                  <legend className="eyebrow pt-4 text-[0.6rem] text-ink-soft">Pay with your balances</legend>
                  {(wallet?.creditCents ?? 0) > 0 ? (
                    <label className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1" checked={useWallet} disabled={walletNet <= 0} onChange={(e) => setUseWallet(e.target.checked)} />
                      <span>
                        Apply my Yalla Wallet{walletNet > 0 ? <> · <strong className="font-medium">{usd(walletUse)}</strong> of {usd(wallet!.creditCents)}</> : <> ({usd(wallet!.creditCents)})</>}
                      </span>
                    </label>
                  ) : null}
                  {(wallet?.passCents ?? 0) > 0 ? (
                    <label className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1" checked={usePass} disabled={circleNet <= 0} onChange={(e) => setUsePass(e.target.checked)} />
                      <span>
                        Apply my Circle balance{circleNet > 0 ? <> · <strong className="font-medium">{usd(passUse)}</strong> of {usd(wallet!.passCents)}</> : <> ({usd(wallet!.passCents)})</>}
                      </span>
                    </label>
                  ) : null}
                  {eligibleNet <= 0 ? (
                    <p className="text-[0.82rem] text-ink-soft">{ineligibleReason(ineligibleInCart[0]?.kind)} Your balance stays in your account for your next booking.</p>
                  ) : ineligibleInCart.length ? (
                    <p className="text-[0.82rem] text-ink-soft">Balances apply to the eligible items only; {ineligibleInCart.length === 1 ? ineligibleInCart[0].programName : "the other items"} {ineligibleInCart.length === 1 ? "is" : "are"} paid by card.</p>
                  ) : null}
                </fieldset>
              ) : null}
              {fromPass > 0 || memberSaving > 0 ? (
                <dl className="mt-4 space-y-1.5 text-[0.95rem]">
                  <div className="flex justify-between">
                    <dt className="text-ink-soft">Booking subtotal</dt>
                    <dd>{usd(total)}</dd>
                  </div>
                  {walletUse > 0 ? (
                    <div className="flex justify-between text-blue">
                      <dt>Paid from Yalla Wallet</dt>
                      <dd>−{usd(walletUse)}</dd>
                    </div>
                  ) : null}
                  {passUse > 0 ? (
                    <div className="flex justify-between text-blue">
                      <dt>Paid from Circle balance</dt>
                      <dd>−{usd(passUse)}</dd>
                    </div>
                  ) : null}
                  {memberSaving > 0 ? (
                    <>
                      <div className="flex justify-between text-ink-soft">
                        <dt>Remaining amount</dt>
                        <dd>{usd(total - fromPass)}</dd>
                      </div>
                      <div className="flex justify-between text-blue">
                        <dt>Circle member savings ({memberPercent}%)</dt>
                        <dd>−{usd(memberSaving)}</dd>
                      </div>
                    </>
                  ) : null}
                  <div className="flex items-baseline justify-between border-t border-line pt-3">
                    <dt className="text-ink-soft">Due today</dt>
                    <dd className="display text-[1.6rem]">{usd(total - fromPass - memberSaving)}</dd>
                  </div>
                  <div className="flex justify-between text-[0.82rem] text-ink-soft">
                    <dt>Left afterwards</dt>
                    <dd>
                      {(wallet?.creditCents ?? 0) > 0 ? `Yalla Wallet ${usd((wallet?.creditCents ?? 0) - walletUse)}` : ""}
                      {(wallet?.creditCents ?? 0) > 0 && (wallet?.passCents ?? 0) > 0 ? " · " : ""}
                      {(wallet?.passCents ?? 0) > 0 ? `Circle balance ${usd((wallet?.passCents ?? 0) - passUse)}` : ""}
                    </dd>
                  </div>
                </dl>
              ) : (
                <>
                  <div className="mt-6 flex items-baseline justify-between">
                    <span className="text-ink-soft">Total due today</span>
                    <span className="display text-[1.6rem]">{usd(total)}</span>
                  </div>
                  {circleTotal > 0 && !memberPercent && !(wallet?.passCents ?? 0) ? (
                    <p className="mt-2 text-right text-[0.8rem] text-ink-soft">
                      Circle members get extra credit every month, and save on care beyond it.{" "}
                      <Link href="/circle" className="text-blue underline underline-offset-4">
                        Explore Yalla Circle
                      </Link>
                    </p>
                  ) : null}
                </>
              )}
              {familySaving > 0 ? (
                <p className="mt-1 text-right text-[0.8rem] text-blue">
                  After Hours family rate: {usd(FAMILY_RATE.familyCents)} for up
                  to {FAMILY_RATE.childrenIncluded} children, +
                  {usd(FAMILY_RATE.extraChildCents)} each additional child
                </p>
              ) : null}
              <p className="mt-2 text-[0.78rem] text-ink-soft">
                Spots are held for you while you pay. Payment is confirmed
                securely by our payment provider.
              </p>

              <div className="mt-10">
                {agreements === null && agreementsFailed ? (
                  <div className="border border-oxblood/30 bg-oxblood/5 p-4 text-[0.88rem] text-ink">
                    <p>We couldn’t load the agreements just now.</p>
                    <button type="button" onClick={() => setAgreementsTry((n) => n + 1)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[0.85rem] text-chalk hover:bg-blue">
                      Try again
                    </button>
                    <p className="mt-3 text-[0.8rem] text-ink-soft">Still not loading? Refresh the page. Your children and details are saved on this device.</p>
                  </div>
                ) : agreements === null ? (
                  <p className="text-[0.88rem] text-ink-soft">
                    Checking required agreements…
                  </p>
                ) : agreements.length === 0 ? null : (
                  <div className="space-y-6">
                    <h3 className="display text-[1.5rem]">Agreements</h3>
                    <p className="text-[0.82rem] text-ink-soft">
                      {agreements.every((a) => a.perBooking)
                        ? "These are required before booking, and cover the days in this booking."
                        : "These are required before booking. Most stay on file once signed, so you won’t be asked again until they expire."}
                    </p>
                    {agreements.map((a) => {
                      const k = sigKey(a);
                      const s = signatures[k] ?? { text: "", consent: false };
                      const forChild = a.childKey
                        ? chosen.find((c) => c.key === a.childKey)?.firstName
                        : null;
                      return (
                        <div
                          key={k}
                          id={`ck-agr-${k}`}
                          className={`scroll-mt-6 border bg-paper p-5 transition-colors ${missingShown && blocker()?.target === `ck-agr-${k}` ? "border-oxblood/60 ring-2 ring-oxblood/20" : "border-line"}`}
                        >
                          <p className="display text-[1.15rem]">
                            {a.title}
                            {forChild ? (
                              <span className="text-ink-soft">
                                {" "}
                                · for {forChild}
                              </span>
                            ) : null}
                          </p>
                          <p className="eyebrow mt-1 text-[0.55rem] text-ink-soft">
                            Version {a.version}
                          </p>
                          {a.perBooking ? null : a.validForMonths ? (
                            <p className="mt-1 text-[0.78rem] text-ink-soft">Signed once and kept on file for {a.validForMonths === 12 ? "one year" : `${a.validForMonths} months`}.</p>
                          ) : null}
                          {a.completableOnline && a.fields ? (
                            <>
                              <AgreementFields fields={a.fields} answers={formAnswers[k] ?? {}} onAnswer={(id, x) => setAnswer(k, id, x)} links={!!guardian} />
                              <label className="mt-4 block">
                                <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">Type your full name to sign</span>
                                <input
                                  value={s.text}
                                  onChange={(e) => {
                                    const text = e.target.value;
                                    setSignatures((x) => ({ ...x, [k]: { consent: x[k]?.consent ?? false, text } }));
                                  }}
                                  className={input}
                                />
                              </label>
                              <label className="mt-3 flex items-start gap-2.5 text-[0.85rem]">
                                <input
                                  type="checkbox"
                                  checked={s.consent}
                                  onChange={(e) => {
                                    const consent = e.target.checked;
                                    setSignatures((x) => ({ ...x, [k]: { text: x[k]?.text ?? "", consent } }));
                                  }}
                                  className="mt-1 h-4 w-4"
                                />
                                I agree that my drawn signature, initials and typed name are my electronic signature on this agreement.
                              </label>
                              {agreementProblem(a) && (Object.keys(formAnswers[k] ?? {}).length > 0 || s.consent) ? (
                                <p className="mt-2 text-[0.8rem] text-oxblood">{agreementProblem(a)}</p>
                              ) : null}
                            </>
                          ) : a.completableOnline ? (
                            <>
                              <div className="mt-3 max-h-40 overflow-y-auto border border-line bg-chalk p-3 text-[0.82rem] whitespace-pre-wrap text-ink-soft">
                                {a.body}
                              </div>
                              {a.requiresSignature ? (
                                <label className="mt-4 block">
                                  <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">
                                    Type your full name to sign
                                  </span>
                                  <input
                                    value={s.text}
                                    onChange={(e) => {
                                      const text = e.target.value;
                                      setSignatures((x) => ({
                                        ...x,
                                        [k]: {
                                          consent: x[k]?.consent ?? false,
                                          text,
                                        },
                                      }));
                                    }}
                                    className={input}
                                  />
                                </label>
                              ) : null}
                              <label className="mt-3 flex items-start gap-2.5 text-[0.85rem]">
                                <input
                                  type="checkbox"
                                  checked={s.consent}
                                  onChange={(e) => {
                                    const consent = e.target.checked;
                                    setSignatures((x) => ({
                                      ...x,
                                      [k]: { text: x[k]?.text ?? "", consent },
                                    }));
                                  }}
                                  className="mt-1 h-4 w-4"
                                />
                                {a.requiresSignature
                                  ? "I’ve read this and agree to sign electronically."
                                  : "I confirm this information."}
                              </label>
                            </>
                          ) : (
                            <p className="mt-3 text-[0.85rem] text-oxblood">
                              This needs a document from you. Please contact
                              Yalla before booking.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {(() => {
          // Leaving mid-checkout asks first; otherwise a "what's missing" message (after pressing the
          // button, following what's still missing), a refusal from the server, or the gentle hint.
          if (confirmClose)
            return (
              <div className="border-t border-line bg-paper px-6 py-4 sm:px-10" role="alertdialog" aria-label="Leave checkout?">
                <p className="text-[0.9rem] text-ink">Leave checkout? Your signature and initials will need to be added again.</p>
                <div className="mt-3 flex gap-3">
                  <button type="button" onClick={() => setConfirmClose(false)} className="h-10 rounded-full bg-ink px-5 text-[0.85rem] text-chalk hover:bg-blue">
                    Keep going
                  </button>
                  <button type="button" onClick={onClose} className="h-10 px-3 text-[0.85rem] text-ink-soft hover:text-ink">
                    Leave
                  </button>
                </div>
              </div>
            );
          const live = missingShown ? blocker() : null;
          const text = missingShown ? live?.text : error?.text;
          const target = missingShown ? live?.target : null;
          if (text)
            return (
              <div role="alert" className="border-t border-oxblood/20 bg-oxblood/[0.06] px-6 py-3 text-[0.88rem] leading-snug text-oxblood sm:px-10">
                {text}
                {target ? (
                  <button type="button" onClick={() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" })} className="ml-2 underline underline-offset-2">
                    Show me
                  </button>
                ) : null}
              </div>
            );
          const hint = step === 2 && !canNext && !pending ? stillNeeded() : null;
          return hint ? (
            <p className="border-t border-line px-6 py-3 text-[0.82rem] text-oxblood sm:px-10" aria-live="polite">
              {hint}
            </p>
          ) : null;
        })()}
        <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-10">
          <button
            onClick={() => {
              setError(null);
              setMissingShown(false);
              if (step === 0) onClose();
              else setStep(step - 1);
            }}
            className="h-12 px-2 text-[0.9rem] text-ink-soft hover:text-ink"
          >
            {step === 0 ? "Cancel" : "Back"}
          </button>
          {chosen.length && step < steps.length - 1 ? (
            <div className="min-w-0 flex-1 text-right text-[0.85rem] leading-snug" aria-live="polite">
              <span className="text-ink-soft">Total </span>
              <span className="font-medium text-ink">{usd(total)}</span>
              {siblingSaving > 0 ? <span className="block text-[0.75rem] text-[#2c6447]">includes sibling discount −{usd(siblingSaving)}</span> : null}
            </div>
          ) : null}
          <button
            disabled={pending}
            aria-disabled={!canNext}
            onClick={async () => {
              setError(null);
              setMissingShown(false);
              // Not ready yet: say exactly what's missing and take them to it.
              const b = blocker();
              if (!canNext || b) {
                showBlocker(b ?? { text: "Something on this step still needs your attention." });
                return;
              }
              // Anyone with a Family Portal signs in before going on, so they book with their saved details.
              if (step === 1 && !guardian) {
                setCheckingEmail(true);
                const r = await portalEmailCheckAction(adult.email).catch(() => ({ hasPortal: false }));
                setCheckingEmail(false);
                if (r.hasPortal) {
                  setMustSignIn(true);
                  return;
                }
              }
              if (step < steps.length - 1) setStep(step + 1);
              else submit();
            }}
            className={`h-12 rounded-full bg-ink px-8 text-[0.9rem] text-chalk transition-colors duration-500 hover:bg-blue disabled:cursor-wait disabled:opacity-60 ${canNext ? "" : "opacity-45"}`}
          >
            {pending
              ? "Holding your spots…"
              : checkingEmail
                ? "Checking…"
              : step === steps.length - 1
                ? total - fromPass > 0
                  ? `Continue to payment`
                  : "Confirm booking"
                : "Continue"}
          </button>
        </div>
      </div>
    </div>
  );
}
