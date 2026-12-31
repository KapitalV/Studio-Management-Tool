import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.3.1';
import { handle } from './handler.mjs';

const issuer = 'https://oidc.vercel.com/kapital-v';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));
const url = Deno.env.get('SUPABASE_URL')!;
const audience = url + '/functions/v1/studiohisab-signups';

async function verify(token: string) {
  await jwtVerify(token, keys, {
    issuer, audience,
    subject: 'owner:kapital-v:project:studio-management-tool:environment:production',
    requiredClaims: ['exp', 'iat'],
    clockTolerance: 5
  });
}

function secret() {
  return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default
    || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
}

Deno.serve(request => handle(request, { url, verify, secret }));
