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

const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const filename = 'signups.csv';
const remote = 'studiohisab/' + filename;
const header = 'Email,Signed up (UTC)';
const readOptions = {access:'private', useCache:false};

// The form accepts only unquoted, single-line ASCII addresses. Protect
// spreadsheet users, keeping genuine leading apostrophes reversible.
function encode(rows) {
  return [header, ...rows.map(({email, createdAt}) => {
    if (!/^[^\s",@]+@[a-z0-9.-]+$/.test(email) || new Date(createdAt).toISOString() !== createdAt)
      throw Error('Invalid signup');
    const safe = /^[=+@'-]/.test(email) ? "'" + email : email;
    return '"' + safe + '","' + createdAt + '"';
  })].join('\r\n') + '\r\n';
}
function decode(text) {
  const lines = text.split('\r\n');
  if (lines.shift() !== header || lines.pop() !== '') throw Error('Invalid file');
  const rows = lines.map(line => {
    const match = /^"([^",]+)","([^",]+)"$/.exec(line);
    if (!match) throw Error('Invalid row');
    return {email:match[1].replace(/^'/,''), createdAt:match[2]};
  });
  if (encode(rows) !== text) throw Error('Invalid or truncated CSV');
  return rows;
}

// On first use, import previous private JSON files without deleting them.
async function legacy(dir) {
  const valid = name => /^[a-f0-9]{64}\.json$/.test(name);
  const rows = [];
  if (dir) {
    for (const key of (await fs.readdir(dir)).filter(valid))
      rows.push(JSON.parse(await fs.readFile(path.join(dir,key),'utf8')));
  } else {
    let cursor;
    do {
      const batch = await blob.list({prefix, cursor, limit:100});
      for (let i=0; i<batch.blobs.length; i+=8) {
        const group = batch.blobs.slice(i,i+8).filter(b => valid(b.pathname.slice(prefix.length)));
        rows.push(...await Promise.all(group.map(async b => {
          const file = await blob.get(b.pathname,readOptions);
          if (file?.statusCode !== 200) throw Error('Cannot import');
          return new Response(file.stream).json();
        })));
      }
      cursor = batch.hasMore ? batch.cursor : undefined;
    } while (cursor);
  }
  rows.sort((a,b) => a.createdAt.localeCompare(b.createdAt));
  return decode(encode(rows));
}

async function updateLocal(dir, entry) {
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const file = path.join(dir,filename);
  const lock = file + '.lock';
  for (let attempt=0; ; attempt++) {
    try { await fs.mkdir(lock,{mode:0o700}); break; }
    catch (err) {
      if (err.code !== 'EEXIST' || attempt >= 100) throw err;
      await delay(10 + Math.random()*30);
    }
  }
  const temp = path.join(lock,randomUUID());
  try {
    let rows, create = false;
    try { rows = decode(await fs.readFile(file,'utf8')); }
    catch (err) {
      if (err.code !== 'ENOENT') throw err;
      rows = await legacy(dir);
      create = true;
    }
    if (entry && !rows.some(r => r.email === entry.email)) rows.push(entry);
    else if (!create) return rows;
    await fs.writeFile(temp,encode(rows),{mode:0o600,flag:'wx'});
    await fs.rename(temp,file);
    return rows;
  } finally {
    await fs.rm(temp,{force:true});
    await fs.rmdir(lock);
  }
}

async function update(entry) {
  if (!configured()) throw Error('Storage unavailable');
  const dir = localFolder();
  if (dir) return updateLocal(dir,entry);
  for (let attempt=0; ; attempt++) {
    const file = await blob.get(remote,readOptions);
    if (file && (file.statusCode !== 200 || !file.blob?.etag)) throw Error('Cannot read CSV');
    const rows = file ? decode(await new Response(file.stream).text()) : await legacy(null);
    if (entry && !rows.some(r => r.email === entry.email)) rows.push(entry);
    else if (file) return rows;
    try {
      await blob.put(remote,encode(rows),{
        access:'private', contentType:'text/csv; charset=utf-8', addRandomSuffix:false,
        ...(file ? {ifMatch:file.blob.etag} : {allowOverwrite:false})
      });
      return rows;
    } catch (err) {
      // Concurrent creation or replacement. Never overwrite an unseen version.
      if (attempt >= 6 || (file && !(err instanceof blob.BlobPreconditionFailedError))) throw err;
      await delay(25 * 2**attempt + Math.random()*50);
    }
  }
}
async function save(email) {
  await update({email,createdAt:new Date().toISOString()});
}
async function page(cursor) {
  const rows = await update();
  const offset = Number(cursor || 0);
  return {rows:rows.slice(offset,offset+1000),cursor:offset+1000 < rows.length ? String(offset+1000) : null};
}
module.exports = {configured,save,page,digest};
