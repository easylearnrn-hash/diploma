# Tuition payments through Stripe

Students pay their invoice in the Financial tab by card or by bank transfer (ACH, U.S. bank accounts). The invoice shows no bank account details.

| Stripe says | Invoice shows | Counted as paid |
|---|---|---|
| `succeeded` | the payment, with its date | yes |
| `processing` (bank transfer, several business days) | "Payment pending"; the student is asked to upload the receipt | no |
| `requires_action` (small test deposit) | pending, with a link to confirm the bank account | no |
| `requires_payment_method` / `canceled` after that | "did not go through", please pay again | no |

- `create-payment-intent` creates the payment (what is being paid is kept in its metadata), and `record-invoice-payment` / `refresh-invoice-payments`
  put the state that **Stripe** reports on the invoice (`settlePayment()` in `invoice-payment.ts`). Nothing the browser says is trusted.
- Pending payments are kept in `invoices.stripe_payments`; settled ones are added to `invoices.notes` as before. One payment is counted once.
- Pages ask again when a student opens the Financial tab and when the owner opens Invoices. `stripe-webhook` does it at once, without anybody looking.

## Going live, in this order
```bash
supabase db query --linked -f supabase/stripe-payments.sql
supabase functions deploy create-payment-intent --project-ref eyhksbiceueoiamwnqpr
supabase functions deploy stripe-webhook --no-verify-jwt --project-ref eyhksbiceueoiamwnqpr
```
Then publish the pages.

## Stripe dashboard (once)
Developers → Webhooks → Add endpoint: `https://eyhksbiceueoiamwnqpr.supabase.co/functions/v1/stripe-webhook`, events `payment_intent.succeeded`,
`payment_intent.processing`, `payment_intent.payment_failed`, `payment_intent.requires_action`, `payment_intent.canceled`. Then keep its signing secret:
`supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_…`. Without a secret the function still works, because it always asks Stripe itself.

Tests: `deno test --allow-net=jsr.io supabase/functions/create-payment-intent`
