/** Dedicated private staging entrypoint. Never deploy this to a live project. */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { createTabletopHttpHandler } from '../_shared/tabletop-service.js';
const ref = 'wikcykvzeosaijizkakz';
const url = Deno.env.get('SUPABASE_URL') ?? '';
const key = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const origin = Deno.env.get('ALLOWED_ORIGIN') ?? '';
const admin = createClient(url, secret, { auth: { persistSession: false } });
Deno.serve(createTabletopHttpHandler({
  allowedOrigin(value: string | null) { return value === origin ? value : null; },
  async authenticate(token: string) {
    if (url !== `https://${ref}.supabase.co`) return null;
    const client = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    const access = await admin.rpc('tabletop_staging_actor_allowed', { p_actor: data.user.id });
    return !access.error && access.data === true ? data.user.id : null;
  },
  async rpc(name: string, args: Record<string, unknown>) { return admin.rpc(name, args); },
}));
