ALTER TABLE "play_pass_plans" ADD COLUMN "badge" text;--> statement-breakpoint
-- Yalla Circle replaces Play Passes for new members. The three Play Pass versions stop being offered;
-- families already on one keep it, on its existing terms, with no change to their billing or balance.
UPDATE "play_pass_plans" SET "active" = false, "retired_at" = now()
WHERE "tier" IN ('play', 'gather', 'belong') AND "active" = true;
--> statement-breakpoint
-- The three Circle memberships, named after their monthly price (cents): what the family pays, and what's added to spend.
INSERT INTO "play_pass_plans" ("id", "tier", "name", "price_cents", "allocation_cents", "min_experiences", "sort_order", "badge", "created_by")
SELECT gen_random_uuid()::text, v.tier, v.name, v.price, v.alloc, 0, v.sort, v.badge, 'migration'
FROM (VALUES ('circle-250', 'Circle 250', 25000, 27000, 1, NULL), ('circle-500', 'Circle 500', 50000, 55000, 2, NULL), ('circle-900', 'Circle 900', 90000, 100000, 3, 'Best value')) AS v (tier, name, price, alloc, sort, badge)
WHERE NOT EXISTS (SELECT 1 FROM "play_pass_plans" p WHERE p."tier" = v.tier);
--> statement-breakpoint
-- Circle balance can be used for Yalla Flex, Camp Yalla, Weekend Play and After Hours evenings (plus Immersive Play,
-- already on). Club Yalla, private events, coworking and other Happenings stay off until an administrator turns them on.
UPDATE "programs" SET "play_pass_eligible" = true, "wallet_redemption_allowed" = true
WHERE "kind" IN ('drop_in', 'camp', 'weekend', 'parents_night') OR "slug" IN ('immersive-play', 'yalla-weekends', 'yalla-after-hours');
