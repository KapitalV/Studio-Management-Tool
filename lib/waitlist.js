const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const blob = require('@vercel/blob');

const prefix = 'studiohisab/waitlist/';
const digest = value => createHash('sha256').update(value).digest('hex');
function localFolder() {
  // Never rely on a function's temporary disk or save records under a web root.
  if (process.env.VERCEL || !process.env.MAIL_DATA_DIR) return null;
  const dir = path.resolve(process.env.MAIL_DATA_DIR);
  if (dir === process.cwd() || dir.startsWith(process.cwd() + path.sep)) {
    throw Error('Choose a private folder outside the project');
  }
  return dir;
}
function configured() {
  return Boolean(localFolder() || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

async function save(email) {
  if (!configured()) throw Error('Storage unavailable');
  const dir = localFolder();
  const key = digest(email) + '.json';
  const data = JSON.stringify({ email, createdAt: new Date().toISOString() });
  if (dir) {
    await fs.mkdir(dir, {recursive:true, mode:0o700});
    const filename = path.join(dir, key);
    try {
      await fs.writeFile(filename, data, {flag:'wx', mode:0o600});
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (JSON.parse(await fs.readFile(filename, 'utf8')).email !== email) throw e;
    }
    return;
  }
  const pathname = prefix + key;
  try {
    await blob.put(pathname, data, {
      access:'private', contentType:'application/json', addRandomSuffix:false, allowOverwrite:false
    });
  } catch (e) {
    // Confirm an existing record before treating a duplicate or ambiguous write as success.
    const existing = await readBlob(pathname);
    if (existing.email !== email) throw e;
  }
}

async function readBlob(pathname) {
  const file = await blob.get(pathname, {access:'private', useCache:false});
  if (file?.statusCode !== 200) throw Error('Record unavailable');
  return new Response(file.stream).json();
}

async function page(cursor) {
  if (!configured()) throw Error('Storage unavailable');
  const dir = localFolder();
  const size = 50;
  if (dir) {
    await fs.mkdir(dir, {recursive:true, mode:0o700});
    const keys = (await fs.readdir(dir)).filter(k => /^[\da-f]{64}\.json$/.test(k)).sort();
    const offset = Number(cursor || 0);
    const rows = await Promise.all(keys.slice(offset, offset + size).map(async key =>
      JSON.parse(await fs.readFile(path.join(dir, key), 'utf8'))));
    return {rows, cursor:offset + size < keys.length ? String(offset + size) : null};
  }
  const result = await blob.list({prefix, limit:size, cursor:cursor || undefined});
  const rows = [];
  for (let i = 0; i < result.blobs.length; i += 8) {
    const batch = result.blobs.slice(i, i + 8);
    rows.push(...await Promise.all(batch.map(file => readBlob(file.pathname))));
  }
  return {rows, cursor:result.hasMore ? result.cursor : null};
}
module.exports = {configured, save, page, digest};
