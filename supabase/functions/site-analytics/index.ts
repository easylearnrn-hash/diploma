// Deploy (visitors have no session, so the platform's JWT check is off; reports check the admin token themselves):
//   supabase functions deploy site-analytics --no-verify-jwt --project-ref eyhksbiceueoiamwnqpr
import { handle } from './handler.ts'

Deno.serve((req) => handle(req, { env: (name) => Deno.env.get(name), fetchFn: fetch }))
