// Payments and invoices belong to one account: the owner (hrachfilm@gmail.com), recognised by the unique id of the account and nothing else.
// E-mail address, role and permissions in the token or in the request do not count, so no other administrator (super administrators included)
// can get in through a role change, a renamed account or a hand-made request. Everything that is not the owner is refused.
//
// Unlike other admin checks this one is never cached: the account is looked up again for every request.
// Students keep their own invoices in the student portal (RULES.invoices in app-access.ts); that is a different way in, with its own rules.
// The database protects the owner's account row as well: supabase/finance-owner-only.sql (same id).

import type { GradeDeps } from './grade-access.ts'

export const FINANCE_OWNER_ID = 'e585ef2e-7415-487e-9fb9-1fb49514f730'
export const FINANCE_TABLES = new Set(['invoices', 'invoice_drafts', 'invoice_templates', 'monthly_expenses'])

// true: the owner; false: somebody else; null: the database could not be asked (treat as no)
export async function isFinanceOwner(adminId: string, deps: GradeDeps): Promise<boolean | null> {
  if (adminId !== FINANCE_OWNER_ID) return false
  const url = deps.env('SUPABASE_URL')
  const key = deps.env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  try {
    const res = await deps.fetchFn(`${url}/rest/v1/admin_users?select=id&id=eq.${FINANCE_OWNER_ID}&status=eq.active&is_primary=is.true&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    if (!res.ok) return null
    const rows = await res.json()
    return Array.isArray(rows) && rows.length === 1 && rows[0].id === FINANCE_OWNER_ID
  } catch (_e) {
    return null
  }
}

// A request for another table that also asks for a finance table (select=*,invoices(*))
export function embedsFinance(params: URLSearchParams): boolean {
  const names = [...FINANCE_TABLES].join('|')
  return params.getAll('select').some((v) => new RegExp(`(^|[^a-z0-9_])"?(${names})"?\\s*[!(]`, 'i').test(v))
}
