-- Stripe payments of an invoice and where they stand: { "pi_…": { state: processing | verify | failed | recorded, cents, items, method, started_at, … } }
-- Written by the server only (create-payment-intent and stripe-webhook, see STRIPE-PAYMENTS.md). Money counts as paid once it is in invoices.notes.
-- Apply:    supabase db query --linked -f supabase/stripe-payments.sql     Idempotent; run it before deploying the two functions.
-- Rollback: alter table public.invoices drop column if exists stripe_payments;
alter table public.invoices add column if not exists stripe_payments jsonb not null default '{}'::jsonb;
comment on column public.invoices.stripe_payments is 'Stripe payments by PaymentIntent id (server only). Pending bank transfers are not part of the paid amount.';
