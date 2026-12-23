import { test, expect } from '@playwright/test';
import { createLock, opensLock } from '../src/password.js';

test('only the password itself opens the lock, which does not contain it', async () => {
  const lock = await createLock('güneş ışığı', 1_000);
  expect(JSON.stringify(lock)).not.toContain('güneş');
  expect(await opensLock(lock, 'güneş ışığı')).toBe(true);
  // Typed on a keyboard that sends letters and accents separately.
  expect(await opensLock(lock, 'güneş ışığı'.normalize('NFD'))).toBe(true);
  for (const wrong of ['', 'gunes isigi', 'Güneş ışığı', 'güneş ışığı ']) {
    expect(await opensLock(lock, wrong), wrong).toBe(false);
  }
  // The same password twice: a new salt, another hash.
  expect((await createLock('güneş ışığı', 1_000)).hash).not.toBe(lock.hash);
});

test('without a password set anything opens it', async () => {
  expect(await opensLock({}, 'x')).toBe(true);
});
