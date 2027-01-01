ALTER TABLE "devices" ADD COLUMN "client_capabilities" jsonb;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "instance_error" text;--> statement-breakpoint
ALTER TABLE "networks" ADD COLUMN "derp_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "networks" ADD COLUMN "derp_urls" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "networks" ADD COLUMN "secure_mode" boolean DEFAULT false NOT NULL;