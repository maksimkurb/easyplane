-- Existing networks keep NULL: their admin is asked once. New ones start with now().
ALTER TABLE "networks" ADD COLUMN "lan_access_asked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "networks" ALTER COLUMN "lan_access_asked_at" SET DEFAULT now();
