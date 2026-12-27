// Supabase Edge Function — Create Stripe PaymentIntent
// Deploy: supabase functions deploy create-payment-intent
// Secret:  supabase secrets set STRIPE_SECRET_KEY=sk_live_...

// Invoice payments (invoice-payment.ts): 'record-invoice-payment' (student portal, x-portal-token) puts a payment on the invoice: settled, or
// pending while a bank transfer is on its way. 'refresh-invoice-payments' asks Stripe again about pending ones. See STRIPE-PAYMENTS.md.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { itemMetadata, recordInvoicePayment, refreshInvoicePayments } from "./invoice-payment.ts"

const STRIPE_SECRET_KEY = Deno.env.get('STRIPE_SECRET_KEY')!

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-portal-token, x-admin-token',
}

interface PaymentIntentRequest {
  amount: number          // in cents, e.g. 5000 = $50.00
  currency: string        // e.g. 'usd'
  payment_method?: string // 'card' | 'us_bank_account' — restricts PaymentIntent to one method
  application_id?: string
  control_number?: string
  applicant_name?: string
  description?: string
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }

  try {
    const raw = await req.json()
    if (raw && raw.action === 'record-invoice-payment') {
      const r = await recordInvoicePayment(raw, req.headers.get('x-portal-token'), { env: (n) => Deno.env.get(n), fetchFn: fetch })
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
    }
    if (raw && raw.action === 'refresh-invoice-payments') {
      const r = await refreshInvoicePayments(raw, { portal: req.headers.get('x-portal-token'), admin: req.headers.get('x-admin-token') }, { env: (n) => Deno.env.get(n), fetchFn: fetch })
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
    }
    const body: PaymentIntentRequest = raw
    const { amount, currency, payment_method, application_id, control_number, applicant_name, description } = body

    // Validate required fields
    if (!amount || amount < 50) {
      return new Response(JSON.stringify({ error: 'Invalid amount.' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }
    if (!currency || currency.length !== 3) {
      return new Response(JSON.stringify({ error: 'Invalid currency.' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    // Build Stripe PaymentIntent request
    // Restrict to the method chosen on the client so the fee calculation stays correct
    const allowedMethod = payment_method === 'us_bank_account' ? 'us_bank_account' : 'card'
    const stripeParams = new URLSearchParams({
      amount:      String(amount),
      currency:    currency.toLowerCase(),
      description: description || 'ACNHS Application Filing Fee',
      'payment_method_types[]': allowedMethod,
    })

    // Attach metadata for reconciliation
    if (application_id) stripeParams.append('metadata[application_id]', application_id)
    if (control_number) stripeParams.append('metadata[control_number]', control_number)
    if (applicant_name) stripeParams.append('metadata[applicant_name]', applicant_name)
    // Student portal payments name their invoice (needed to record the payment afterwards); never a recorded_* key from the browser
    const extra = (raw && typeof raw.metadata === 'object' && raw.metadata) ? raw.metadata as Record<string, unknown> : {}
    for (const k of ['invoice_id', 'student_id', 'student_name', 'payment_month']) {
      if (extra[k] != null && String(extra[k]) !== '') stripeParams.append(`metadata[${k}]`, String(extra[k]).slice(0, 200))
    }

    // What the payment is for, so that it can be recorded when a bank transfer settles days later
    if (extra.invoice_id) for (const [k, v] of Object.entries(itemMetadata(raw.items))) stripeParams.append(`metadata[${k}]`, v)

    // Call Stripe API
    const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${STRIPE_SECRET_KEY}`,
        'Content-Type':  'application/x-www-form-urlencoded',
        'Stripe-Version': '2023-10-16',
      },
      body: stripeParams.toString(),
    })

    const paymentIntent = await stripeRes.json()

    if (!stripeRes.ok) {
      console.error('Stripe error:', paymentIntent)
      return new Response(JSON.stringify({ error: paymentIntent.error?.message || 'Stripe error.' }), {
        status: stripeRes.status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ clientSecret: paymentIntent.client_secret }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('Unexpected error:', err)
    return new Response(JSON.stringify({ error: 'Internal server error.' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }
})
