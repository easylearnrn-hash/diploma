// deno test supabase/functions/create-payment-intent/invoice-payment.test.ts
import { assertEquals } from 'jsr:@std/assert@1'
import { signPortalToken } from '../_shared/send-policy.ts'
import { paidFromNotes, recordInvoicePayment } from './invoice-payment.ts'

const SECRET = 'test-secret-test-secret-test-secret-0123456789'
const APP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const INV = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
let pi: Record<string, unknown> = {}
let invoice: Record<string, unknown> = {}
let patched: Record<string, unknown> | null = null
const fetchFn: typeof fetch = async (input, init) => {
  const url = String(input)
  if (url.startsWith('https://api.stripe.com/')) {
    if (init?.method === 'POST') { const f = new URLSearchParams(String(init.body)); pi = { ...pi, metadata: { ...(pi.metadata as object), recorded_at: f.get('metadata[recorded_at]') } }; return new Response('{}') }
    return new Response(JSON.stringify(pi))
  }
  if (url.includes('/students?')) return new Response(JSON.stringify([{ id: 's1', student_id: 'ACNHS-1' }]))
  if (url.includes('/invoices?') && init?.method === 'PATCH') { patched = JSON.parse(String(init.body)); return new Response(null, { status: 204 }) }
  if (url.includes('/invoices?')) return new Response(JSON.stringify([invoice]))
  return new Response('[]')
}
const deps = { env: (k: string) => ({ ADMIN_TOKEN_SECRET: SECRET, STRIPE_SECRET_KEY: 'sk_test', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc' } as Record<string, string>)[k], fetchFn }

Deno.test('an invoice is marked paid only for a succeeded Stripe payment made for it, once, by its own student', async () => {
  const token = await signPortalToken(SECRET, { id: APP, role: 'student' })
  const body = { paymentIntentId: 'pi_1234567890abc', invoiceId: INV, items: [{ label: 'October tuition', cents: 50000 }] }
  invoice = { id: INV, student_id: 'ACNHS-1', total: '1000.00', status: 'unpaid', notes: '\n\n--- PARTIAL PAYMENT RECORDED ---\nDate: 1/1/2026\nAmount: $500.00\nApplied To: September tuition' }
  pi = { status: 'requires_payment_method', amount_received: 0, metadata: { invoice_id: INV } }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 409)
  pi = { status: 'succeeded', amount_received: 51500, metadata: { invoice_id: 'other' } }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 403)
  pi = { status: 'succeeded', amount_received: 51500, metadata: { invoice_id: INV } }
  assertEquals((await recordInvoicePayment(body, null, deps)).status, 401)
  assertEquals((await recordInvoicePayment({ ...body, items: [{ label: 'x', cents: 99999 }] }, token, deps)).status, 400)
  invoice = { ...invoice, student_id: 'ACNHS-2' }
  assertEquals((await recordInvoicePayment(body, token, deps)).status, 403)
  invoice = { ...invoice, student_id: 'ACNHS-1' }
  const ok = await recordInvoicePayment(body, token, deps)
  assertEquals([ok.status, ok.body.status, patched?.status], [200, 'paid', 'paid'])
  assertEquals(paidFromNotes(String(patched?.notes)), 1000)
  assertEquals((await recordInvoicePayment(body, token, deps)).body.code, 'already_recorded')
})
