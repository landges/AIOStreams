import { createHash, randomBytes } from 'node:crypto';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const digest = (code) => createHash('sha256').update(code).digest('hex');

export function credentials(body) {
  const { Username, Pw, Code } = body ?? {};
  if (
    typeof Username !== 'string' ||
    typeof Pw !== 'string' ||
    typeof Code !== 'string'
  )
    return null;
  const name = Username.trim().toLowerCase();
  if (
    !/^[a-z0-9][a-z0-9_-]{2,31}$/.test(name) ||
    ['admin', 'home', 'player'].includes(name) ||
    Pw.trim().length < 8 ||
    Pw.length > 128 ||
    Code.length > 80
  )
    return null;
  return { name, password: Pw, code: Code.replace(/[\s-]/g, '').toUpperCase() };
}

export async function openStore(db) {
  await db.exec(`CREATE TABLE IF NOT EXISTS home_invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, digest TEXT NOT NULL UNIQUE,
    created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER,
    username TEXT UNIQUE, uuid TEXT UNIQUE, used INTEGER
  )`);
  return {
    async issue() {
      const code = randomBytes(12).toString('hex').toUpperCase();
      const now = Date.now();
      await db.exec(
        'INSERT INTO home_invitations (digest, created, expires) VALUES (?, ?, ?)',
        [digest(code), now, now + WEEK]
      );
      return code.match(/.{4}/g).join('-');
    },
    list() {
      return db.query(`SELECT id, created, expires, revoked, username, used
        FROM home_invitations ORDER BY id DESC`);
    },
    async revoke(id) {
      const now = Date.now();
      return (
        (
          await db.exec(
            `UPDATE home_invitations SET revoked = ?
        WHERE id = ? AND revoked IS NULL AND used IS NULL AND expires > ?`,
            [now, id, now]
          )
        ).rowCount === 1
      );
    },
    async active(code) {
      return !!(await db.maybeOne(
        `SELECT id FROM home_invitations
        WHERE digest = ? AND used IS NULL AND revoked IS NULL AND expires > ?`,
        [digest(code), Date.now()]
      ));
    },
    async lookup(name) {
      const row = await db.maybeOne(
        'SELECT uuid FROM home_invitations WHERE username = ?',
        [name]
      );
      return row?.uuid;
    },
    // Called inside UserRepository.createUser's existing transaction.
    async claim(tx, code, name, uuid) {
      const now = Date.now();
      const result = await tx.exec(
        `UPDATE home_invitations SET username = ?, uuid = ?, used = ?
        WHERE digest = ? AND used IS NULL AND revoked IS NULL AND expires > ?`,
        [name, uuid, now, digest(code), now]
      );
      if (result.rowCount !== 1) throw new Error('Invitation unavailable');
    },
  };
}
