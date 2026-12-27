// deno test supabase/functions/create-payment-intent/invoice-payment.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { signAdminToken } from '../_shared/admin-token.ts'
import { signPortalToken } from '../_shared/send-policy.ts'
import { FINANCE_OWNER_ID } from '../admin-data/owner-access.ts'
import { handleStripeWebhook } from '../stripe-webhook/handler.ts'
import { itemMetadata, paidFromNotes, recordInvoicePayment, refreshInvoicePayments, settlePayment } from './invoice-payment.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const APP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const INV = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
const pi: Record<string, Record<string, unknown>> = {}
let invoice: Record<string, unknown> = {}
let version = 0
let onRead: (() => void) | null = null
const fetchFn: typeof fetch = async (input, init) => {
  const url = String(input)
  if (url.startsWith('https://api.stripe.com/')) {
    const id = url.split('/').pop()!
    if (!pi[id]) return new Response('{}', { status: stripeDown ? 500 : 404 })
    if (init?.method === 'POST') { const f = new URLSearchParams(String(init.body)); pi[id].metadata = { ...(pi[id].metadata as object), recorded_at: f.get('metadata[recorded_at]') } }
    return new Response(JSON.stringify({ id, ...pi[id] }))
  }
  if (url.includes('/admin_users?')) return new Response(JSON.stringify(url.includes(FINANCE_OWNER_ID) ? [{ id: FINANCE_OWNER_ID }] : []))
  if (url.includes('/students?')) return new Response(JSON.stringify([{ id: 's1', student_id: 'ACNHS-1' }]))
  if (url.includes('/invoices?') && init?.method === 'PATCH') {
    // like the database: only the version that was read is changed, and every change is a new version
    if (new URL(url).searchParams.get('updated_at') !== `eq.v${version}`) return new Response('[]')
    invoice = { ...invoice, ...JSON.parse(String(init.body)) }; version++
    return new Response(JSON.stringify([invoice]))
  }
  if (url.includes('/invoices?')) { const row = JSON.stringify([{ ...invoice, updated_at: `v${version}` }]); const f = onRead; onRead = null; f?.(); return new Response(row) }
  return new Response('[]')
}
let stripeDown = false
const deps = { env: (k: string) => ({ ADMIN_TOKEN_SECRET: SECRET, STRIPE_SECRET_KEY: 'sk_test', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc' } as Record<string, string>)[k], fetchFn }
const PI = 'pi_1234567890abc'
const fresh = () => ({ id: INV, student_id: 'ACNHS-1', total: '1000.00', status: 'unpaid', stripe_payments: {}, notes: '\n\n--- PARTIAL PAYMENT RECORDED ---\nDate: 1/1/2026\nAmount: $500.00\nApplied To: September tuition' })
const stateOf = (id = PI) => (invoice.stripe_payments as Record<string, { state: string }>)[id]?.state
const event = (type: string, id = PI) => new Request('https://fn/stripe-webhook', { method: 'POST', body: JSON.stringify({ type, data: { object: { id, status: 'succeeded', amount_received: 99999999, metadata: { invoice_id: INV } } } }) })

Deno.test('an invoice is marked paid only for a succeeded Stripe payment made for it, once, by its own student', async () => {
  const token = await signPortalToken(SECRET, { id: APP, role: 'student' })
  const body = { paymentIntentId: PI, invoiceId: INV, items: [{ label: 'October tuition', cents: 50000 }] }
  invoice = fresh()
  pi[PI] = { status: 'requires_payment_method', amount_received: 0, amount: 51500, metadata: { invoice_id: INV } }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 409)
  pi[PI] = { status: 'succeeded', amount_received: 51500, metadata: { invoice_id: 'other' } }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 403)
  pi[PI] = { status: 'succeeded', amount_received: 51500, currency: 'amd', metadata: { invoice_id: INV } }
  assertEquals((await recordInvoicePayment(body, token, deps)).body.code, 'wrong_currency')
  pi[PI] = { status: 'succeeded', amount_received: 51500, currency: 'usd', metadata: { invoice_id: INV } }
  assertEquals((await recordInvoicePayment(body, null, deps)).status, 401)
  assertEquals((await recordInvoicePayment({ ...body, items: [{ label: 'x', cents: 99999 }] }, token, deps)).status, 400)
  invoice = { ...invoice, student_id: 'ACNHS-2' }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 403)
  invoice = { ...invoice, student_id: 'ACNHS-1' }
  const ok = await recordInvoicePayment(body, token, deps)
  assertEquals([ok.status, ok.body.status, invoice.status], [200, 'paid', 'paid'])
  assertEquals(paidFromNotes(String(invoice.notes)), 1000)
  assertEquals((await recordInvoicePayment(body, token, deps)).body.code, 'already_recorded')
  // recorded before stripe_payments existed
  invoice = { ...fresh() }
  assertEquals((await recordInvoicePayment(body, token, deps)).body.code, 'already_recorded')
})

