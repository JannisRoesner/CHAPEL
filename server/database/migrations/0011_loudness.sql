ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_profile" text;--> statement-breakpoint
UPDATE "tracks" SET "render_status" = 'pending' WHERE "render_status" IS NULL;
