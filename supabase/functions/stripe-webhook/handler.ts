// Stripe tells us that something happened to a payment: a bank transfer settled, failed, or was started. Setup: STRIPE-PAYMENTS.md.
//
// The message itself is not trusted. Only the id of the payment is taken from it, and settlePayment() then asks Stripe with our own key, so a
// made-up message can at most make us look again. With STRIPE_WEBHOOK_SECRET set, messages without Stripe's signature are refused as well.

import { type PayDeps, settlePayment } from '../create-payment-intent/invoice-payment.ts'

const enc = new TextEncoder()

export async function isSignedByStripe(secret: string, header: string | null, rawBody: string, nowMs: number): Promise<boolean> {
  const parts = (header || '').split(',').map((p) => p.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 300) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  for (const [k, v] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v || '')) continue
    const sig = Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16))
    if (await crypto.subtle.verify('HMAC', key, sig, enc.encode(`${t}.${rawBody}`))) return true
  }
  return false
}

export async function handleStripeWebhook(req: Request, deps: PayDeps): Promise<Response> {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  if (!deps.env('STRIPE_SECRET_KEY')) return reply(503, { error: 'Payments are not configured' })
  const raw = await req.text()
  if (raw.length > 500_000) return reply(413, { error: 'Too large' })
  const secret = deps.env('STRIPE_WEBHOOK_SECRET')
  if (secret && !await isSignedByStripe(secret, req.headers.get('stripe-signature'), raw, (deps.now || Date.now)())) return reply(400, { error: 'Invalid signature' })

  let event: { type?: unknown; data?: { object?: { id?: unknown } } } | null = null
  try { event = JSON.parse(raw) } catch (_e) { return reply(400, { error: 'Invalid JSON' }) }
  const id = String(event?.data?.object?.id || '')
  if (!String(event?.type || '').startsWith('payment_intent.') || !id.startsWith('pi_')) return reply(200, { ignored: true })

  const r = await settlePayment(id, deps)
  if (r.status >= 500) return reply(500, { error: r.body.error })   // Stripe tries again later
  return reply(200, { received: true, result: r.body.state || r.body.code || 'done' })
}