Deno.test('a bank transfer stays pending until Stripe reports it settled, and is then counted once', async () => {
  const token = await signPortalToken(SECRET, { id: APP, role: 'student' })
  const student = { portal: token, admin: null }
  invoice = fresh()
  const before = invoice.notes
  pi[PI] = { status: 'processing', amount: 50400, currency: 'usd', created: 1790000000, payment_method_types: ['us_bank_account'], metadata: { invoice_id: INV, ...itemMetadata([{ label: 'October tuition', cents: 50000 }]) } }
  const start = await recordInvoicePayment({ paymentIntentId: PI, invoiceId: INV, items: [{ label: 'October tuition', cents: 50000 }] }, token, deps)
  assertEquals([start.status, start.body.state], [200, 'processing'])
  assertEquals([invoice.status, invoice.notes, stateOf()], ['unpaid', before, 'processing'])
  // still on its way: asking again, or a message that claims success, changes nothing
  assertEquals((await refreshInvoicePayments({ invoiceId: INV }, student, deps)).body, { ok: true, checked: 1, changed: 0 })
  await handleStripeWebhook(event('payment_intent.succeeded'), deps)
  assertEquals([invoice.status, invoice.notes, stateOf()], ['unpaid', before, 'processing'])
  // settled
  pi[PI] = { ...pi[PI], status: 'succeeded', amount_received: 50400 }
  const [a, b, c] = await Promise.all([handleStripeWebhook(event('payment_intent.succeeded'), deps), handleStripeWebhook(event('payment_intent.succeeded'), deps), refreshInvoicePayments({ invoiceId: INV }, student, deps)])
  assertEquals([a.status, b.status, c.status], [200, 200, 200])
  assertEquals([invoice.status, stateOf(), paidFromNotes(String(invoice.notes))], ['paid', 'recorded', 1000])
  assertEquals((await refreshInvoicePayments({ invoiceId: INV }, student, deps)).body.checked, 0)
})

Deno.test('a transfer that fails is shown as failed and never paid; an unconfirmed bank account waits', async () => {
  invoice = fresh()
  const meta = { invoice_id: INV, ...itemMetadata([{ label: 'October tuition', cents: 50000 }]) }
  pi[PI] = { status: 'requires_action', amount: 50400, currency: 'usd', payment_method_types: ['us_bank_account'], next_action: { type: 'verify_with_microdeposits', verify_with_microdeposits: { hosted_verification_url: 'https://payments.stripe.com/x' } }, metadata: meta }
  await handleStripeWebhook(event('payment_intent.requires_action'), deps)
  assertEquals((invoice.stripe_payments as Record<string, unknown>)[PI] && [stateOf(), invoice.status], ['verify', 'unpaid'])
  pi[PI] = { ...pi[PI], status: 'processing', next_action: null }
  await handleStripeWebhook(event('payment_intent.processing'), deps)
  assertEquals(stateOf(), 'processing')
  pi[PI] = { ...pi[PI], status: 'requires_payment_method', last_payment_error: { message: 'The account has insufficient funds.' } }
  await handleStripeWebhook(event('payment_intent.payment_failed'), deps)
  assertEquals([stateOf(), invoice.status, paidFromNotes(String(invoice.notes))], ['failed', 'unpaid', 500])
  // a card that was declined on the spot leaves no trace
  invoice = fresh(); await handleStripeWebhook(event('payment_intent.payment_failed'), deps)
  assertEquals(invoice.stripe_payments, {})
})

Deno.test('a change made to the invoice at the same moment is not lost', async () => {
  invoice = fresh()
  pi[PI] = { status: 'succeeded', amount_received: 20600, currency: 'usd', metadata: { invoice_id: INV, ...itemMetadata([{ label: 'October tuition', cents: 20000 }]) } }
  onRead = () => { invoice = { ...invoice, notes: String(invoice.notes) + '\n\n--- PARTIAL PAYMENT RECORDED ---\nDate: 1/2/2026\nAmount: $100.00\nApplied To: Books' }; version++ }
  assertEquals((await settlePayment(PI, deps)).status, 200)
  assertEquals([invoice.status, paidFromNotes(String(invoice.notes))], ['partial', 800])
})

Deno.test('who may ask for a refresh, and what the webhook does with other messages', async () => {
  invoice = fresh()
  const ask = async (portal: string | null, admin: string | null) => (await refreshInvoicePayments({ invoiceId: INV }, { portal, admin }, deps)).status
  assertEquals(await ask(null, null), 401)
  assertEquals(await ask(await signPortalToken(SECRET, { id: APP, role: 'teacher' }), null), 401)
  assertEquals(await ask(null, await signAdminToken(SECRET, { id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc9', email: 'hrachfilm@gmail.com', role: 'super_admin' })), 401)
  assertEquals(await ask(null, await signAdminToken(SECRET, { id: FINANCE_OWNER_ID, email: 'x', role: '' })), 200)
  invoice = { ...invoice, student_id: 'ACNHS-2' }
  assertEquals(await ask(await signPortalToken(SECRET, { id: APP, role: 'student' }), null), 403)
  // an application fee or another kind of message is ignored; when Stripe cannot be asked, it is told to try again
  pi['pi_fee1234567'] = { status: 'succeeded', amount_received: 5000, metadata: { application_id: 'x' } }
  assertEquals((await handleStripeWebhook(event('payment_intent.succeeded', 'pi_fee1234567'), deps)).status, 200)
  assertEquals((await handleStripeWebhook(event('charge.refunded'), deps)).status, 200)
  stripeDown = true
  assertEquals((await handleStripeWebhook(event('payment_intent.succeeded', 'pi_unknown12345'), deps)).status, 500)
  stripeDown = false
  // with a signing secret only Stripe is heard
  const secret = 'whsec_test', signed = { ...deps, env: (k: string) => k === 'STRIPE_WEBHOOK_SECRET' ? secret : deps.env(k) }
  assertEquals((await handleStripeWebhook(event('charge.refunded'), signed)).status, 400)
  const raw = '{"type":"charge.refunded"}', t = Math.floor(Date.now() / 1000)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const v1 = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)))].map((x) => x.toString(16).padStart(2, '0')).join('')
  assertEquals((await handleStripeWebhook(new Request('https://fn', { method: 'POST', body: raw, headers: { 'stripe-signature': `t=${t},v1=${v1}` } }), signed)).status, 200)
})
