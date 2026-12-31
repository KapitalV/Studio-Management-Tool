// The only caller is the production Vercel backend. No browser receives a
// database credential, and the owner link stays on the website.
export async function handle(request, { url, verify, secret, send = fetch }) {
  const reply = (status, data = {}) => Response.json({ ok: status === 200, ...data },
    { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (request.method !== 'POST') return reply(405);
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!token) return reply(401);
  try { await verify(token); } catch { return reply(403); }

  const input = await request.json().catch(() => null);
  const table = url + '/rest/v1/studiohisab_signups';
  try {
    const key = secret();
    if (!key) return reply(503);
    const headers = { apikey: key };
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
    const options = { headers, redirect: 'error', signal: AbortSignal.timeout(7500) };
    if (input?.operation === 'ready') {
      const res = await send(table + '?select=email,signed_up_utc&limit=0',
        { ...options, method: 'HEAD' });
      return reply(res.ok ? 200 : 503);
    }
    if (input?.operation === 'save') {
      const email = input.email;
      if (typeof email !== 'string' || email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[a-z]{2,63}$/.test(email)) return reply(400);
      const res = await send(table + '?on_conflict=email', {
        ...options, method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({ email })
      });
      return reply(res.ok ? 200 : 503);
    }
    if (input?.operation === 'page') {
      const offset = input.offset;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 999999999) return reply(400);
      const res = await send(table + '?select=email,signed_up_utc&order=signed_up_utc.asc,email.asc' +
        '&offset=' + offset + '&limit=500', options);
      if (!res.ok) return reply(503);
      const rows = (await res.json()).map(row => ({
        email: row.email, createdAt: new Date(row.signed_up_utc).toISOString()
      }));
      return reply(200, { rows, cursor: rows.length === 500 ? String(offset + 500) : null });
    }
    return reply(400);
  } catch {
    return reply(503);
  }
}
