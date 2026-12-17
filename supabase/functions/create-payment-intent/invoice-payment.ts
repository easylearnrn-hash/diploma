// Recording a student's card/bank payment on their invoice (phase 2D). The browser used to set invoices.status/notes itself after
// Stripe said "succeeded", so anyone could mark an invoice paid. Now the student portal sends the PaymentIntent id here and the server:
//   1. checks the student's signed session (x-portal-token)
//   2. asks Stripe: the PaymentIntent succeeded, was created for this invoice (metadata.invoice_id) and was not recorded before
//   3. checks the invoice belongs to the student, and that the recorded amount is not more than Stripe received
//   4. appends the payment lines to the invoice notes (the format invoice-view/Student-page parse) and sets status partial/paid
//   5. marks the PaymentIntent as recorded (metadata.recorded_at), so it cannot be used twice

import { verifyPortalToken } from '../_shared/send-policy.ts'

type Row = Record<string, unknown>
export interface PayDeps { env: (n: string) => string | undefined; fetchFn: typeof fetch; now?: () => number }
export interface PaymentItem { label: string; cents: number }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PI_RE = /^pi_[A-Za-z0-9]{8,64}$/

// Total already paid according to the notes (sum of the "PARTIAL PAYMENT RECORDED" blocks), as Student-page computes it
export function paidFromNotes(notes: string): number {
  return String(notes || '').split('--- PARTIAL PAYMENT RECORDED ---').slice(1).reduce((sum, sec) => {
    const amt = sec.match(/Amount:\s*\$?([\d,]+\.?\d*)/)
    const app = sec.match(/Applied To:\s*\*{0,3}(.+?)\*{0,3}(?=\n|$)/)
    return amt && app ? sum + (parseFloat(amt[1].replace(/,/g, '')) || 0) : sum
  }, 0)
}

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cleanLabel = (s: unknown) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/-{3,}/g, '-').trim().slice(0, 160)

export function paymentNotes(notes: string, items: PaymentItem[], amountCents: number, dateLabel: string): string {
  let out = String(notes || '')
  const list = items.length ? items : [{ label: 'Tuition Payment', cents: amountCents }]
  for (const it of list) out += `\n\n--- PARTIAL PAYMENT RECORDED ---\nDate: ${dateLabel}\nAmount: $${money(it.cents)}\nApplied To: ${it.label}`
  return out
}

async function db(deps: PayDeps, path: string, init: RequestInit = {}): Promise<{ ok: boolean; data: unknown }> {
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return { ok: false, data: null }
  const res = await deps.fetchFn(`${url}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })
  let data: unknown = null
  try { data = await res.json() } catch (_e) { /* empty */ }
  return { ok: res.ok, data }
}

async function stripe(deps: PayDeps, path: string, form?: URLSearchParams): Promise<{ ok: boolean; data: Row }> {
  const res = await deps.fetchFn(`https://api.stripe.com/v1/${path}`, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${deps.env('STRIPE_SECRET_KEY')}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2023-10-16' },
    body: form ? form.toString() : undefined,
  })
  let data: Row = {}
  try { data = await res.json() } catch (_e) { /* empty */ }
  return { ok: res.ok, data }
}

