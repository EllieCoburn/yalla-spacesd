-- Circle priority booking is for Yalla Flex only: other programs never have a weekly Circle release or Circle spots.
UPDATE "programs" SET "weekly_release" = false WHERE "slug" <> 'yalla-flex' AND "weekly_release" = true;
--> statement-breakpoint
UPDATE "sessions" SET "circle_spots" = 0 WHERE "circle_spots" > 0 AND "program_id" IN (SELECT "id" FROM "programs" WHERE "slug" <> 'yalla-flex');
