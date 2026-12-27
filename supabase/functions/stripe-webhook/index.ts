// Supabase Edge Function: stripe-webhook
// Deploy: supabase functions deploy stripe-webhook --no-verify-jwt --project-ref eyhksbiceueoiamwnqpr   (Stripe does not send a Supabase key)
// Setup:  see STRIPE-PAYMENTS.md in the project root

import { handleStripeWebhook } from './handler.ts'

Deno.serve((req) => handleStripeWebhook(req, { env: (name) => Deno.env.get(name), fetchFn: fetch }))
