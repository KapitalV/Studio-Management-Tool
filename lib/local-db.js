const { DatabaseSync } = require('node:sqlite');
const { mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

const schema = readFileSync(path.join(__dirname, '../db/0000_waitlist.sql'), 'utf8');
const insert = `INSERT INTO launch_waitlist (email, signed_up_utc) VALUES (?, ?)
                ON CONFLICT(email) DO NOTHING`;

async function withDatabase(dir, readPrevious, action) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, 'signups.sqlite'), { timeout: 5000 });
  try {
    const version = () => db.prepare('PRAGMA user_version').get().user_version;
    if (version() === 0) {
      // Read the old files before taking the write lock. Two first requests
      // can arrive together, so check the migration version again inside it.
      const previous = await readPrevious(dir);
      db.exec('BEGIN IMMEDIATE');
      if (version() === 0) {
        db.exec(schema);
        const add = db.prepare(insert);
        for (const row of previous) add.run(row.email, row.createdAt);
        db.exec('PRAGMA user_version = 1');
      }
      db.exec('COMMIT');
    }
    if (version() !== 1) throw Error('Unknown signup database version');
    return action(db);
  } finally {
    // Closing also rolls back an interrupted migration.
    db.close();
  }
}

function save(dir, readPrevious, email) {
  return withDatabase(dir, readPrevious, db => {
    db.prepare(insert).run(email, new Date().toISOString());
  });
}

function page(dir, readPrevious, offset) {
  return withDatabase(dir, readPrevious, db => {
    const rows = db.prepare(`SELECT email, signed_up_utc AS createdAt
      FROM launch_waitlist ORDER BY rowid LIMIT 1001 OFFSET ?`).all(offset)
      .map(row => ({ ...row }));
    const more = rows.length > 1000;
    if (more) rows.pop();
    return { rows, cursor: more ? String(offset + rows.length) : null };
  });
}

module.exports = { save, page };
