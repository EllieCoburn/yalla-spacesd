@AGENTS.md

# Yalla project instructions

## Program attendance: coworking + onsite childcare vs. drop-off

This distinction applies to every page, email, FAQ, example, calculator, booking screen, banner and SEO description.

### Yalla Flex: Coworking + Onsite Childcare
- A parent or designated caregiver stays onsite and uses the coworking space for the **entire** duration of their child's care, for **both half-day and full-day** reservations.
- Yalla Circle membership does not change or override this.
- Never market Yalla Flex as drop-off childcare. Never suggest parents can leave during Flex to run errands, attend appointments, exercise elsewhere, work from another location or spend the day away.
- A shorter Flex reservation (a half day) is still Flex and still onsite. The program designation decides attendance, not the length.
- Good language: "Enjoy a productive workday with your little one nearby." "Settle into our coworking space while your child enjoys their day just down the hall." "Flexible coworking with onsite childcare." "Choose the workdays that suit your schedule each week."
- Club Yalla is also coworking with onsite childcare (it isn't part of Yalla Circle).

### Drop-Off Sessions
- The designated drop-off programs: Immersive Play Sessions (parents may optionally stay and add coworking), Weekend Play Sessions, After Hours Evenings (Parents' Night Out), and Camp Yalla, per the Family Handbook ("Do I stay onsite?").
- Drop-off sessions are generally under four hours. **Camp Yalla is an exception to the four-hour rule**: it runs full days and is still a Drop-Off Session. Don't extend that exception to anything else (a Flex full day is never drop-off).
- Parents may leave and spend the time however they like: appointments and errands, exercise, date nights, friends, working offsite, personal time, rest.
- An authorized adult stays reachable by phone (existing handbook rule).
- Pop-up Yalla Happenings have no fixed type: each listing says whether parents stay. Don't label or market them either way.

### Yalla Circle
- A flexible membership covering both kinds of program. It changes scheduling and how families spend their monthly credit, never a program's attendance requirement.
- Central framing: "Work here. Head out. Or a little of both."
- Cancelling takes 14 days' notice (from December 4, 2026; `CANCEL_NOTICE_DAYS` in `lib/circle/changes.ts`). Members who joined under earlier terms (`PRE_NOTICE_TERMS`) keep no-notice cancellation. Copy must never say "no notice period" or "renewal stops right away" for current members.
- Complimentary Yalla credit is available through the last day of the month it's added, then unused complimentary credit expires (`circle_bonus_month_end` in `lib/circle/wallet.ts`). Credit from membership payments never expires. Members under earlier terms (`PRE_BONUS_EXPIRY_TERMS`) keep non-expiring complimentary credit. Call the monthly total "monthly Yalla credit" and never call the fee a "contribution".

### Labels and code
- Use exactly two labels wherever families compare or book: **Coworking + Onsite Childcare** and **Drop-Off Session**.
- The single source is `lib/programs/attendance.ts` (`attendanceOf(slug)`, `ATTENDANCE_LABEL`). Show labels with `components/site/AttendanceTag.tsx`. Add new programs there instead of hard-coding labels.
- In example weeks (`content/circle.ts`), only drop-off sessions may be described as time away. Flex days are always workdays here.

### Tone
- Communicate the distinction positively and naturally: onsite coworking and drop-off independence are two complementary benefits. Avoid piling on disclaimers or restrictive language.
- Don't infer exceptions or create new eligibility or attendance policies. Preserve existing program rules and backend behavior.

## Copy standards
- American English (center, program, color, inquiry, enroll).
- Clear, warm, complete sentences. No fragments written for effect, no semicolons in marketing copy, no vague filler. Clarity over cleverness.
- Answer purchasing questions (pricing, siblings, cancellations, booking, commitments, unused credit) on the page itself rather than sending prospects elsewhere.

## Design references
- Before any visual, layout or UI work, study the most relevant files in `docs/design-references/` (start with the shortlist in its README). Use them to raise the quality bar on hierarchy, spacing, type scale and colour discipline.
- Never copy another brand's look, palette or layout. Yalla keeps its own fonts (Lora, DM Sans) and colours (`app/globals.css`), and the program and copy rules above always win.
