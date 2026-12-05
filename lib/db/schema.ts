/**
 * Yalla operations database (Postgres).
 *
 * Conventions
 * - Text ids (UUIDs) generated in the app; money in integer cents; times as timestamptz (UTC).
 * - Local operating dates (America/Los_Angeles) are stored separately as `date` where they matter.
 * - Statuses that mean different things stay in different columns: booking status, attendance,
 *   payment and paperwork are never folded together.
 * - Records with bookings, payments or signed paperwork are archived, not deleted.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").defaultNow().notNull();
const updatedAt = () => ts("updated_at").defaultNow().notNull();

/* ───────────────────────── Staff, roles & sessions ───────────────────────── */

export const roles = pgTable("roles", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const staffUsers = pgTable("staff_users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash"),
  roleId: text("role_id")
    .notNull()
    .references(() => roles.id),
  status: text("status").notNull().default("active"), // active | disabled
  mfaSecretEnc: text("mfa_secret_enc"),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  /** A new authenticator being set up; it only replaces the current one once a code from it is confirmed. */
  mfaPendingSecretEnc: text("mfa_pending_secret_enc"),
  /** Wrong two-step codes in a row; five locks the account for 15 minutes. */
  mfaFailedAttempts: integer("mfa_failed_attempts").notNull().default(0),
  /** The 30-second time step of the last accepted code, so a code can't be used twice. */
  mfaLastStep: integer("mfa_last_step"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  lastLoginAt: ts("last_login_at"),
  /** Team emails this person gets (see NOTICE_TOPICS in lib/ops/team-notices.ts). Set by an owner in Settings → Staff & roles. */
  notices: text("notices").array().notNull().default(sql`'{}'::text[]`),
  /** Yalla Flex cohorts this person is part of (e.g. "wildflowers"): they're emailed about drop-ins to them. */
  flexCohorts: text("flex_cohorts").array().notNull().default(sql`'{}'::text[]`),
  /** Days of the week they work (0 = Sunday … 6 = Saturday). Team emails only go to them on these days; empty means every day. */
  workdays: integer("workdays").array().notNull().default(sql`'{}'::integer[]`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const staffSessions = pgTable(
  "staff_sessions",
  {
    id: id(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    mfaVerified: boolean("mfa_verified").notNull().default(false),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastSeenAt: ts("last_seen_at").defaultNow().notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [index("staff_sessions_staff_idx").on(t.staffId)],
);

/** Password reset & staff invitation tokens (stored hashed). */
export const authTokens = pgTable("auth_tokens", {
  id: id(),
  staffId: text("staff_id")
    .notNull()
    .references(() => staffUsers.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // password_reset | invite
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    at: ts("at").defaultNow().notNull(),
    actorType: text("actor_type").notNull(), // staff | family | system | webhook
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(), // e.g. booking.cancel
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    /** Field-level before/after with sensitive values redacted. */
    changes: jsonb("changes"),
    ip: text("ip"),
  },
  (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_at_idx").on(t.at)],
);

/* ───────────────────────── Settings, locations, cohorts ───────────────────────── */

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

/**
 * FAQ entries saved by staff (Admin → FAQs). Each row replaces the starting entry with the same id
 * in content/faq.ts, or adds a new one, so a question is only ever written once.
 */
export const faqEntries = pgTable("faq_entries", {
  id: text("id").primaryKey(),
  question: text("question").notNull(),
  answer: text("answer").notNull().default(""),
  policy: text("policy"),
  category: text("category").notNull(),
  alsoIn: text("also_in").array().notNull().default(sql`'{}'::text[]`),
  pages: jsonb("pages").$type<Record<string, number>>().notNull().default({}),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status").notNull().default("draft"), // published | draft | archived
  needs: text("needs"),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

export const locations = pgTable("locations", {
  id: id(),
  name: text("name").notNull(),
  address: text("address"),
  arrivalInstructions: text("arrival_instructions"),
  timezone: text("timezone").notNull().default("America/Los_Angeles"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const cohorts = pgTable("cohorts", {
  id: id(),
  name: text("name").notNull(),
  minAgeMonths: integer("min_age_months"),
  maxAgeMonths: integer("max_age_months"),
  ratio: text("ratio"),
  maxSize: integer("max_size"),
  locationId: text("location_id").references(() => locations.id),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

/** Shared capacity across programs using the same room or staffing. */
export const capacityPools = pgTable("capacity_pools", {
  id: id(),
  name: text("name").notNull(),
  capacity: integer("capacity").notNull(),
  locationId: text("location_id").references(() => locations.id),
  description: text("description"),
  createdAt: createdAt(),
});

/* ───────────────────────── Programs ───────────────────────── */

export const programs = pgTable("programs", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // membership | drop_in | nature | camp | weekend | happening | parents_night | private_event
  tagline: text("tagline"),
  description: text("description"),
  imageUrl: text("image_url"),
  locationId: text("location_id").references(() => locations.id),
  arrivalInstructions: text("arrival_instructions"),
  minAgeMonths: integer("min_age_months"),
  maxAgeMonths: integer("max_age_months"),
  parentPresence: text("parent_presence").notNull().default("not_required"), // required | optional | not_required
  bookingUnit: text("booking_unit").notNull().default("per_child"), // per_child | per_family | per_adult | private_event
  bookingMode: text("booking_mode").notNull().default("instant"), // instant | request | enroll | inquire
  seriesMode: text("series_mode").notNull().default("individual"), // individual | full_series | either
  status: text("status").notNull().default("draft"), // draft | published | paused | archived
  defaultCapacity: integer("default_capacity"),
  showRemaining: boolean("show_remaining").notNull().default(true),
  lowAvailabilityThreshold: integer("low_availability_threshold").notNull().default(2),
  waitlistEnabled: boolean("waitlist_enabled").notNull().default(true),
  waitlistAutoOffer: boolean("waitlist_auto_offer").notNull().default(false),
  offerWindowHours: integer("offer_window_hours").notNull().default(24),
  /** How far ahead families may book (days). null = no limit. */
  advanceBookingDays: integer("advance_booking_days"),
  /** Yalla Circle priority booking: next week's sessions open at the weekly release, to Circle families first (Settings → Yalla Circle). */
  weeklyRelease: boolean("weekly_release").notNull().default(false),
  /** How long before a session starts booking closes, in minutes (e.g. 30 for camp). */
  minNoticeMinutes: integer("min_notice_minutes").notNull().default(0),
  cancellationDeadlineHours: integer("cancellation_deadline_hours"),
  priceCents: integer("price_cents"),
  priceUnit: text("price_unit").notNull().default("session"), // session | series | hour | month | event
  depositCents: integer("deposit_cents"),
  /** Yalla Circle: whether Circle balance (and the member saving) can be used for it, and whether balances may be spent on it. Both default off; set in Admin → Yalla Circle → Eligible services. */
  playPassEligible: boolean("play_pass_eligible").notNull().default(false),
  walletRedemptionAllowed: boolean("wallet_redemption_allowed").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: ts("archived_at"),
});

export const programCohorts = pgTable(
  "program_cohorts",
  {
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.programId, t.cohortId] })],
);

/** Price table entries (e.g. Club Yalla tuition by cohort/days, Flex rates by cohort). */
export const programPrices = pgTable("program_prices", {
  id: id(),
  programId: text("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  amountCents: integer("amount_cents").notNull(),
  unit: text("unit").notNull(), // session | month | series | event
  cohortId: text("cohort_id").references(() => cohorts.id),
  dayLength: text("day_length"), // full | half
  daysPerWeek: integer("days_per_week"),
  active: boolean("active").notNull().default(true),
});

/* ───────────────────────── Scheduling ───────────────────────── */

/** A repeating weekly schedule (or a camp's run of days) that generates sessions. */
export const scheduleSeries = pgTable("schedule_series", {
  id: id(),
  programId: text("program_id")
    .notNull()
    .references(() => programs.id),
  title: text("title"),
  weekdays: integer("weekdays").array().notNull(), // 0 = Sunday
  /** Monthly repeat: only the nth matching weekday of each month (1–4, or 5 = last). null = every week. */
  monthWeek: integer("month_week"),
  startTime: text("start_time").notNull(), // HH:MM local
  endTime: text("end_time").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  capacity: integer("capacity").notNull(),
  hardCapacity: integer("hard_capacity"),
  locationId: text("location_id").references(() => locations.id),
  cohortId: text("cohort_id").references(() => cohorts.id),
  capacityPoolId: text("capacity_pool_id").references(() => capacityPools.id),
  /** Age group for these sessions, overriding the program's age range (e.g. After Hours groups). */
  minAgeMonths: integer("min_age_months"),
  maxAgeMonths: integer("max_age_months"),
  /** Whole series must be booked together (e.g. a camp week). */
  bookAsSeries: boolean("book_as_series").notNull().default(false),
  priceCents: integer("price_cents"),
  bookingOpensAt: ts("booking_opens_at"),
  bookingClosesAt: ts("booking_closes_at"),
  createdAt: createdAt(),
  archivedAt: ts("archived_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id),
    seriesId: text("series_id").references(() => scheduleSeries.id),
    title: text("title"),
    localDate: date("local_date").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    capacity: integer("capacity").notNull(),
    /** Licensing/staffing ceiling that even an authorized override cannot exceed. */
    hardCapacity: integer("hard_capacity"),
    reservedSpots: integer("reserved_spots").notNull().default(0),
    /**
     * Yalla Circle: spots within capacity set aside for Circle families (never extra spots). Families without an
     * active membership can't take them until the unused-spot release (Settings → Yalla Circle).
     */
    circleSpots: integer("circle_spots").notNull().default(0),
    locationId: text("location_id").references(() => locations.id),
    cohortId: text("cohort_id").references(() => cohorts.id),
    capacityPoolId: text("capacity_pool_id").references(() => capacityPools.id),
    /** Age group for this session, overriding the program's age range. */
    minAgeMonths: integer("min_age_months"),
    maxAgeMonths: integer("max_age_months"),
    status: text("status").notNull().default("scheduled"), // scheduled | closed | cancelled
    /** Detached from its series: later "all"/"future" edits skip it. */
    isException: boolean("is_exception").notNull().default(false),
    priceCents: integer("price_cents"),
    bookingOpensAt: ts("booking_opens_at"),
    bookingClosesAt: ts("booking_closes_at"),
    notes: text("notes"),
    /** Yalla Circle override for this session: null follows the program. */
    playPassEligible: boolean("play_pass_eligible"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sessions_program_start_idx").on(t.programId, t.startsAt),
    index("sessions_date_idx").on(t.localDate),
    index("sessions_series_idx").on(t.seriesId),
  ],
);

/**
 * Yalla Flex, per day: how many Early Bird (8:00–8:30am) seats staff have opened. Null means staff
 * haven't said yet (treated as none); 0 means no Early Bird that day.
 */
export const flexDays = pgTable("flex_days", {
  localDate: date("local_date").primaryKey(),
  earlyBirdSeats: integer("early_bird_seats"),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

export const blackoutDates = pgTable("blackout_dates", {
  id: id(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  locationId: text("location_id").references(() => locations.id),
  programId: text("program_id").references(() => programs.id),
  reason: text("reason").notNull(),
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

/* ───────────────────────── Families & children ───────────────────────── */

export const families = pgTable("families", {
  id: id(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"), // active | archived
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  communicationPrefs: jsonb("communication_prefs").notNull().default({ email: true, sms: false }),
  providerCustomerId: text("provider_customer_id"),
  isSample: boolean("is_sample").notNull().default(false),
  /** When the Yalla Flex first-day welcome email went out (once per family, ever). */
  flexWelcomeSentAt: ts("flex_welcome_sent_at"),
  /** When this family's Camp Yalla first-day welcome went out (once per family). */
  campWelcomeSentAt: ts("camp_welcome_sent_at"),
  /** The family's 4-digit check-in code for the lobby kiosk (everything except Flex and Club Yalla). */
  checkinCode: text("checkin_code").unique(),
  /** When the evening-of-first-Flex-day thank-you (with a return-visit code) went out. Once per family. */
  flexThankYouSentAt: ts("flex_thank_you_sent_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: ts("archived_at"),
});

export const guardians = pgTable(
  "guardians",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    relationship: text("relationship"),
    isPrimary: boolean("is_primary").notNull().default(false),
    canBook: boolean("can_book").notNull().default(true),
    canViewBilling: boolean("can_view_billing").notNull().default(false),
    canViewSensitive: boolean("can_view_sensitive").notNull().default(false),
    portalAccess: boolean("portal_access").notNull().default(true),
    /** Family Portal password (scrypt). Null until the guardian sets one. */
    passwordHash: text("password_hash"),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: ts("locked_until"),
    /** When they confirmed their email (by an invitation or the confirmation email). */
    emailVerifiedAt: ts("email_verified_at"),
    /** When a new family first opened their portal straight from their booking confirmation (allowed once). */
    portalClaimedAt: ts("portal_claimed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("guardians_email_idx").on(sql`lower(${t.email})`)],
);

export const children = pgTable(
  "children",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    preferredName: text("preferred_name"),
    birthDate: date("birth_date").notNull(),
    cohortId: text("cohort_id").references(() => cohorts.id),
    /**
     * Yalla Flex cohort hold (a FLEX_GROUPS key, e.g. "seedlings"): set by staff for longtime drop-in
     * families. While set, the child books Flex days in this cohort only, whatever their age, and
     * can't book any other Flex cohort until staff release the hold (lib/booking/flex-hold.ts).
     */
    flexHold: text("flex_hold"),
    flexHoldSetAt: ts("flex_hold_set_at"),
    flexHoldSetBy: text("flex_hold_set_by"),
    /** Family-provided care information. */
    allergies: text("allergies"),
    medicalNotes: text("medical_notes"),
    careNotes: text("care_notes"),
    infoUpdatedAt: ts("info_updated_at"),
    infoUpdatedBy: text("info_updated_by"),
    /** Staff-only notes, gated by permission. */
    staffNotes: text("staff_notes"),
    staffNotesUpdatedAt: ts("staff_notes_updated_at"),
    staffNotesUpdatedBy: text("staff_notes_updated_by"),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [index("children_family_idx").on(t.familyId)],
);

export const emergencyContacts = pgTable("emergency_contacts", {
  id: id(),
  familyId: text("family_id")
    .notNull()
    .references(() => families.id),
  childId: text("child_id").references(() => children.id),
  name: text("name").notNull(),
  relationship: text("relationship"),
  phone: text("phone").notNull(),
  priority: integer("priority").notNull().default(1),
  updatedAt: updatedAt(),
});

export const authorizedPickups = pgTable("authorized_pickups", {
  id: id(),
  familyId: text("family_id")
    .notNull()
    .references(() => families.id),
  /** null = authorized for every child in the family. */
  childId: text("child_id").references(() => children.id),
  name: text("name").notNull(),
  relationship: text("relationship"),
  phone: text("phone"),
  /** A restricted person must NOT collect the child. */
  isRestricted: boolean("is_restricted").notNull().default(false),
  restrictionNote: text("restriction_note"),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

export const familyNotes = pgTable("family_notes", {
  id: id(),
  familyId: text("family_id")
    .notNull()
    .references(() => families.id),
  childId: text("child_id").references(() => children.id),
  bookingId: text("booking_id"),
  body: text("body").notNull(),
  visibility: text("visibility").notNull().default("staff"), // staff | care
  authorId: text("author_id"),
  authorName: text("author_name"),
  createdAt: createdAt(),
});

/* ───────────────────────── Memberships (Club Yalla) ───────────────────────── */

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    childId: text("child_id")
      .notNull()
      .references(() => children.id),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id),
    cohortId: text("cohort_id")
      .notNull()
      .references(() => cohorts.id),
    weekdays: integer("weekdays").array().notNull(),
    dayLength: text("day_length").notNull().default("full"), // full | half
    earlyBird: boolean("early_bird").notNull().default(false),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on"),
    status: text("status").notNull().default("upcoming"), // upcoming | active | paused | ended
    priceCents: integer("price_cents").notNull(),
    billingFrequency: text("billing_frequency").notNull().default("monthly"), // monthly | weekly | term
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("memberships_cohort_idx").on(t.cohortId)],
);

export const membershipChanges = pgTable("membership_changes", {
  id: id(),
  membershipId: text("membership_id")
    .notNull()
    .references(() => memberships.id),
  effectiveOn: date("effective_on").notNull(),
  changes: jsonb("changes").notNull(),
  status: text("status").notNull().default("planned"), // planned | applied | cancelled
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

export const membershipExceptions = pgTable(
  "membership_exceptions",
  {
    id: id(),
    membershipId: text("membership_id")
      .notNull()
      .references(() => memberships.id),
    date: date("date").notNull(),
    kind: text("kind").notNull(), // absence | closure | pause | makeup
    /** Only true when the configured policy allows releasing the spot for resale. */
    releasesSpot: boolean("releases_spot").notNull().default(false),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("membership_exception_day_idx").on(t.membershipId, t.date)],
);

/* ───────────────────────── Bookings ───────────────────────── */

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    reference: text("reference").notNull().unique(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    status: text("status").notNull(), // held | pending_payment | requested | confirmed | cancelled | expired | needs_attention
    source: text("source").notNull().default("public"), // public | admin | waitlist
    /** Made by a family with an active Yalla Circle membership (counts toward the session's Circle spots). */
    circleMember: boolean("circle_member").notNull().default(false),
    holdExpiresAt: ts("hold_expires_at"),
    createdByStaffId: text("created_by_staff_id"),
    cancelledAt: ts("cancelled_at"),
    cancelReason: text("cancel_reason"),
    /** A coupon code the family entered at checkout (Billing → Discounts). */
    discountId: text("discount_id").references((): AnyPgColumn => discounts.id),
    /** A Yalla Flex waitlist offer: the spot is reserved for the chain, not this booking (see waitlist_chains). */
    waitlistChainId: text("waitlist_chain_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("bookings_family_idx").on(t.familyId), index("bookings_status_idx").on(t.status)],
);

export const bookingItems = pgTable(
  "booking_items",
  {
    id: id(),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    childId: text("child_id").references(() => children.id),
    adults: integer("adults").notNull().default(0),
    spots: integer("spots").notNull().default(1),
    status: text("status").notNull(), // held | confirmed | cancelled | moved
    attendance: text("attendance").notNull().default("expected"), // expected | present | absent | no_show | late_cancel | excused
    priceCents: integer("price_cents"),
    /**
     * How a cancelled (or missed) item was settled by the cancellation engine (lib/billing/reconcile.ts):
     * released (nothing owed; what was paid returns to the Yalla Wallet) | forfeited (late cancel or no-show: the
     * payment is kept) | yalla (Yalla cancelled: the family chooses credit or a refund) | review (waiting for an admin).
     * Null for attending items, and for items cancelled before the engine existed (their value is left as it was).
     */
    financialOutcome: text("financial_outcome"),
    /** The item this one replaced when a booking was moved to another session, so its price history follows it. */
    movedFromItemId: text("moved_from_item_id"),
    /** Optional extras for this child on this day, e.g. Camp Yalla Early Bird or late stay (see lib/booking/addons.ts). */
    addons: text("addons").array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    cancelledAt: ts("cancelled_at"),
  },
  (t) => [index("booking_items_session_idx").on(t.sessionId, t.status), index("booking_items_child_idx").on(t.childId)],
);

/**
 * Carts: what visitors have added on the public site but not booked yet, so staff can see demand
 * (Admin → Carts & checkouts). The id is a random one the visitor's browser makes; nothing personal
 * is kept unless the visitor is signed in to the Family Portal, when the cart is linked to their
 * family. A cart left alone for 7 days is removed (the browser forgets it then too).
 */
export type SavedCartItem = { id: string; spots: number; extras: string[]; flexible?: boolean };

export const carts = pgTable(
  "carts",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id").references(() => families.id, { onDelete: "set null" }),
    items: jsonb("items").$type<SavedCartItem[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("carts_updated_idx").on(t.updatedAt)],
);

/**
 * Extras a family adds to a day already booked (e.g. a second grown-up coworking), from the Family
 * Portal. Each is paid by its own invoice and joins the booking item once that payment succeeds.
 */
export const bookingExtras = pgTable(
  "booking_extras",
  {
    id: id(),
    bookingItemId: text("booking_item_id")
      .notNull()
      .references(() => bookingItems.id),
    addonKey: text("addon_key").notNull(),
    priceCents: integer("price_cents").notNull(),
    invoiceId: text("invoice_id").notNull(),
    status: text("status").notNull().default("pending"), // pending | added | void
    createdAt: createdAt(),
    addedAt: ts("added_at"),
  },
  (t) => [index("booking_extras_invoice_idx").on(t.invoiceId)],
);

export const bookingEvents = pgTable(
  "booking_events",
  {
    id: id(),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id),
    at: ts("at").defaultNow().notNull(),
    actorName: text("actor_name"),
    type: text("type").notNull(),
    detail: jsonb("detail"),
  },
  (t) => [index("booking_events_booking_idx").on(t.bookingId)],
);

/** Explicit, recorded capacity overrides (never past hard capacity). */
export const capacityOverrides = pgTable("capacity_overrides", {
  id: id(),
  sessionId: text("session_id")
    .notNull()
    .references(() => sessions.id),
  bookingId: text("booking_id").references(() => bookings.id),
  staffId: text("staff_id").notNull(),
  extraSpots: integer("extra_spots").notNull(),
  reason: text("reason").notNull(),
  createdAt: createdAt(),
});

/** The lobby kiosk's check-in screen, opened by staff from Admin for one day (see lib/ops/checkin.ts). */
export const kioskSessions = pgTable("kiosk_sessions", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  startedBy: text("started_by").notNull(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  createdAt: createdAt(),
});

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: id(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    childId: text("child_id")
      .notNull()
      .references(() => children.id),
    bookingItemId: text("booking_item_id").references(() => bookingItems.id),
    membershipId: text("membership_id").references(() => memberships.id),
    status: text("status").notNull().default("expected"), // expected | checked_in | checked_out | absent
    checkedInAt: ts("checked_in_at"),
    checkedInBy: text("checked_in_by"),
    checkedOutAt: ts("checked_out_at"),
    checkedOutBy: text("checked_out_by"),
    collectedByPickupId: text("collected_by_pickup_id"),
    collectedByName: text("collected_by_name"),
    notes: text("notes"),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("attendance_session_child_idx").on(t.sessionId, t.childId)],
);

/* ───────────────────────── Waitlist ───────────────────────── */

export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: id(),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id),
    sessionId: text("session_id").references(() => sessions.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    childIds: text("child_ids").array().notNull().default(sql`'{}'::text[]`),
    partySize: integer("party_size").notNull().default(1),
    status: text("status").notNull().default("waiting"), // waiting | offered | accepted | expired | declined | removed
    offeredAt: ts("offered_at"),
    offerExpiresAt: ts("offer_expires_at"),
    offerBookingId: text("offer_booking_id"),
    /** The Yalla Flex waitlist spot this family was offered (see waitlist_chains). */
    chainId: text("chain_id"),
    /** Yalla Flex: the day length they're waiting for (full | half). An offer is held at this length. */
    dayLength: text("day_length"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("waitlist_session_idx").on(t.sessionId, t.status)],
);

/* ───────────────────────── Forms, waivers & documents ───────────────────────── */

export const formTemplates = pgTable("form_templates", {
  id: id(),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("form"), // waiver | form | policy | upload
  description: text("description"),
  perChild: boolean("per_child").notNull().default(true),
  requiresSignature: boolean("requires_signature").notNull().default(false),
  frequency: text("frequency").notNull().default("once"), // once | periodic | per_booking
  validForMonths: integer("valid_for_months"),
  enforcement: text("enforcement").notNull().default("before_attendance"), // blocks_booking | before_attendance | informational
  currentVersionId: text("current_version_id"),
  status: text("status").notNull().default("active"), // active | archived
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Published versions are immutable. Edits create a new version. */
export const formVersions = pgTable(
  "form_versions",
  {
    id: id(),
    templateId: text("template_id")
      .notNull()
      .references(() => formTemplates.id),
    version: integer("version").notNull(),
    body: text("body").notNull(),
    fields: jsonb("fields").notNull().default([]),
    contentHash: text("content_hash").notNull(),
    /** Whether families who signed an earlier version must sign again. */
    requiresResign: boolean("requires_resign").notNull().default(true),
    status: text("status").notNull().default("published"), // published | superseded
    publishedAt: ts("published_at").defaultNow().notNull(),
    publishedBy: text("published_by"),
  },
  (t) => [uniqueIndex("form_versions_template_version_idx").on(t.templateId, t.version)],
);

export const formRequirements = pgTable("form_requirements", {
  id: id(),
  templateId: text("template_id")
    .notNull()
    .references(() => formTemplates.id),
  scope: text("scope").notNull(), // all | program | membership | family | child | session
  programId: text("program_id").references(() => programs.id),
  familyId: text("family_id").references(() => families.id),
  childId: text("child_id").references(() => children.id),
  sessionId: text("session_id").references(() => sessions.id),
  /** Narrow who it applies to: children within an age range (months, inclusive)... */
  minAgeMonths: integer("min_age_months"),
  maxAgeMonths: integer("max_age_months"),
  /** ...and children enrolled in or booked for these kinds of offering (empty = any). */
  programKinds: text("program_kinds").array().notNull().default(sql`'{}'::text[]`),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const documents = pgTable("documents", {
  id: id(),
  familyId: text("family_id").references(() => families.id),
  childId: text("child_id").references(() => children.id),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: text("uploaded_by"),
  createdAt: createdAt(),
});

export const formSubmissions = pgTable(
  "form_submissions",
  {
    id: id(),
    templateId: text("template_id")
      .notNull()
      .references(() => formTemplates.id),
    versionId: text("version_id")
      .notNull()
      .references(() => formVersions.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    childId: text("child_id").references(() => children.id),
    bookingId: text("booking_id").references(() => bookings.id),
    status: text("status").notNull(), // submitted | signed | superseded | rejected
    data: jsonb("data"),
    /** Snapshot of the exact text signed. */
    versionBody: text("version_body").notNull(),
    contentHash: text("content_hash").notNull(),
    signerGuardianId: text("signer_guardian_id").references(() => guardians.id),
    signerName: text("signer_name"),
    signerRelationship: text("signer_relationship"),
    signatureText: text("signature_text"),
    signedAt: ts("signed_at"),
    signerIp: text("signer_ip"),
    signerUserAgent: text("signer_user_agent"),
    documentId: text("document_id").references(() => documents.id),
    expiresOn: date("expires_on"),
    recordedByStaffId: text("recorded_by_staff_id"),
    createdAt: createdAt(),
  },
  (t) => [index("form_submissions_family_idx").on(t.familyId), index("form_submissions_child_idx").on(t.childId)],
);

/* ───────────────────────── Billing ───────────────────────── */

export const discounts = pgTable("discounts", {
  id: id(),
  code: text("code").unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // percent | fixed
  value: integer("value").notNull(), // percent (0-100) or cents
  programId: text("program_id").references(() => programs.id),
  /** The programs a code covers when it's more than one (e.g. Yalla Flex and Camp Yalla). Empty or null with no programId: every program. */
  programIds: text("program_ids").array(),
  siblingDiscount: boolean("sibling_discount").notNull().default(false),
  active: boolean("active").notNull().default(true),
  startsOn: date("starts_on"),
  endsOn: date("ends_on"),
  maxUses: integer("max_uses"),
  /** Each family can use the code once (e.g. a thank-you code for a return visit). */
  oncePerFamily: boolean("once_per_family").notNull().default(false),
  /** Only for a family's first booking of the programs it covers (no confirmed booking of them before). */
  firstBookingOnly: boolean("first_booking_only").notNull().default(false),
  createdAt: createdAt(),
});

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    number: text("number").notNull().unique(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    bookingId: text("booking_id").references(() => bookings.id),
    membershipId: text("membership_id").references(() => memberships.id),
    /** A paid workspace reservation (Book a Space). */
    spaceGroupId: text("space_group_id").references((): AnyPgColumn => spaceReservationGroups.id),
    status: text("status").notNull().default("open"), // draft | open | paid | void | uncollectible
    description: text("description"),
    issuedAt: ts("issued_at").defaultNow().notNull(),
    dueOn: date("due_on"),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("invoices_family_idx").on(t.familyId)],
);

/** Line items. Corrections are new "adjustment" lines — never edits to settled lines. */
export const invoiceLines = pgTable("invoice_lines", {
  id: id(),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoices.id),
  kind: text("kind").notNull(), // charge | discount | fee | tax | adjustment
  description: text("description").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitCents: integer("unit_cents").notNull(),
  amountCents: integer("amount_cents").notNull(),
  bookingItemId: text("booking_item_id"),
  /** The program a line belongs to when it isn't tied to a booking item (e.g. a late fee): decides balance eligibility. */
  programId: text("program_id"),
  /**
   * What kind of discount (or adjustment) a line is, which decides how a cancellation treats it
   * (lib/billing/discount-types.ts): sibling | family_rate | coupon | circle_saving | admin | reconciliation.
   */
  discountType: text("discount_type"),
  /** The cancellation reconciliation that added this line. */
  reconciliationId: text("reconciliation_id"),
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

export const payments = pgTable(
  "payments",
  {
    id: id(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    amountCents: integer("amount_cents").notNull(),
    method: text("method").notNull(), // card | offline_cash | offline_check | offline_other | credit (legacy account credit) | wallet (Yalla Wallet) | play_pass (Circle balance)
    status: text("status").notNull(), // pending | succeeded | failed | cancelled
    provider: text("provider").notNull(), // test | stripe | offline | credit
    providerRef: text("provider_ref"),
    checkoutRef: text("checkout_ref"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    failureReason: text("failure_reason"),
    disputeStatus: text("dispute_status"),
    recordedBy: text("recorded_by"),
    createdAt: createdAt(),
    succeededAt: ts("succeeded_at"),
    failedAt: ts("failed_at"),
  },
  (t) => [index("payments_invoice_idx").on(t.invoiceId), index("payments_checkout_idx").on(t.checkoutRef)],
);

export const refunds = pgTable("refunds", {
  id: id(),
  paymentId: text("payment_id")
    .notNull()
    .references(() => payments.id),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoices.id),
  amountCents: integer("amount_cents").notNull(),
  status: text("status").notNull(), // pending | succeeded | failed
  reason: text("reason").notNull(),
  providerRef: text("provider_ref"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  failureReason: text("failure_reason"),
  requestedBy: text("requested_by"),
  createdAt: createdAt(),
  completedAt: ts("completed_at"),
});

/**
 * When Yalla cancels a paid reservation, the family chooses: Yalla Wallet credit plus a bonus, or
 * a full refund to the original payment method (Policies & Terms).
 */
export const cancellationOffers = pgTable(
  "cancellation_offers",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    bookingId: text("booking_id").references(() => bookings.id),
    spaceGroupId: text("space_group_id"),
    itemIds: text("item_ids").array().notNull().default(sql`'{}'::text[]`),
    description: text("description").notNull(),
    reason: text("reason").notNull(),
    /** What was paid and can be returned. */
    amountCents: integer("amount_cents").notNull(),
    bonusPercent: integer("bonus_percent").notNull().default(5),
    status: text("status").notNull().default("pending"), // pending | credited | refunded
    creditedCents: integer("credited_cents"),
    refundedCents: integer("refunded_cents"),
    resolvedAt: ts("resolved_at"),
    resolvedBy: text("resolved_by"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("cancellation_offers_family_idx").on(t.familyId, t.status)],
);

/**
 * One run of the cancellation engine on a booking: what changed, the full before-and-after of every item's price,
 * the wallet credit, and whether it waits for an admin. Never edited after it's applied (an admin's resolution of a
 * review is recorded on it, and the money moves in a new run).
 */
export const bookingReconciliations = pgTable(
  "booking_reconciliations",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id),
    /** Repeated requests with the same key return the first result instead of crediting again. */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    kind: text("kind").notNull(), // cancel | no_show | exception | attendance | review_resolution
    status: text("status").notNull(), // applied | needs_review | resolved
    reason: text("reason").notNull(),
    actorType: text("actor_type").notNull(),
    actorName: text("actor_name").notNull(),
    /** The items this run changed and the outcome each was given. */
    changes: jsonb("changes").$type<{ itemId: string; outcome: string; eligible: boolean }[]>().notNull(),
    /** Every item's price before and after, with the discount adjustments (see ReconcileSnapshot). */
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    collectedCents: integer("collected_cents").notNull(),
    owedBeforeCents: integer("owed_before_cents").notNull(),
    owedAfterCents: integer("owed_after_cents").notNull(),
    creditCents: integer("credit_cents").notNull().default(0),
    /** Why it waits for an admin, when it does. */
    reviewReasons: text("review_reasons").array().notNull().default(sql`'{}'::text[]`),
    /** What the family was told (preview text), for the record. */
    familySummary: text("family_summary"),
    resolvedBy: text("resolved_by"),
    resolvedAt: ts("resolved_at"),
    resolutionNote: text("resolution_note"),
    createdAt: createdAt(),
  },
  (t) => [index("booking_reconciliations_booking_idx").on(t.bookingId), index("booking_reconciliations_status_idx").on(t.status)],
);

/** Late departures: the fee charged (or waived) for one child on one session. */
export const lateFees = pgTable(
  "late_fees",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    childId: text("child_id")
      .notNull()
      .references(() => children.id),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    minutesLate: integer("minutes_late").notNull(),
    amountCents: integer("amount_cents").notNull(),
    invoiceId: text("invoice_id").references(() => invoices.id),
    /** flagged: a late sign-out for an admin to review, not charged · charged: approved and invoiced · waived: dismissed or waived. */
    status: text("status").notNull().default("charged"), // flagged | charged | waived
    waivedBy: text("waived_by"),
    waivedReason: text("waived_reason"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("late_fees_child_session_idx").on(t.childId, t.sessionId)],
);

/**
 * Messages from the public website: tour requests, Club Yalla applications, event enquiries and
 * waitlist sign-ups. Each one lands in Admin → Inbox and is emailed to the team.
 */
export const enquiries = pgTable(
  "enquiries",
  {
    id: id(),
    kind: text("kind").notNull(), // tour | application | event | waitlist
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    /** Everything else they told us, as label → answer, in the order asked. */
    details: jsonb("details").$type<{ label: string; value: string }[]>().notNull().default([]),
    familyId: text("family_id").references(() => families.id),
    status: text("status").notNull().default("new"), // new | handled | archived
    note: text("note"),
    handledBy: text("handled_by"),
    handledAt: ts("handled_at"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("enquiries_status_idx").on(t.status, t.createdAt)],
);

/**
 * Group tour sign-ups (the 1st and 3rd Tuesday of each month at 4:30pm; see lib/ops/tours.ts). Prospective families
 * aren't Yalla families yet, so this stands alone. Private tours stay requests in the Inbox.
 */
export const tourRegistrations = pgTable(
  "tour_registrations",
  {
    id: id(),
    tourDate: text("tour_date").notNull(), // YYYY-MM-DD, Pacific
    name: text("name").notNull(),
    email: text("email").notNull(), // "" when staff added someone without one
    phone: text("phone"),
    childBirth: text("child_birth"), // date of birth or due date, YYYY-MM-DD
    interests: text("interests"),
    message: text("message"),
    status: text("status").notNull().default("confirmed"), // confirmed | cancelled
    attendance: text("attendance"), // attended | no_show, recorded by staff after the tour
    cancelledAt: ts("cancelled_at"),
    cancelledBy: text("cancelled_by"), // "family" or the staff member's name
    reminderSentAt: ts("reminder_sent_at"),
    ip: text("ip"),
    source: text("source").notNull().default("website"), // website | staff
    addedBy: text("added_by"),
    createdAt: createdAt(),
  },
  (t) => [index("tour_registrations_date_idx").on(t.tourDate, t.status), index("tour_registrations_email_idx").on(t.email)],
);

/**
 * A private tour offered to one family: staff choose a few times, the family picks one from a personal link
 * (see lib/ops/private-tours.ts).
 */
export const tourInvites = pgTable(
  "tour_invites",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    /** A personal line from staff, shown at the top of the email and the page. */
    note: text("note"),
    /** The times offered (ISO instants), earliest first. */
    options: jsonb("options").$type<string[]>().notNull(),
    minutes: integer("minutes").default(45).notNull(),
    status: text("status").notNull().default("open"), // open (no time chosen) | booked | cancelled (withdrawn by staff)
    chosenAt: ts("chosen_at"),
    childBirth: text("child_birth"),
    message: text("message"),
    bookedAt: ts("booked_at"),
    reminderSentAt: ts("reminder_sent_at"),
    cancelledAt: ts("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    attendance: text("attendance"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("tour_invites_status_idx").on(t.status, t.chosenAt)],
);

/** A group tour date that won't happen (a holiday, a closure), with the reason families are told. */
export const tourClosures = pgTable("tour_closures", {
  tourDate: text("tour_date").primaryKey(),
  reason: text("reason"),
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

/** Account credit ledger: positive = granted, negative = applied. */
export const credits = pgTable("credits", {
  id: id(),
  familyId: text("family_id")
    .notNull()
    .references(() => families.id),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull(),
  invoiceId: text("invoice_id").references(() => invoices.id),
  createdBy: text("created_by"),
  createdAt: createdAt(),
});

export const scheduledCharges = pgTable("scheduled_charges", {
  id: id(),
  familyId: text("family_id")
    .notNull()
    .references(() => families.id),
  membershipId: text("membership_id").references(() => memberships.id),
  description: text("description").notNull(),
  amountCents: integer("amount_cents").notNull(),
  scheduledFor: date("scheduled_for").notNull(),
  status: text("status").notNull().default("scheduled"), // scheduled | invoiced | skipped
  invoiceId: text("invoice_id").references(() => invoices.id),
  createdAt: createdAt(),
});

/** Provider webhook events, recorded once (idempotency). */
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(), // provider event id
  provider: text("provider").notNull(),
  type: text("type").notNull(),
  status: text("status").notNull().default("received"), // received | processed | failed | ignored
  error: text("error"),
  receivedAt: ts("received_at").defaultNow().notNull(),
  processedAt: ts("processed_at"),
});

/* ───────────────────────── Communications ───────────────────────── */

export const messageTemplates = pgTable("message_templates", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  /** Essential service messages are sent regardless of marketing preferences. */
  essential: boolean("essential").notNull().default(true),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

export const messages = pgTable(
  "messages",
  {
    id: id(),
    templateKey: text("template_key"),
    familyId: text("family_id").references(() => families.id),
    guardianId: text("guardian_id").references(() => guardians.id),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    mode: text("mode").notNull(), // test | live
    status: text("status").notNull(), // queued | captured | sent | delivered | failed
    relatedType: text("related_type"),
    relatedId: text("related_id"),
    providerRef: text("provider_ref"),
    error: text("error"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    sentAt: ts("sent_at"),
    // Reported by Postmark (webhook): delivered to the recipient's mail server, opened (a tracking image loaded), bounced.
    deliveredAt: ts("delivered_at"),
    firstOpenedAt: ts("first_opened_at"),
    lastOpenedAt: ts("last_opened_at"),
    openCount: integer("open_count").default(0).notNull(),
    bouncedAt: ts("bounced_at"),
  },
  (t) => [index("messages_family_idx").on(t.familyId), index("messages_related_idx").on(t.relatedType, t.relatedId), index("messages_provider_ref_idx").on(t.providerRef)],
);

/* ───────────────────────── Family portal sign-in ───────────────────────── */

/** Passwordless sign-in links for guardians (stored hashed, single use, short-lived). */
export const familyAuthTokens = pgTable("family_auth_tokens", {
  id: id(),
  guardianId: text("guardian_id")
    .notNull()
    .references(() => guardians.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  /** sign_in (20 minutes) or confirm_email (7 days; also confirms the address). */
  purpose: text("purpose").notNull().default("sign_in"),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

/**
 * An invitation from Yalla to create a Family Portal account (e.g. after a tour request). Without an
 * invitation, a family gets an account only by booking and paying. Single use; expires in 14 days.
 */
export const familyInvites = pgTable("family_invites", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  email: text("email").notNull(),
  name: text("name"),
  /** Set when the invitation is for a guardian Yalla already has (e.g. added by staff). */
  guardianId: text("guardian_id").references(() => guardians.id, { onDelete: "cascade" }),
  enquiryId: text("enquiry_id"),
  invitedBy: text("invited_by").notNull(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

/** Each guardian signs in separately; access to billing/sensitive data follows their own flags. */
export const familySessions = pgTable(
  "family_sessions",
  {
    id: id(),
    guardianId: text("guardian_id")
      .notNull()
      .references(() => guardians.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: createdAt(),
    lastSeenAt: ts("last_seen_at").defaultNow().notNull(),
    expiresAt: ts("expires_at").notNull(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [index("family_sessions_guardian_idx").on(t.guardianId)],
);

/* ───────────────────────── Workspaces (Book a Space) ───────────────────────── */

/** Individually reservable workspaces. What families see comes from here, not from code. */
export const workspaces = pgTable("workspaces", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(), // private_office | phone_booth | private_desk
  summary: text("summary").notNull().default(""),
  description: text("description"),
  amenities: text("amenities").array().notNull().default(sql`'{}'::text[]`),
  photos: text("photos").array().notNull().default(sql`'{}'::text[]`),
  capacity: integer("capacity").notNull().default(1),
  active: boolean("active").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  /** Which ways it can be booked: complimentary | half_day | full_day | week | hourly. */
  bookingTypes: text("booking_types").array().notNull().default(sql`'{}'::text[]`),
  complimentaryEligible: boolean("complimentary_eligible").notNull().default(false),
  /** Per-weekday opening hours that override the house hours, e.g. {"1":["08:30","16:30"]}. Null = house hours. */
  hours: jsonb("hours"),
  minNoticeMinutes: integer("min_notice_minutes").notNull().default(0),
  maxAdvanceDays: integer("max_advance_days").notNull().default(60),
  timezone: text("timezone").notNull().default("America/Los_Angeles"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Prices by booking type, for one workspace or a whole category. New prices are new rows with an
 * effective date; reservations keep a snapshot of the price they were booked at.
 */
export const workspaceRates = pgTable(
  "workspace_rates",
  {
    id: id(),
    workspaceId: text("workspace_id").references(() => workspaces.id),
    category: text("category"),
    bookingType: text("booking_type").notNull(), // half_day | full_day | week | hourly (price per hour)
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    effectiveFrom: date("effective_from").notNull(),
    effectiveUntil: date("effective_until"),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("workspace_rates_lookup_idx").on(t.bookingType, t.effectiveFrom)],
);

/** Closures and holds that make a workspace (or every workspace, when workspaceId is null) unavailable. */
export const workspaceBlocks = pgTable(
  "workspace_blocks",
  {
    id: id(),
    workspaceId: text("workspace_id").references(() => workspaces.id),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    kind: text("kind").notNull(), // maintenance | private_event | internal | unavailable | other
    reason: text("reason"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    removedAt: ts("removed_at"),
    removedBy: text("removed_by"),
  },
  (t) => [index("workspace_blocks_time_idx").on(t.startsAt, t.endsAt)],
);

/** One reservation as the family sees it: a single interval, or every day of a weekly booking. */
export const spaceReservationGroups = pgTable(
  "space_reservation_groups",
  {
    id: id(),
    reference: text("reference").notNull().unique(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    bookingType: text("booking_type").notNull(), // complimentary | half_day | full_day | week | hourly
    status: text("status").notNull(), // held | pending_payment | confirmed | cancelled | expired | needs_attention
    totalCents: integer("total_cents").notNull().default(0),
    currency: text("currency").notNull().default("usd"),
    complimentaryMinutes: integer("complimentary_minutes").notNull().default(0),
    /** The rate and policy in force when booked, so receipts stay accurate after changes. */
    priceSnapshot: jsonb("price_snapshot"),
    policySnapshot: jsonb("policy_snapshot"),
    holdExpiresAt: ts("hold_expires_at"),
    source: text("source").notNull().default("portal"), // portal | admin
    createdByGuardianId: text("created_by_guardian_id").references(() => guardians.id),
    createdByStaff: text("created_by_staff"),
    staffNote: text("staff_note"),
    cancelledAt: ts("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancellationReason: text("cancellation_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("space_groups_family_idx").on(t.familyId), index("space_groups_status_idx").on(t.status)],
);

/** The actual time a workspace is occupied. Weekly bookings have one row per operating day. */
export const spaceReservations = pgTable(
  "space_reservations",
  {
    id: id(),
    groupId: text("group_id")
      .notNull()
      .references(() => spaceReservationGroups.id),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    localDate: date("local_date").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    status: text("status").notNull(), // held | confirmed | cancelled | expired
    holdExpiresAt: ts("hold_expires_at"),
    complimentaryMinutes: integer("complimentary_minutes").notNull().default(0),
    priceCents: integer("price_cents").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("space_res_workspace_time_idx").on(t.workspaceId, t.startsAt),
    index("space_res_family_date_idx").on(t.familyId, t.localDate),
    index("space_res_group_idx").on(t.groupId),
  ],
);

/** Staff exceptions to complimentary workspace time: grant it, take it away, or change the daily minutes. */
export const spaceEntitlements = pgTable(
  "space_entitlements",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    mode: text("mode").notNull(), // grant | revoke
    dailyMinutes: integer("daily_minutes"),
    effectiveFrom: date("effective_from"),
    effectiveUntil: date("effective_until"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: createdAt(),
    archivedAt: ts("archived_at"),
  },
  (t) => [index("space_entitlements_family_idx").on(t.familyId)],
);

/* ───────────────────────── Yalla Circle ───────────────────────── */

/**
 * Membership offerings. A plan row is never repriced: changing a price or allocation creates a new
 * row (and Stripe price), so existing members keep exactly what they signed up for.
 */
export const playPassPlans = pgTable("play_pass_plans", {
  id: id(),
  /** play | gather | belong — stable across versions. */
  tier: text("tier").notNull(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull(),
  allocationCents: integer("allocation_cents").notNull(),
  minExperiences: integer("min_experiences").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Offered to new members. Retired versions keep serving the members on them. */
  active: boolean("active").notNull().default(true),
  /** Yalla Circle: a short highlight shown on the membership card (e.g. "Best value"). */
  badge: text("badge"),
  /** Stripe price id per mode, created on first use. */
  stripePriceTest: text("stripe_price_test"),
  stripePriceLive: text("stripe_price_live"),
  createdBy: text("created_by"),
  createdAt: createdAt(),
  retiredAt: ts("retired_at"),
});

/** One family's Circle subscription. A family has at most one that isn't ended. */
export const playPassSubscriptions = pgTable(
  "play_pass_subscriptions",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    planId: text("plan_id")
      .notNull()
      .references(() => playPassPlans.id),
    /** A tier change takes effect at the next renewal. */
    nextPlanId: text("next_plan_id").references(() => playPassPlans.id),
    status: text("status").notNull(), // pending | active | past_due | canceled | abandoned
    provider: text("provider").notNull(), // test | stripe
    checkoutRef: text("checkout_ref").unique(),
    customerRef: text("customer_ref"),
    subscriptionRef: text("subscription_ref").unique(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** 30 days' notice: the last day of membership, and when notice was given. */
    cancelEffectiveOn: date("cancel_effective_on"),
    cancelRequestedAt: ts("cancel_requested_at"),
    /** Prorated final charge on the 1st of the last month (null until worked out). */
    finalChargeCents: integer("final_charge_cents"),
    /** A downgrade, given 30 days' notice, starts with the first renewal on or after this date. */
    downgradeEffectiveOn: date("downgrade_effective_on"),
    /** A pause of up to 60 days (with 30 days' notice): paused from `pauseStartsOn`, back on `resumeOn`. */
    pauseStartsOn: date("pause_starts_on"),
    resumeOn: date("resume_on"),
    /** When the pause actually began with the billing provider (renewals are skipped while paused). */
    pauseAppliedAt: ts("pause_applied_at"),
    /** The provider has been told to bill the prorated final month. */
    finalPriceSet: boolean("final_price_set").notNull().default(false),
    /** First month: the share of the month remaining, applied identically to charge and allocation. */
    startDate: date("start_date").notNull(),
    prorationDays: integer("proration_days").notNull(),
    monthDays: integer("month_days").notNull(),
    initialChargeCents: integer("initial_charge_cents").notNull(),
    initialAllocationCents: integer("initial_allocation_cents").notNull(),
    nextRenewalOn: date("next_renewal_on"),
    termsVersion: text("terms_version").notNull(),
    termsAcceptedAt: ts("terms_accepted_at").notNull(),
    termsAcceptedBy: text("terms_accepted_by").notNull(),
    lastPaymentFailedAt: ts("last_payment_failed_at"),
    lastFailureReason: text("last_failure_reason"),
    canceledAt: ts("canceled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("play_pass_subs_family_idx").on(t.familyId),
    uniqueIndex("play_pass_subs_one_open_idx").on(t.familyId).where(sql`status in ('pending', 'active', 'past_due')`),
  ],
);

/**
 * A grant of stored value. Two separate financial accounts share this table and never mix:
 *
 * - `play_pass`: purchased Circle balance, added only from a successful membership payment. Never expires.
 * - `wallet`: Yalla Wallet credit (returned booking value, refunds taken as credit, Circle balance returned
 *   from a cancelled booking, corrections, compensation, and genuinely complimentary promotions).
 *
 * `source` says where the value came from and `paidOrigin` whether it represents paid (or unresolved) value.
 * Only a `promotional` Wallet grant issued with an approval basis and a disclosure can carry the
 * `promo_inactivity_24m` expiry policy; everything else has `expiryPolicy = "none"` and no `expiresOn`.
 */
export const walletAllocations = pgTable(
  "wallet_allocations",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    /** play_pass | wallet */
    account: text("account").notNull(),
    subscriptionId: text("subscription_id").references(() => playPassSubscriptions.id),
    planId: text("plan_id").references(() => playPassPlans.id),
    /** Legacy grant kind: initial | renewal | adjustment | credit. Superseded by `account` + `source`. */
    kind: text("kind").notNull(),
    /**
     * play_pass: membership_payment | paid_correction
     * wallet: booking_return (paid booking value returned) | play_pass_return (Circle-funded booking returned)
     *   | refund_credit (a refund taken as credit) | paid_correction | compensation | promotional | legacy_unknown
     */
    source: text("source").notNull(),
    /** Paid or unresolved value (true) vs genuinely complimentary promotional value (false). */
    paidOrigin: boolean("paid_origin").notNull().default(true),
    /** none | promo_inactivity_24m */
    expiryPolicy: text("expiry_policy").notNull().default("none"),
    periodStart: date("period_start").notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** What funded it, unique so the same event adds value once (a paid provider invoice, a refund, a staff request…). */
    sourceRef: text("source_ref").unique(),
    /** Only for `promo_inactivity_24m`: the last day (America/Los_Angeles) the promotional credit can be used. */
    expiresOn: date("expires_on"),
    /** Why the value was added, in words (required for staff-created grants). */
    reason: text("reason"),
    createdBy: text("created_by"),
    /** Provenance links. */
    originPaymentId: text("origin_payment_id"),
    originAllocationId: text("origin_allocation_id"),
    originBookingId: text("origin_booking_id"),
    originBookingItemId: text("origin_booking_item_id"),
    originInvoiceId: text("origin_invoice_id"),
    originRefundId: text("origin_refund_id"),
    /** A narrower restriction on a single grant (null = the standard eligibility rule). */
    restrictedProgramIds: text("restricted_program_ids").array(),
    /** Promotional grants only: the approval basis, who approved it and when its expiry disclosure was shown. */
    promoBasis: text("promo_basis"),
    promoApprovedBy: text("promo_approved_by"),
    promoDisclosedAt: ts("promo_disclosed_at"),
    reversedAt: ts("reversed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("wallet_allocations_family_idx").on(t.familyId, t.periodStart), index("wallet_allocations_account_idx").on(t.familyId, t.account)],
);

/**
 * The ledger for both accounts. Balance = sum of entries; nothing is ever edited. Every entry names the
 * grant it belongs to (and so its account); debits also name the booking item they paid for, so a
 * cancellation or refund can be traced back to the exact grants that funded it.
 */
export const walletEntries = pgTable(
  "wallet_entries",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    allocationId: text("allocation_id").references(() => walletAllocations.id),
    /** play_pass | wallet (the grant's account, kept on the entry for audits). */
    account: text("account"),
    kind: text("kind").notNull(), // allocation | credit | booking_debit | booking_refund | adjustment | expiration | expiration_reversal | payment_reversal | cash_redemption
    amountCents: integer("amount_cents").notNull(),
    bookingId: text("booking_id").references(() => bookings.id),
    bookingItemId: text("booking_item_id"),
    invoiceId: text("invoice_id").references(() => invoices.id),
    paymentId: text("payment_id").references(() => payments.id),
    reservationId: text("reservation_id"),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index("wallet_entries_family_idx").on(t.familyId, t.createdAt), index("wallet_entries_payment_idx").on(t.paymentId)],
);

/** Every correction made to the stored-value ledger by a migration or reconciliation, for the record. */
export const ledgerCorrections = pgTable("ledger_corrections", {
  id: id(),
  /** reclassified | expiry_removed | expiration_reversed | payment_relabeled | invoice_label_corrected | setting_removed */
  kind: text("kind").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  familyId: text("family_id"),
  amountCents: integer("amount_cents"),
  detail: text("detail").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
});

/** 60- and 30-day reminders about promotional Wallet credit, sent once per family, deadline and threshold. */
export const walletExpiryReminders = pgTable(
  "wallet_expiry_reminders",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    expiresOn: date("expires_on").notNull(),
    thresholdDays: integer("threshold_days").notNull(),
    amountCents: integer("amount_cents").notNull(),
    messageId: text("message_id"),
    sentAt: ts("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("wallet_expiry_reminders_once_idx").on(t.familyId, t.expiresOn, t.thresholdDays)],
);

/** Funds set aside while a booking is being paid for; released if the hold ends unpaid. */
export const walletReservations = pgTable(
  "wallet_reservations",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id),
    amountCents: integer("amount_cents").notNull(),
    /** The part of `amountCents` held from the Yalla Wallet (the rest is Circle balance). */
    creditCents: integer("credit_cents").notNull().default(0),
    status: text("status").notNull(), // held | captured | released
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    settledAt: ts("settled_at"),
  },
  (t) => [uniqueIndex("wallet_reservations_one_held_idx").on(t.bookingId).where(sql`status = 'held'`)],
);

/** Yalla Circle weekly releases: one row per week opened, with when Circle families were told. */
export const circleReleases = pgTable("circle_releases", {
  id: id(),
  /** The Monday of the week that opened. */
  weekStart: date("week_start").notNull().unique(),
  /** When Circle families could start booking it, and when everyone could. */
  memberOpensAt: ts("member_opens_at").notNull(),
  publicOpensAt: ts("public_opens_at").notNull(),
  emailedAt: ts("emailed_at"),
  recipients: integer("recipients").notNull().default(0),
  createdAt: createdAt(),
});

/** Provider invoices for memberships (renewal receipts, failures and billing history). */
export const playPassCharges = pgTable(
  "play_pass_charges",
  {
    id: id(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => playPassSubscriptions.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    invoiceRef: text("invoice_ref").notNull().unique(),
    chargeRef: text("charge_ref"),
    reason: text("reason").notNull(), // initial | renewal | upgrade | resume | other
    amountCents: integer("amount_cents").notNull(),
    status: text("status").notNull(), // pending | paid | failed | refunded | disputed
    /** For upgrade and resume charges: the plan it pays for and the balance it adds once paid. */
    planId: text("plan_id"),
    allocationCents: integer("allocation_cents"),
    periodStart: date("period_start"),
    failureReason: text("failure_reason"),
    refundedCents: integer("refunded_cents").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("play_pass_charges_sub_idx").on(t.subscriptionId)],
);

/**
 * Rate limiting: one row per attempt (sign-in, sign-in link, sign-up, booking hold…), keyed by a
 * one-way hash of the email or IP address, so no readable personal data is kept. Rows older than a
 * day are removed by the nightly housekeeping job.
 */
export const rateEvents = pgTable(
  "rate_events",
  {
    id: id(),
    bucket: text("bucket").notNull(),
    keyHash: text("key_hash").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("rate_events_lookup_idx").on(t.bucket, t.keyHash, t.createdAt)],
);

/**
 * A Yalla Flex spot that opened while families were waiting. It's reserved for the waitlist until
 * booking closes for the day (8:00am): each family in line is offered it in turn, 15 minutes apart,
 * and any family offered it can book it while it's still open. Capacity counts the chain's spots
 * once, whichever families hold offers.
 */
export const waitlistChains = pgTable(
  "waitlist_chains",
  {
    id: id(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id),
    spots: integer("spots").notNull().default(1),
    status: text("status").notNull().default("open"), // open | booked | closed
    nextHandoffAt: ts("next_handoff_at"),
    closesAt: ts("closes_at").notNull(),
    bookedBookingId: text("booked_booking_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("waitlist_chains_session_idx").on(t.sessionId), index("waitlist_chains_status_idx").on(t.status)],
);


/**
 * Club Yalla operations lists (Admin → Club Yalla operations): supplies to buy and maintenance to fix.
 * Supplies go needed → ordered → received; maintenance goes reported → in_progress → fixed.
 */
export const opsRequests = pgTable(
  "ops_requests",
  {
    id: id(),
    kind: text("kind").notNull(), // supply | maintenance
    title: text("title").notNull(),
    /** Supplies: how many or how much ("2 boxes", "a gallon"). */
    quantity: text("quantity"),
    /** Where it's needed or where the problem is (a room, a cohort, the play garden). */
    location: text("location"),
    notes: text("notes"),
    urgency: text("urgency").notNull().default("normal"), // normal | soon | urgent
    status: text("status").notNull(),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    closedAt: ts("closed_at"),
    closedByName: text("closed_by_name"),
  },
  (t) => [index("ops_requests_kind_idx").on(t.kind, t.status)],
);

/**
 * Who's on the team for a session. A team member with the "feed.post" permission sees those children's
 * profiles, posts to their day feed and messages their parents from 6pm the evening before the session
 * until 11:59pm on the day (lib/ops/day-feed.ts).
 */
export const sessionStaff = pgTable(
  "session_staff",
  {
    id: id(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "cascade" }),
    createdBy: text("created_by"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("session_staff_unique").on(t.sessionId, t.staffId), index("session_staff_staff_idx").on(t.staffId)],
);

/**
 * A child's day at Yalla, as families see it in the Family Portal on the day: photos, food, naps,
 * potty and messages between the team and the family. One row per entry.
 */
export const dayFeedEntries = pgTable(
  "day_feed_entries",
  {
    id: id(),
    childId: text("child_id")
      .notNull()
      .references(() => children.id),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    sessionId: text("session_id").references(() => sessions.id),
    /** The day it belongs to (Pacific). */
    localDate: date("local_date").notNull(),
    kind: text("kind").notNull(), // photo | food | nap | potty | message
    /** When it happened (a nap's start). */
    occurredAt: ts("occurred_at").notNull(),
    /** Kind-specific details: food {meal, items, amount}; nap {endedAt}; potty {type, result}; message {from}. */
    data: jsonb("data").$type<Record<string, string | null>>().notNull().default({}),
    note: text("note"),
    photoId: text("photo_id"),
    authorStaffId: text("author_staff_id"),
    authorGuardianId: text("author_guardian_id"),
    authorName: text("author_name").notNull(),
    createdAt: createdAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("day_feed_child_date_idx").on(t.childId, t.localDate), index("day_feed_family_date_idx").on(t.familyId, t.localDate)],
);

/**
 * One "money was added to your Yalla Wallet" email per credit transaction (lib/ops/wallet-credit-email.ts).
 * Recorded with the credit, keyed by the transaction (a retried request has the same key, so no second
 * email), and sent once the credit is saved. A failed send is retried; each attempt is logged in Messages.
 */
export const walletCreditNotices = pgTable(
  "wallet_credit_notices",
  {
    id: id(),
    familyId: text("family_id")
      .notNull()
      .references(() => families.id),
    /** The credit transaction: the wallet allocation's source, the refund, or the cancellation offer. */
    transactionKey: text("transaction_key").notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** Shown to the family exactly as written. */
    reason: text("reason").notNull(),
    attempts: integer("attempts").notNull().default(0),
    claimedAt: ts("claimed_at"),
    sentAt: ts("sent_at"),
    messageId: text("message_id"),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("wallet_credit_notices_key_idx").on(t.transactionKey), index("wallet_credit_notices_pending_idx").on(t.sentAt)],
);

/** Feed photos, resized in the browser before upload. Served only to the child's family and their team. */
export const dayFeedPhotos = pgTable("day_feed_photos", {
  id: id(),
  childId: text("child_id")
    .notNull()
    .references(() => children.id),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: createdAt(),
});

/* ───────────────────────── Finance: budgets and cash flow (Admin → Finance) ─────────────────────────
 * Separate from Yalla's booking and billing records. Money is integer cents. Only the single core owner
 * account (FINANCE_OWNER_EMAIL, see lib/finance/owner.ts) can read or change any of it.
 */

/** A financial entity: Personal, Phoenix House, Yalla (more can be added). */
export const finEntities = pgTable("fin_entities", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  /** A hex colour used to tell entities apart. */
  color: text("color").notNull().default("#6065f2"),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: ts("archived_at"),
  createdAt: createdAt(),
});

/** A bank (or card / cash) account that belongs to one entity. Forecasts are calculated per account. */
export const finAccounts = pgTable("fin_accounts", {
  id: id(),
  entityId: text("entity_id")
    .notNull()
    .references(() => finEntities.id),
  name: text("name").notNull(),
  /** checking | savings | credit_card | cash | other */
  kind: text("kind").notNull().default("checking"),
  institution: text("institution"),
  /** A balance to stay above (the cash reserve); 0 means "don't go below zero". */
  reserveCents: integer("reserve_cents").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: ts("archived_at"),
  createdAt: createdAt(),
});

/**
 * An actual balance entered for an account at a moment (a reconciliation). The latest one is the forecast's
 * starting point: anything that happened before it is already in the balance and is never counted again.
 */
export const finBalanceSnapshots = pgTable(
  "fin_balance_snapshots",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => finAccounts.id),
    balanceCents: integer("balance_cents").notNull(),
    /** When the balance was true. */
    asOf: ts("as_of").notNull(),
    /** That moment's calendar date in San Diego. */
    localDate: date("local_date").notNull(),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("fin_snapshots_account_idx").on(t.accountId, t.asOf)],
);

/** Budget categories (grouped). */
export const finCategories = pgTable("fin_categories", {
  id: id(),
  name: text("name").notNull(),
  /** income | payroll | loan | credit_card | rent_utilities | operating | variable | one_time | household | owner_contribution | transfer | other */
  group: text("group").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: ts("archived_at"),
});

/**
 * A monthly budget entry, e.g. "PH Brightwheel — $5,000 in December". It has no date of its own: it's scheduled by
 * splitting it into dated items (deposits or payments). Only the items affect daily balances, so the total and its
 * pieces are never counted twice; what isn't scheduled yet shows as "unscheduled".
 */
export const finBudgetLines = pgTable(
  "fin_budget_lines",
  {
    id: id(),
    entityId: text("entity_id")
      .notNull()
      .references(() => finEntities.id),
    /** Where its items go by default. */
    accountId: text("account_id").references(() => finAccounts.id),
    categoryId: text("category_id").references(() => finCategories.id),
    name: text("name").notNull(),
    /** in | out */
    direction: text("direction").notNull(),
    /** First day of the month it belongs to. */
    month: date("month").notNull(),
    /** The original plan (Budgeted). */
    budgetCents: integer("budget_cents").notNull().default(0),
    /** The current expectation (Forecasted). */
    forecastCents: integer("forecast_cents").notNull().default(0),
    /** imported | manual */
    source: text("source").notNull().default("manual"),
    /** Checked by the owner (vs imported or estimated). */
    verified: boolean("verified").notNull().default(false),
    estimate: boolean("estimate").notNull().default(false),
    importBatchId: text("import_batch_id"),
    /** The loan this line repays (its parts count toward the loan's balance). */
    loanId: text("loan_id"),
    /** A possible cost: it may or may not happen, so it counts nowhere (totals, deficit) until a part is given a date. */
    optional: boolean("optional").notNull().default(false),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("fin_lines_month_idx").on(t.entityId, t.month)],
);

/** A recurring transaction (payroll, loan payment, rent…). Its occurrences are worked out; edited ones are stored as items. */
export const finSeries = pgTable("fin_series", {
  id: id(),
  entityId: text("entity_id")
    .notNull()
    .references(() => finEntities.id),
  accountId: text("account_id")
    .notNull()
    .references(() => finAccounts.id),
  /** For transfers: the receiving account. */
  toAccountId: text("to_account_id").references(() => finAccounts.id),
  categoryId: text("category_id").references(() => finCategories.id),
  name: text("name").notNull(),
  /** in | out | transfer */
  direction: text("direction").notNull(),
  amountCents: integer("amount_cents").notNull(),
  /** daily | weekly | biweekly | semimonthly | monthly | quarterly | annually | every_n_days */
  frequency: text("frequency").notNull(),
  /** For every_n_days (and weekly/monthly multiples). */
  intervalN: integer("interval_n").notNull().default(1),
  /** semimonthly: e.g. [1, 15]; monthly/quarterly/annually: [day]; 31 means the month's last day. */
  daysOfMonth: integer("days_of_month").array(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  /** confirmed | expected | uncertain */
  certainty: text("certainty").notNull().default("expected"),
  /** account_transfer | owner_contribution | intercompany (transfers only) */
  transferKind: text("transfer_kind"),
  loanId: text("loan_id"),
  source: text("source").notNull().default("manual"),
  verified: boolean("verified").notNull().default(false),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: ts("archived_at"),
});

/**
 * A dated (or not yet dated) transaction: a deposit or payment split from a budget line, an edited occurrence of
 * a recurring series, a transfer, or a one-off. `status` separates what's expected (planned) from what actually
 * happened (actual: `actualCents` on `actualDate`). Actual records keep their own figures, so later forecast
 * changes never rewrite history.
 */
export const finItems = pgTable(
  "fin_items",
  {
    id: id(),
    entityId: text("entity_id")
      .notNull()
      .references(() => finEntities.id),
    accountId: text("account_id")
      .notNull()
      .references(() => finAccounts.id),
    toAccountId: text("to_account_id").references(() => finAccounts.id),
    /** in | out | transfer */
    direction: text("direction").notNull(),
    /** Forecasted amount. */
    amountCents: integer("amount_cents").notNull(),
    /** Forecasted date; null while it isn't scheduled. */
    date: date("date"),
    /** planned | actual | cancelled */
    status: text("status").notNull().default("planned"),
    actualCents: integer("actual_cents"),
    actualDate: date("actual_date"),
    /** When it was marked actual (to tell it apart from what a balance snapshot already includes). */
    actualRecordedAt: ts("actual_recorded_at"),
    description: text("description").notNull(),
    categoryId: text("category_id").references(() => finCategories.id),
    budgetLineId: text("budget_line_id").references(() => finBudgetLines.id),
    seriesId: text("series_id").references(() => finSeries.id),
    /** For an edited occurrence of a series: the date it was originally due. */
    occurrenceDate: date("occurrence_date"),
    /** The planned amount when it was first budgeted (for budget vs actual of one-offs). */
    budgetCents: integer("budget_cents"),
    /** confirmed | expected | uncertain */
    certainty: text("certainty").notNull().default("expected"),
    transferKind: text("transfer_kind"),
    source: text("source").notNull().default("manual"),
    verified: boolean("verified").notNull().default(false),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    index("fin_items_date_idx").on(t.accountId, t.date),
    index("fin_items_line_idx").on(t.budgetLineId),
    uniqueIndex("fin_items_occurrence_idx").on(t.seriesId, t.occurrenceDate).where(sql`series_id is not null and occurrence_date is not null and deleted_at is null`),
  ],
);

/** A loan: its principal is tracked here, never in a cash balance. Payments come from its recurring series. */
export const finLoans = pgTable("fin_loans", {
  id: id(),
  entityId: text("entity_id")
    .notNull()
    .references(() => finEntities.id),
  name: text("name").notNull(),
  lender: text("lender"),
  balanceCents: integer("balance_cents"),
  balanceAsOf: date("balance_as_of"),
  /** Annual rate in basis points (e.g. 725 = 7.25%). */
  rateBps: integer("rate_bps"),
  paymentCents: integer("payment_cents"),
  seriesId: text("series_id"),
  payoffDate: date("payoff_date"),
  /** Everything owed over the loan's life (amount borrowed plus fees), for the "paid so far" bar. */
  totalCents: integer("total_cents"),
  /** For loans repaid as a share of sales (e.g. 2200 = 22% withheld from each payout). */
  withholdBps: integer("withhold_bps"),
  /** A minimum that must be repaid every `minPeriodDays` days, counted from `repaymentStart`. */
  minPaymentCents: integer("min_payment_cents"),
  minPeriodDays: integer("min_period_days"),
  repaymentStart: date("repayment_start"),
  /** What was still needed to meet the current period's minimum, as of `balanceAsOf`. */
  periodRemainingCents: integer("period_remaining_cents"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: ts("archived_at"),
});

/** A what-if: changes applied on top of the forecast without touching it, until (selectively) applied. */
export const finScenarios = pgTable("fin_scenarios", {
  id: id(),
  name: text("name").notNull(),
  notes: text("notes"),
  changes: jsonb("changes").notNull().default(sql`'[]'::jsonb`),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: ts("archived_at"),
});

/** A pasted or uploaded budget, parsed and checked before anything reaches the forecast. */
export const finImportBatches = pgTable("fin_import_batches", {
  id: id(),
  label: text("label").notNull(),
  raw: text("raw").notNull(),
  parsed: jsonb("parsed").notNull(),
  /** preview | committed | discarded */
  status: text("status").notNull().default("preview"),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
  committedAt: ts("committed_at"),
});

/**
 * One saved Finance edit, with the rows exactly as they were before it, so it can be undone. Undo restores those
 * rows (or removes rows the edit created); the audit log keeps the human-readable history.
 */
export const finChanges = pgTable(
  "fin_changes",
  {
    id: id(),
    at: ts("at").defaultNow().notNull(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull(),
    /** e.g. "Moved PH Brightwheel deposit to Dec 9" */
    summary: text("summary").notNull(),
    /** [{ table, id, before: row | null }] — null means the edit created the row. */
    rows: jsonb("rows").notNull(),
    undoneAt: ts("undone_at"),
    undoneBy: text("undone_by"),
  },
  (t) => [index("fin_changes_at_idx").on(t.at)],
);

/** Projected month-end balances as they stood on a day, to show how the forecast moved over time. */
export const finForecastSnapshots = pgTable(
  "fin_forecast_snapshots",
  {
    id: id(),
    takenOn: date("taken_on").notNull(),
    /** all | entity id | account id */
    scope: text("scope").notNull(),
    /** { "2026-12": cents, ... } */
    monthEnds: jsonb("month_ends").notNull(),
    lowestCents: integer("lowest_cents"),
    lowestDate: date("lowest_date"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("fin_forecast_snap_idx").on(t.takenOn, t.scope)],
);
