// Recording a student's card/bank payment on their invoice (phase 2D). The browser used to set invoices.status/notes itself after
// Stripe said "succeeded", so anyone could mark an invoice paid. Now the student portal sends the PaymentIntent id here and the server:
//   1. checks the student's signed session (x-portal-token)
//   2. asks Stripe: the PaymentIntent succeeded, was created for this invoice (metadata.invoice_id) and was not recorded before
//   3. checks the invoice belongs to the student, and that the recorded amount is not more than Stripe received
//   4. appends the payment lines to the invoice notes (the format invoice-view/Student-page parse) and sets status partial/paid
// A bank transfer takes several business days. Until Stripe reports it as succeeded it is only listed as pending in invoices.stripe_payments;
// refresh-invoice-payments (pages) and stripe-webhook (Stripe) come back to it later. See STRIPE-PAYMENTS.md.

import { verifyAdminToken } from '../_shared/admin-token.ts'
import { verifyPortalToken } from '../_shared/send-policy.ts'
import { isFinanceOwner } from '../admin-data/owner-access.ts'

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

async function stripe(deps: PayDeps, path: string, form?: URLSearchParams): Promise<{ ok: boolean; status: number; data: Row }> {
  try {
    const res = await deps.fetchFn(`https://api.stripe.com/v1/${path}`, {
      method: form ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${deps.env('STRIPE_SECRET_KEY')}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2023-10-16' },
      body: form ? form.toString() : undefined,
    })
    let data: Row = {}
    try { data = await res.json() } catch (_e) { /* empty */ }
    return { ok: res.ok, status: res.status, data }
  } catch (_e) {
    return { ok: false, status: 502, data: {} }
  }
}

const cleanItems = (raw: unknown): PaymentItem[] => (Array.isArray(raw) ? raw : []).slice(0, 40)
  .map((i: Row) => ({ label: cleanLabel(i && i.label), cents: Math.round(Number(i && i.cents) || 0) }))
  .filter((i: PaymentItem) => i.label && i.cents > 0)
const sumOf = (items: PaymentItem[]) => items.reduce((s, i) => s + i.cents, 0)

// What is being paid travels with the PaymentIntent, so a payment can be recorded days later without the student's browser
export function itemMetadata(raw: unknown): Record<string, string> {
  return Object.fromEntries(cleanItems(raw).map((i, n) => [`item_${n + 1}`, `${i.cents} ${i.label}`]))
}
function itemsFromMetadata(meta: Row): PaymentItem[] {
  return Object.keys(meta).filter((k) => /^item_\d+$/.test(k)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))
    .map((k) => { const m = /^(\d+) (.+)$/.exec(String(meta[k])); return { label: cleanLabel(m?.[2]), cents: Number(m?.[1]) || 0 } }).filter((i) => i.label && i.cents > 0)
}

type Answer = { status: number; body: Row }
const no = (status: number, error: string, code?: string): Answer => ({ status, body: { ok: false, ...(code ? { code } : {}), error } })

