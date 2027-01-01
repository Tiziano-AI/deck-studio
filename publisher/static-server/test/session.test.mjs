import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import test from 'node:test';
import { onSessionChange } from '../src/session.mjs';

test('a page that comes back after a sign-out is told once, and not while Safari is still restoring it', async t => {
  const names = ['window', 'document', 'localStorage', 'sessionStorage'];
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
  // Nor one whose cookie never reaches the server: once is enough, until another visit begins.
  const kept = new Map();
  globalThis.sessionStorage = { getItem: name => kept.get(name) ?? null, setItem: (name, value) => { kept.set(name, value); } };
  for (const cookie of ['stuck', 'stuck', 'stuck', 'next']) {
    document.cookie = `decks_visit=${cookie}`;
    onSessionChange(visit => { told.push(`fourth ${visit}`); });
    await pause(5);
  }
  assert.deepEqual(told.filter(said => said.startsWith('fourth')), ['fourth stuck', 'fourth next']);
  // Where the page may store nothing, it can't tell that it has tried, and doesn't.
  globalThis.sessionStorage = { getItem() { throw new Error('blocked'); } };
  onSessionChange(visit => { told.push(`blocked ${visit}`); });
  await pause(5);
  assert.ok(!told.includes('blocked next'));
  document.cookie = 'decks_visit=out';
  comeBack();
  await pause(5);
  assert.equal(told.at(-1), 'blocked out', 'a change while it is open still counts');
  // A page made after a sign-out stays when that cookie runs out. A later sign-in or sign-out counts all the same.
  document.documentElement.dataset.visit = 'out';
  onSessionChange(visit => { told.push(`after ${visit}`); });
  for (const cookie of ['decks_visit=out', '', 'decks_visit=out', '', 'decks_visit=another', '']) {
    document.cookie = cookie;
    comeBack();
    await pause(5);
  }
  assert.deepEqual(told.filter(said => said.startsWith('after')), ['after out', 'after another']);
  // The answer to a form names no visit: loading it again would send the form again.
  delete document.documentElement.dataset.visit;
  onSessionChange(() => { told.push('fifth'); });
  comeBack();
  await pause(5);
  assert.ok(!told.includes('fifth'));
});
