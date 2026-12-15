/** Committed narrative authority using Supabase Auth and campaign membership. */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { resolveCorsOrigin } from '../_shared/turn-integrity.js';
import { createNarrativeHttpHandler } from '../_shared/narrative-service.js';
const url = Deno.env.get('SUPABASE_URL') ?? '';
const key = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const origin = Deno.env.get('ALLOWED_ORIGIN') ?? '';
// The CLI's reserved internal URL belongs to its disposable local gateway.
const local = url === 'http://kong:8000' || /^http:\/\/127\.0\.0\.1:\d+$/.test(url);
const staging = url === 'https://wikcykvzeosaijizkakz.supabase.co';
const production = url === 'https://vtrfgckzpjgtmqsnumur.supabase.co';
const admin = createClient(url,secret,{auth:{persistSession:false}});
Deno.serve(createNarrativeHttpHandler({
  allowedOrigin(value: string | null) { return production ? resolveCorsOrigin(value,origin) : value === origin || (local && /^http:\/\/127\.0\.0\.1:\d+$/.test(value || '')) ? value : null; },
  async authenticate(token: string) {
    if (!local && !staging && !production) return null;
    const client = createClient(url,key,{auth:{persistSession:false}});
    const {data,error} = await client.auth.getUser(token);
    if (error || !data.user) return null;
    if (!staging) return data.user.id;
    const access = await admin.rpc('tabletop_staging_actor_allowed',{p_actor:data.user.id});
    return !access.error && access.data === true ? data.user.id : null;
  },
  async rpc(name: string, args: Record<string, unknown>) { return admin.rpc(name,args); },
}));
