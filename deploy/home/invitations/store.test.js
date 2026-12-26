import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { credentials, openStore } from './store.mjs';

function fixture() {
  const db = new DatabaseSync(':memory:');
  const driver = {
    exec: (sql, args = []) => ({ rowCount: db.prepare(sql).run(...args).changes }),
    query: (sql, args = []) => db.prepare(sql).all(...args),
    maybeOne: (sql, args = []) => db.prepare(sql).get(...args),
  };
  return { db, driver };
}

test('normalizes codes and logins only, rejects reserved names and weak passwords', () => {
  const body = { Username: ' Test_1 ', Pw: ' 1A_long/pass ', Code: 'aB-cD EF' };
  assert.deepEqual(credentials(body), { name: 'test_1', password: body.Pw, code: 'ABCDEF' });
  for (const Username of ['Home', 'ADMIN', 'Player', 'a', 'user/admin', '-aa', {}, 'a'.repeat(33)])
    assert.equal(credentials({ ...body, Username }), null);
  for (const Pw of [null, '1234567', '        ', 'a'.repeat(129)])
    assert.equal(credentials({ ...body, Pw }), null);
});

test('revoked and expired codes fail both before and during the transaction', async () => {
  const { db, driver } = fixture();
  const store = await openStore(driver);
  const issue = async () => (await store.issue()).replaceAll('-', '');
  const first = await issue();
  assert.ok(await store.active(first));
  assert.ok(await store.revoke(1));
  assert.equal(await store.revoke(1), false);
  const second = await issue();
  db.exec('UPDATE home_invitations SET expires=0 WHERE id=2');
  for (const code of [first, second, 'INVALID']) {
    assert.equal(await store.active(code), false);
    await assert.rejects(store.claim(driver, code, 'user', 'uuid'));
  }
  db.close();
});

test('failed insert rolls back claim, unique names and single use survive reopening', async () => {
  const { db, driver } = fixture();
  const store = await openStore(driver);
  const code = (await store.issue()).replaceAll('-', '');
  db.exec('BEGIN');
  await store.claim(driver, code, 'alice', 'a');
  db.exec('ROLLBACK');
  assert.equal(await store.lookup('alice'), undefined);
  assert.ok(await store.active(code));
  await store.claim(driver, code, 'alice', 'a');
  const again = await openStore(driver);
  assert.equal(await again.lookup('alice'), 'a');
  await assert.rejects(again.claim(driver, code, 'bob', 'b'));
  assert.equal(await again.revoke(1), false);
  const other = (await again.issue()).replaceAll('-', '');
  await assert.rejects(again.claim(driver, other, 'alice', 'c'));
  assert.ok(await again.active(other));
  assert.ok(!JSON.stringify(await again.list()).includes(code));
  db.close();
});
