ALTER TABLE "accounts" ADD COLUMN "bank_text" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "counterparty_iban" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_bank_text_ck" CHECK ("accounts"."bank_text" is null or length(btrim("accounts"."bank_text")) between 1 and 80);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_counterparty_iban_ck" CHECK ("transactions"."counterparty_iban" is null or "transactions"."counterparty_iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');