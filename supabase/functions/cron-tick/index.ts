import { withSupabase } from 'npm:@supabase/server@1'

Deno.serve(
  withSupabase({ auth: 'secret' }, (_req, _ctx) =>
    Promise.resolve(Response.json({ error: 'not_implemented' }, { status: 501 }))),
)
