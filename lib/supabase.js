const oidc = require('@vercel/oidc');

// A public endpoint address, never an API key. The Edge Function accepts
// only tokens issued for this audience and this production deployment.
const projectRef = process.env.STUDIOHISAB_SUPABASE_REF || 'seysvzamzwpfqyeewlbx';

function createStore(ref = projectRef, getToken = oidc.getVercelOidcToken, send = fetch) {
  async function call(operation, fields = {}) {
    if (!/^[a-z0-9]{20}$/.test(ref || '')) throw Error('Missing Supabase project reference');
    const endpoint = 'https://' + ref + '.supabase.co/functions/v1/studiohisab-signups';
    const token = await getToken({
      audience: endpoint, signal: AbortSignal.timeout(5000)
    }).catch(() => { throw Error('identity'); });
    const response = await send(endpoint, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation, ...fields })
    });
    if (response.status === 401 || response.status === 403) throw Error('denied');
    if (response.status !== 200) throw Error('Signup store unavailable');
    const data = await response.json();
    if (data?.ok !== true) throw Error('Signup operation failed');
    return data;
  }

  return {
    async ready() { await call('ready'); return true; },
    async save(email) { await call('save', { email }); },
    async page(offset) {
      const { rows, cursor } = await call('page', { offset });
      if (!Array.isArray(rows)) throw Error('Invalid signup list');
      return { rows, cursor };
    }
  };
}
module.exports = { ...createStore(), createStore };
