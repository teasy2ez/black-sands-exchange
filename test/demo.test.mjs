import { test } from 'node:test';
import assert from 'node:assert/strict';
import demo from '../demo/worker.js';
import app from '../worker.js';
import { DemoStore, MEMBER_ID } from '../demo/store.js';

function localKV() {
  const docs = new Map();
  return {
    async get(key) { return docs.has(key) ? JSON.parse(docs.get(key)) : null; },
    async put(key, value) { docs.set(key, value); },
    async delete(key) { docs.delete(key); },
    async list({ prefix = '' } = {}) {
      return { keys: [...docs.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true };
    }
  };
}

test('demo persists awards locally, enforces permissions and avoids external services', async () => {
  const realFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = () => { externalCalls++; throw new Error('Demo attempted an external network call'); };
  try {
    const bindings = {
      DEMO_STORE: localKV(),
      DISCORD_BOT_TOKEN: 'must-not-be-used', GCP_SERVICE_ACCOUNT_KEY: 'must-not-be-used',
      BLIZZARD_CLIENT_ID: 'must-not-be-used', BLIZZARD_CLIENT_SECRET: 'must-not-be-used',
      ASSETS: { fetch: async () => new Response('<body>Discord Sync Active</body>', { headers: { 'Content-Type': 'text/html' } }) }
    };
    const ctx = { waitUntil() {} };
    const call = (path, init) => demo.fetch(new Request(`http://localhost:8787${path}`, init), bindings, ctx);
    const auth = await (await call('/api/auth/discord/me')).json();
    assert.equal(auth.user.isOfficer, true);
    const award = {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: MEMBER_ID, amount: 10, reason: 'Demo raid' })
    };
    assert.equal((await call('/api/exchange/award', award)).status, 200);
    const saved = await new DemoStore(bindings.DEMO_STORE).getBseState();
    assert.equal(saved.wallets[MEMBER_ID].spendableBones, 75);
    assert.equal(saved.wallets[MEMBER_ID].boneScore, 130);
    assert.equal((await call('/api/exchange/award', {
      ...award, headers: { ...award.headers, Cookie: 'bse_demo_role=member' }
    })).status, 403);
    const guest = await (await call('/api/auth/discord/me', { headers: { Cookie: 'bse_demo_role=guest' } })).json();
    assert.equal(guest.authenticated, false);
    assert.equal((await call('/api/discord/sync-standings', { method: 'POST' })).status, 409);
    const switched = await call('/api/demo/session', {
      method: 'POST', headers: { Origin: 'http://localhost:8787', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'role=member'
    });
    assert.equal(switched.status, 303);
    assert.match(switched.headers.get('Set-Cookie'), /bse_demo_role=member/);
    assert.equal((await call('/api/exchange/backups/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    })).status, 200);
    const backups = await (await call('/api/exchange/backups')).json();
    assert.ok(backups.backups.length > 0);
    const html = await (await call('/')).text();
    assert.match(html, /LOCAL DEMO/);
    assert.doesNotMatch(html, /Discord Sync Active/);
    assert.equal((await call('/api/demo/reset', { method: 'POST', headers: { Origin: 'https://other.example' } })).status, 403);
    assert.equal((await call('/api/demo/reset', { method: 'POST', headers: { Origin: 'http://localhost:8787' } })).status, 303);
    assert.equal((await new DemoStore(bindings.DEMO_STORE).getBseState()).wallets[MEMBER_ID].spendableBones, 65);
    assert.equal((await demo.fetch(new Request('https://example.com/'), bindings, ctx)).status, 403);
    assert.equal(externalCalls, 0);
  } finally { globalThis.fetch = realFetch; }
});

test('production does not accept demo cookies or a demo flag as officer authentication', async () => {
  const response = await app.fetch(new Request('http://localhost:8787/api/exchange/award', {
    method: 'POST', headers: { Cookie: 'bse_demo_role=officer', 'Content-Type': 'application/json' }, body: '{}'
  }), { DEMO_MODE: 'true' }, {});
  assert.equal(response.status, 403);
});