// Brings one invoice in line with what Stripe says about one payment. Only Stripe's own answer counts, never what the caller claims:
//   succeeded                      the money has arrived: added to the notes, status partial / paid
//   processing                     a bank transfer on its way (several business days): kept in invoices.stripe_payments as "processing"; nothing is paid yet
//   requires_action (microdeposits) the student still has to confirm the bank account: "verify"
//   anything else after that       the transfer did not go through: "failed"
// The invoice is only changed if nobody changed it in between (updated_at), and the payment is marked "recorded" in the same write,
// so it is counted exactly once even when the page and Stripe's webhook arrive together.
export async function settlePayment(piId: string, deps: PayDeps, opts: { invoiceId?: string; mine?: Set<string>; items?: PaymentItem[]; amountCents?: number } = {}): Promise<Answer> {
  const now = (deps.now || Date.now)()
  if (!PI_RE.test(piId)) return no(400, 'Invalid payment')
  const { ok, status: httpStatus, data: pi } = await stripe(deps, `payment_intents/${piId}`)
  if (!ok) return httpStatus >= 500 || httpStatus === 429 ? no(502, 'Stripe could not be reached') : no(400, 'The payment could not be found', 'payment_not_found')
  const meta = (pi.metadata || {}) as Row
  const invoiceId = String(meta.invoice_id || '')
  if (opts.invoiceId !== undefined && invoiceId !== opts.invoiceId) return no(403, 'This payment was not made for this invoice', 'wrong_invoice')
  if (!UUID_RE.test(invoiceId)) return no(400, 'This payment does not belong to an invoice', 'no_invoice')
  if (pi.currency !== undefined && String(pi.currency).toLowerCase() !== 'usd') return no(400, 'The payment is not in U.S. dollars', 'wrong_currency')

  const fixed = itemsFromMetadata(meta)
  const items = fixed.length ? fixed : opts.items || []
  const amountCents = items.length ? sumOf(items) : opts.amountCents || 0
  if (amountCents <= 0) return no(400, 'Nothing to record', 'nothing_to_record')
  const isDone = pi.status === 'succeeded'
  const charged = Number((isDone ? pi.amount_received : undefined) ?? pi.amount ?? 0)
  if (amountCents > charged) return no(400, 'The amount is larger than the payment', 'amount_mismatch')

  const next = (pi.next_action || {}) as Row
  const state = isDone ? 'recorded' : pi.status === 'processing' ? 'processing' : pi.status === 'requires_action' && next.type === 'verify_with_microdeposits' ? 'verify' : 'failed'

  for (let attempt = 0; attempt < 4; attempt++) {
    const inv = await db(deps, `invoices?select=id,student_id,total,notes,status,stripe_payments,updated_at&id=eq.${invoiceId}&limit=1`)
    if (!inv.ok) return no(502, 'Could not load the invoice')
    const invoice = Array.isArray(inv.data) && inv.data.length ? inv.data[0] as Row : null
    if (!invoice || (opts.mine && !opts.mine.has(String(invoice.student_id || '')))) return no(403, 'This invoice is not yours', 'not_your_invoice')
    const all = (invoice.stripe_payments && typeof invoice.stripe_payments === 'object' ? invoice.stripe_payments : {}) as Record<string, Row>
    const known = all[piId]
    // recorded_at: payments recorded before stripe_payments existed
    if (known?.state === 'recorded' || (isDone && !known && meta.recorded_at)) return no(409, 'This payment has already been recorded', 'already_recorded')
    if (state === 'failed' && !known) return no(409, 'The payment has not completed', 'payment_not_complete')
    if (known?.state === state) return { status: 200, body: { ok: true, status: invoice.status, state } }

    const entry: Row = { ...known, state, cents: amountCents, items, method: (pi.payment_method_types as string[] | undefined)?.[0] === 'us_bank_account' ? 'bank' : 'card', started_at: known?.started_at || new Date(Number(pi.created) * 1000 || now).toISOString() }
    delete entry.verify_url
    if (state === 'verify') entry.verify_url = String(((next.verify_with_microdeposits || {}) as Row).hosted_verification_url || '')
    if (state === 'failed') { entry.failed_at = new Date(now).toISOString(); entry.reason = String(((pi.last_payment_error || {}) as Row).message || '').slice(0, 300) }
    const change: Row = { stripe_payments: { ...all, [piId]: entry } }
    if (isDone) {
      entry.settled_at = new Date(now).toISOString()
      const totalCents = Math.round((parseFloat(String(invoice.total ?? 0)) || 0) * 100)
      const prevCents = invoice.status === 'paid' ? totalCents : Math.round(paidFromNotes(String(invoice.notes || '')) * 100)
      change.status = prevCents + amountCents >= totalCents ? 'paid' : 'partial'
      change.notes = paymentNotes(String(invoice.notes || ''), items, amountCents, new Date(now).toLocaleDateString('en-US', { timeZone: 'Asia/Yerevan' }))
    }
    const saved = await db(deps, `invoices?id=eq.${invoiceId}&updated_at=eq.${encodeURIComponent(String(invoice.updated_at))}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(change) })
    if (!saved.ok) return no(502, 'Could not update the invoice, please try again')
    if (!Array.isArray(saved.data) || !saved.data.length) continue   // changed in between: read it again
    if (isDone) await stripe(deps, `payment_intents/${piId}`, new URLSearchParams({ 'metadata[recorded_at]': new Date(now).toISOString() }))   // a note for the Stripe dashboard
    return { status: 200, body: { ok: true, status: change.status || invoice.status, state, ...(entry.verify_url ? { verifyUrl: entry.verify_url } : {}) } }
  }
  return no(503, 'The invoice is being changed at this moment, please try again', 'busy')
}

// The identifiers in invoices.student_id that belong to the signed-in student (null: not a student session)
async function studentIds(portalToken: string | null, deps: PayDeps): Promise<Set<string> | null | 'unavailable'> {
  const who = await verifyPortalToken(deps.env('ADMIN_TOKEN_SECRET') || '', portalToken, (deps.now || Date.now)())
  if (!who || who.role !== 'student' || !UUID_RE.test(who.sub)) return null
  const st = await db(deps, `students?select=id,student_id&application_id=eq.${who.sub}&limit=1`)
  if (!st.ok) return 'unavailable'
  const s = Array.isArray(st.data) && st.data.length ? st.data[0] as Row : null
  return new Set([who.sub, String(s?.id || ''), String(s?.student_id || '')].filter(Boolean))
}
const configured = (deps: PayDeps) => (deps.env('ADMIN_TOKEN_SECRET') || '').length >= 32 && !!deps.env('STRIPE_SECRET_KEY')

// The student's page, right after Stripe accepted the payment
export async function recordInvoicePayment(body: Row, portalToken: string | null, deps: PayDeps): Promise<Answer> {
  if (!configured(deps)) return no(503, 'Payments are not configured')
  const mine = await studentIds(portalToken, deps)
  if (mine === 'unavailable') return no(502, 'Could not load the student')
  if (!mine) return no(401, 'Please sign in again', 'unauthorized')
  const invoiceId = String(body.invoiceId || '')
  if (!UUID_RE.test(invoiceId)) return no(400, 'paymentIntentId and invoiceId are required')
  return await settlePayment(String(body.paymentIntentId || ''), deps, { invoiceId, mine, items: cleanItems(body.items), amountCents: Math.round(Number(body.amountCents) || 0) })
}

// Asks Stripe again about the transfers of an invoice that are still on their way. For the student whose invoice it is, and the owner account.
export async function refreshInvoicePayments(body: Row, tokens: { portal: string | null; admin: string | null }, deps: PayDeps): Promise<Answer> {
  if (!configured(deps)) return no(503, 'Payments are not configured')
  const invoiceId = String(body.invoiceId || '')
  if (!UUID_RE.test(invoiceId)) return no(400, 'invoiceId is required')
  const admin = tokens.admin ? await verifyAdminToken(deps.env('ADMIN_TOKEN_SECRET')!, tokens.admin, (deps.now || Date.now)()) : null
  const isOwner = admin ? await isFinanceOwner(admin.sub, deps) : false
  const mine = isOwner ? undefined : await studentIds(tokens.portal, deps)
  if (isOwner === null || mine === 'unavailable') return no(502, 'Could not check the session')
  if (mine === null) return no(401, 'Please sign in again', 'unauthorized')
  const inv = await db(deps, `invoices?select=student_id,stripe_payments&id=eq.${invoiceId}&limit=1`)
  if (!inv.ok) return no(502, 'Could not load the invoice')
  const invoice = Array.isArray(inv.data) && inv.data.length ? inv.data[0] as Row : null
  if (!invoice || (mine && !mine.has(String(invoice.student_id || '')))) return no(403, 'This invoice is not yours', 'not_your_invoice')
  const open = Object.entries((invoice.stripe_payments || {}) as Record<string, Row>).filter(([, p]) => p?.state === 'processing' || p?.state === 'verify').slice(0, 10)
  let changed = 0
  for (const [id, p] of open) {
    const r = await settlePayment(id, deps, { invoiceId, mine: mine || undefined, items: cleanItems(p.items), amountCents: Number(p.cents) || 0 })
    if (r.body.ok && r.body.state !== p.state) changed++
  }
  return { status: 200, body: { ok: true, checked: open.length, changed } }
}
