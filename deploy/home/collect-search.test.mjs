import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectSearch } from './collect-search.mjs';

test('preserves query order and successful rows after a timeout', async () => {
  const first = Promise.withResolvers();
  const result = collectSearch([
    first.promise,
    Promise.reject(new Error('timeout')),
    Promise.resolve([2]),
  ]);
  first.resolve([1]);
  assert.deepEqual(await result, [1, 2]);
});

test('returns available rows after the grace period', async () => {
  const slow = Promise.withResolvers();
  const result = await collectSearch([slow.promise, Promise.resolve([2])], 0);
  slow.resolve([1]);
  assert.deepEqual(result, [2]);
});

test('an empty response cannot end the search early', async () => {
  const slow = Promise.withResolvers();
  const result = collectSearch([Promise.resolve([]), slow.promise], 0);
  setTimeout(() => slow.resolve([1]), 5);
  assert.deepEqual(await result, [1]);
});

test('distinguishes no matches from a failed search', async () => {
  assert.deepEqual(await collectSearch([Promise.resolve([])]), []);
  await assert.rejects(
    collectSearch([Promise.resolve([]), Promise.reject(new Error('timeout'))]),
    /timeout/
  );
});
