import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import test from 'node:test';
import { onSessionChange } from '../src/session.mjs';

test('a page that comes back after a sign-out is told once, and not while Safari is still restoring it', async t => {
  const names = ['window', 'document', 'localStorage'];
  t.after(() => { for (const name of names) delete globalThis[name]; });
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { cookie: 'a=1; decks_visit=first', documentElement: { dataset: { visit: 'first' } } });
  globalThis.localStorage = { setItem() {} };
  const told = [];
  onSessionChange(visit => { told.push(visit); });
  const comeBack = () => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
  };
  comeBack();
  await pause(5);
  assert.deepEqual(told, []);
  document.cookie = 'decks_visit=out; a=1';
  comeBack();
  assert.deepEqual(told, [], 'Safari ignores a reload asked for now');
  await pause(5);
  assert.deepEqual(told, ['out']);

  // Another key came while this page was loading.
  onSessionChange(visit => { told.push(`second ${visit}`); });
  await pause(5);
  assert.deepEqual(told, ['out', 'second out']);
  // A browser that hides its cookies from pages must not load this one again and again.
  document.cookie = '';
  onSessionChange(visit => { told.push(`third ${visit}`); });
  await pause(5);
  assert.deepEqual(told, ['out', 'second out']);
});
