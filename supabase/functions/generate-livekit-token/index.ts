import { handleLiveKitToken } from './handler.ts'

Deno.serve((req) => handleLiveKitToken(req, { env: (n) => Deno.env.get(n), fetchFn: fetch }))
