/** Saved tabletop actions authenticated through Supabase Auth. */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.95.0';
import { resolveCorsOrigin } from '../_shared/turn-integrity.js';
import { createTabletopHttpHandler } from '../_shared/tabletop-service.js';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const publicKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '';
const secretKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const handler = createTabletopHttpHandler({
  allowedOrigin(origin: string | null) {
    return resolveCorsOrigin(origin, Deno.env.get('ALLOWED_ORIGIN'));
  },
  async authenticate(token: string) {
    if (!url || !publicKey || !secretKey) return null;
    const userClient = createClient(url, publicKey, { auth: { persistSession: false } });
    const { data, error } = await userClient.auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    if (!url || !secretKey) return { data: null, error: { code: 'PGRST205' } };
    const adminClient = createClient(url, secretKey, { auth: { persistSession: false } });
    return adminClient.rpc(name, args);
  },
});

Deno.serve(handler);
