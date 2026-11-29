ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "render_status" text;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "render_error" text;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_rate" real;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_storage_key" text;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_file_hash" text;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_mime_type" text;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_size_bytes" integer;--> statement-breakpoint
ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "rendered_duration_ms" integer;--> statement-breakpoint
UPDATE "tracks" SET "render_status" = 'pending' WHERE "parent_track_id" IS NOT NULL AND "render_status" IS NULL;
