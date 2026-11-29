ALTER TABLE "tracks" ADD COLUMN IF NOT EXISTS "verses" integer;--> statement-breakpoint
ALTER TABLE "service_type_items" ADD COLUMN IF NOT EXISTS "allow_fade" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_type_items" ADD COLUMN IF NOT EXISTS "allow_loop" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_items" ADD COLUMN IF NOT EXISTS "allow_fade" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_items" ADD COLUMN IF NOT EXISTS "allow_loop" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "element_types" ADD COLUMN IF NOT EXISTS "sort_alphabetically" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "element_types" SET "sort_alphabetically" = true WHERE "key" IN ('songSlot', 'communion');
