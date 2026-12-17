// supabase-js sends ?columns="a","b" with every multi-row insert/upsert (the union of the rows' keys). PostgREST then writes only those
// columns, filling missing ones with their defaults. It is accepted when every listed column appears in the request body, whose keys
// the access rules check anyway; a column that is listed but absent from the body could be filled with a default, so that is refused.
export function columnsParamOk(params: URLSearchParams, body: ArrayBuffer | undefined): boolean {
  const raw = params.getAll('columns')
  if (!raw.length) return true
  if (raw.length > 1 || !body || !body.byteLength) return false
  let keys: Set<string>
  try {
    const v = JSON.parse(new TextDecoder().decode(body))
    const rows = (Array.isArray(v) ? v : [v]) as Record<string, unknown>[]
    keys = new Set(rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))
  } catch (_e) {
    return false
  }
  const cols = raw[0].split(',').map((c) => c.trim().replace(/^"|"$/g, '')).filter(Boolean)
  return cols.length > 0 && cols.every((c) => keys.has(c))
}
