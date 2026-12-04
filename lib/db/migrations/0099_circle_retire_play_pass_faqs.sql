-- Play Passes are now Yalla Circle (content/circle-faq.ts). Staff-saved copies of the old Play Pass questions would
-- otherwise keep appearing beside the new ones, with the old tiers and rules: archive them (kept, not deleted).
UPDATE "faq_entries" SET "status" = 'archived'
WHERE "id" IN ('what-is-play-pass', 'play-pass-options', 'play-pass-how', 'play-pass-reserve', 'play-pass-beyond', 'play-pass-rollover', 'play-pass-change', 'play-pass-cancel');