export async function recordInvoicePayment(body: Row, portalToken: string | null, deps: PayDeps): Promise<{ status: number; body: Row }> {
  const now = (deps.now || Date.now)()
  const secret = deps.env('ADMIN_TOKEN_SECRET')
  if (!secret || !deps.env('STRIPE_SECRET_KEY')) return { status: 503, body: { ok: false, error: 'Payments are not configured' } }
  const who = await verifyPortalToken(secret, portalToken, now)
  if (!who || who.role !== 'student' || !UUID_RE.test(who.sub)) return { status: 401, body: { ok: false, code: 'unauthorized', error: 'Please sign in again' } }
  const piId = String(body.paymentIntentId || '')
  const invoiceId = String(body.invoiceId || '')
  if (!PI_RE.test(piId) || !invoiceId || invoiceId.length > 64) return { status: 400, body: { ok: false, error: 'paymentIntentId and invoiceId are required' } }
  const items: PaymentItem[] = (Array.isArray(body.items) ? body.items : []).slice(0, 40)
    .map((i: Row) => ({ label: cleanLabel(i && i.label), cents: Math.round(Number(i && i.cents) || 0) }))
    .filter((i: PaymentItem) => i.label && i.cents > 0)
  const amountCents = items.length ? items.reduce((s, i) => s + i.cents, 0) : Math.round(Number(body.amountCents) || 0)
  if (amountCents <= 0) return { status: 400, body: { ok: false, error: 'Nothing to record' } }

  const pi = await stripe(deps, `payment_intents/${piId}`)
  if (!pi.ok) return { status: 400, body: { ok: false, code: 'payment_not_found', error: 'The payment could not be found' } }
  const meta = (pi.data.metadata || {}) as Row
  if (pi.data.status !== 'succeeded') return { status: 409, body: { ok: false, code: 'payment_not_complete', error: 'The payment has not completed' } }
  if (String(meta.invoice_id || '') !== invoiceId) return { status: 403, body: { ok: false, code: 'wrong_invoice', error: 'This payment was not made for this invoice' } }
  if (meta.recorded_at) return { status: 409, body: { ok: false, code: 'already_recorded', error: 'This payment has already been recorded' } }
  const received = Number(pi.data.amount_received ?? pi.data.amount ?? 0)
  if (amountCents > received) return { status: 400, body: { ok: false, code: 'amount_mismatch', error: 'The amount is larger than the payment' } }

  const st = await db(deps, `students?select=id,student_id&application_id=eq.${who.sub}&limit=1`)
  const s = Array.isArray(st.data) && st.data.length ? st.data[0] as Row : null
  const mine = new Set([who.sub, String(s?.id || ''), String(s?.student_id || '')].filter(Boolean))
  const inv = await db(deps, `invoices?select=id,student_id,total,notes,status&id=eq.${encodeURIComponent(invoiceId)}&limit=1`)
  const invoice = Array.isArray(inv.data) && inv.data.length ? inv.data[0] as Row : null
  if (!st.ok || !inv.ok) return { status: 502, body: { ok: false, error: 'Could not load the invoice' } }
  if (!invoice || !mine.has(String(invoice.student_id || ''))) return { status: 403, body: { ok: false, code: 'not_your_invoice', error: 'This invoice is not yours' } }

  // Claim the PaymentIntent first: a second request for the same payment stops at "already recorded"
  const claim = await stripe(deps, `payment_intents/${piId}`, new URLSearchParams({ 'metadata[recorded_at]': new Date(now).toISOString(), 'metadata[recorded_invoice]': invoiceId }))
  if (!claim.ok) return { status: 502, body: { ok: false, error: 'Could not record the payment, please contact the office' } }

  const totalCents = Math.round((parseFloat(String(invoice.total ?? 0)) || 0) * 100)
  const prevCents = invoice.status === 'paid' ? totalCents : Math.round(paidFromNotes(String(invoice.notes || '')) * 100)
  const status = prevCents + amountCents >= totalCents ? 'paid' : 'partial'
  const dateLabel = new Date(now).toLocaleDateString('en-US', { timeZone: 'Asia/Yerevan' })
  const notes = paymentNotes(String(invoice.notes || ''), items, amountCents, dateLabel)
  const saved = await db(deps, `invoices?id=eq.${encodeURIComponent(invoiceId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status, notes, updated_at: new Date(now).toISOString() }) })
  if (!saved.ok) {
    await stripe(deps, `payment_intents/${piId}`, new URLSearchParams({ 'metadata[recorded_at]': '', 'metadata[recorded_invoice]': '' }))
    return { status: 502, body: { ok: false, error: 'Could not update the invoice, please try again' } }
  }
  return { status: 200, body: { ok: true, status } }
}
