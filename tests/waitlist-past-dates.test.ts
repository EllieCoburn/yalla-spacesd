/** A waitlist for a date that has passed leaves the active waitlist: it shows under Past dates, then is closed as "Date passed". */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { waitlistRows } from "@/lib/admin/queries/programs";
import { closePastEntries, joinWaitlist } from "@/lib/ops/waitlist";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

describe("Waitlist past dates", () => {
  it("keeps only dates still to come on the active waitlist and closes the rest without messaging anyone", async () => {
    const camp = await program({ kind: "camp", name: "Camp Yalla", waitlistEnabled: true });
    const yesterday = await session(camp.id, { capacity: 0 }, -1);
    const tomorrow = await session(camp.id, { capacity: 0 }, 1);
    const later = await session(camp.id, { capacity: 0 }, 5);
    const a = await family("Kim");
    const b = await family("Le");
    const c = await family("Hinze");
    const past = await joinWaitlist(db(), owner, { familyId: a.family.id, sessionId: yesterday.id, childIds: [a.children[0].id] });
    await joinWaitlist(db(), owner, { familyId: b.family.id, sessionId: tomorrow.id, childIds: [b.children[0].id] });
    await joinWaitlist(db(), owner, { familyId: c.family.id, sessionId: later.id, childIds: [c.children[0].id] });

    // Straight away (before the daily job), yesterday is under Past dates, not on the active list.
    const active = await waitlistRows(db(), {});
    expect(active.map((r) => r.f.id).sort()).toEqual([b.family.id, c.family.id].sort());
    expect((await waitlistRows(db(), { when: "past" })).map((r) => r.e.id)).toEqual([past.id]);

    // The daily job closes it as "Date passed"; tomorrow.s and later entries stay waiting.
    expect(await closePastEntries(db())).toHaveLength(1);
    const rows = await db().select().from(s.waitlistEntries);
    expect(rows.find((r) => r.id === past.id)!.status).toBe("lapsed");
    expect(rows.filter((r) => r.status === "waiting")).toHaveLength(2);
    expect((await waitlistRows(db(), { when: "past" })).map((r) => r.e.id)).toEqual([past.id]);
    expect(await waitlistRows(db(), { status: "lapsed" })).toHaveLength(1);
    expect(await db().select().from(s.messages).where(eq(s.messages.familyId, a.family.id))).toHaveLength(0);
  });
});
