import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  toFirestoreFields,
  fromFirestoreDoc,
  FirestoreClient,
  resetFirestoreCaches
} from '../src/firestore.js';
import { resetBlizzardCaches } from '../src/blizzard.js';
import {
  mergeCharacterIntoCraftingDirectory,
  runScheduledArmoryTick
} from '../src/armory.js';
import worker from '../worker.js';

function makeJsonResponse(body, status = 200) {
  return new Response(body === null ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function signTestSession(payload, secret = 'test-session-secret-hmac') {
  const b64Data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(b64Data).digest('base64url');
  return `bse_session=${b64Data}.${sig}`;
}

describe('Cloudflare Worker CPU, OAuth Token & State Caching, and Cron Safety', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
    resetFirestoreCaches();
    resetBlizzardCaches();
  });

  it('reuses RSA CryptoKey and Google OAuth2 access token across separate FirestoreClient instances', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' }
    });

    const serviceAccountKey = JSON.stringify({
      client_email: 'bse-worker@test-project.iam.gserviceaccount.com',
      private_key: privateKey
    });

    const env = {
      FIRESTORE_PROJECT_ID: 'bse-oauth-test',
      GCP_SERVICE_ACCOUNT_KEY: serviceAccountKey
    };

    let oauthCalls = 0;
    let firestoreReads = 0;
    const baseClient = new FirestoreClient(env);
    const seedState = baseClient.getDefaultBseState();

    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr === 'https://oauth2.googleapis.com/token') {
        oauthCalls++;
        return makeJsonResponse({ access_token: `goog-tok-${oauthCalls}`, expires_in: 3600 });
      }
      if (urlStr.endsWith('/exchange/bse_state') && (!init.method || init.method === 'GET')) {
        firestoreReads++;
        assert.equal(init.headers?.Authorization, 'Bearer goog-tok-1');
        return makeJsonResponse({
          name: `${baseClient.docPathPrefix}/exchange/bse_state`,
          ...toFirestoreFields(seedState)
        });
      }
      return makeJsonResponse({}, 404);
    };

    // Simulate 5 separate HTTP requests creating 5 separate FirestoreClient instances
    for (let i = 0; i < 5; i++) {
      const perRequestClient = new FirestoreClient(env);
      const state = await perRequestClient.getBseState();
      assert.equal(state.season, 1);
    }

    assert.equal(firestoreReads, 5);
    assert.equal(oauthCalls, 1, 'Expected Google OAuth2 JWT signing + token exchange only once across all requests');
  });

  it('serves cached GET /api/exchange/state, returns 304 on matching ?since=/ETag, skips 60s roster sync, and invalidates immediately on settings save', async () => {
    const env = {
      FIRESTORE_PROJECT_ID: 'bse-cache-test',
      SESSION_SECRET: 'test-session-secret-hmac',
      DISCORD_GUILD_ID: 'guild-123',
      DISCORD_BOT_TOKEN: 'bot-tok-123'
    };
    const fsClient = new FirestoreClient(env);
    const docs = new Map();
    const initial = fsClient.getDefaultBseState();
    initial.lastRosterSyncAt = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // > 60s old
    docs.set('exchange/bse_state', initial);

    let stateGetCount = 0;
    let discordMembersCalls = 0;

    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.includes('discord.com/api/v10/guilds/')) {
        discordMembersCalls++;
        return makeJsonResponse([]);
      }
      if (urlStr.startsWith('https://firestore.googleapis.com/v1/')) {
        const prefix = `https://firestore.googleapis.com/v1/${fsClient.docPathPrefix}/`;
        const rel = urlStr.slice(prefix.length);
        if (rel === 'exchange_audit_log' && init.method === 'POST') {
          return makeJsonResponse({ name: `${fsClient.docPathPrefix}/exchange_audit_log/1` });
        }
        if (init.method === 'PATCH') {
          const raw = JSON.parse(init.body || '{}');
          const parsed = fromFirestoreDoc({ name: `${fsClient.docPathPrefix}/${rel}`, fields: raw.fields || {} });
          delete parsed._documentPath;
          delete parsed._id;
          docs.set(rel, parsed);
          return makeJsonResponse({ name: `${fsClient.docPathPrefix}/${rel}`, ...toFirestoreFields(parsed) });
        }
        if (rel === 'exchange/bse_state') stateGetCount++;
        if (!docs.has(rel)) return makeJsonResponse({ error: { code: 404 } }, 404);
        return makeJsonResponse({ name: `${fsClient.docPathPrefix}/${rel}`, ...toFirestoreFields(docs.get(rel)) });
      }
      return makeJsonResponse({}, 404);
    };

    const waitTasks = [];
    const ctx = { waitUntil: (p) => waitTasks.push(p) };

    // 1. First poll reads Firestore once and emits X-BSE-Version + ETag without triggering Discord roster sync
    const res1 = await worker.fetch(new Request('https://bse.teasy2ez.win/api/exchange/state'), env, ctx);
    assert.equal(res1.status, 200);
    const version1 = res1.headers.get('X-BSE-Version');
    const etag1 = res1.headers.get('ETag');
    assert.ok(version1);
    assert.equal(etag1, `"${version1}"`);
    await Promise.all(waitTasks);
    assert.equal(discordMembersCalls, 0, 'GET /api/exchange/state must not trigger Discord roster sync');
    assert.equal(stateGetCount, 1);

    // 2. Subsequent polls without ?since= hit pre-serialized memory cache (0 extra Firestore reads)
    for (let i = 0; i < 6; i++) {
      const r = await worker.fetch(new Request('https://bse.teasy2ez.win/api/exchange/state'), env, ctx);
      assert.equal(r.status, 200);
    }
    assert.equal(stateGetCount, 1);

    // 3. Polls with ?since= or If-None-Match return 304 Not Modified with empty body
    const res304Since = await worker.fetch(
      new Request(`https://bse.teasy2ez.win/api/exchange/state?since=${encodeURIComponent(version1)}`),
      env,
      ctx
    );
    assert.equal(res304Since.status, 304);
    assert.equal(await res304Since.text(), '');

    const res304Etag = await worker.fetch(
      new Request('https://bse.teasy2ez.win/api/exchange/state', {
        headers: { 'If-None-Match': etag1 }
      }),
      env,
      ctx
    );
    assert.equal(res304Etag.status, 304);
    assert.equal(stateGetCount, 1);

    // 4. Officer updates Weekly Cap -> cache invalidates immediately and returns updated state + new version
    const officerCookie = signTestSession({ id: 'off1', username: 'officer', isOfficer: true, issuedAt: Date.now() });
    const saveRes = await worker.fetch(
      new Request('https://bse.teasy2ez.win/api/exchange/settings/weekly-cap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: officerCookie },
        body: JSON.stringify({ enabled: true, cap: 85, resetDay: 3 })
      }),
      env,
      ctx
    );
    assert.equal(saveRes.status, 200);

    const resAfterSave = await worker.fetch(
      new Request(`https://bse.teasy2ez.win/api/exchange/state?since=${encodeURIComponent(version1)}`),
      env,
      ctx
    );
    assert.equal(resAfterSave.status, 200);
    const version2 = resAfterSave.headers.get('X-BSE-Version');
    assert.notEqual(version2, version1);
    const updatedPayload = await resAfterSave.json();
    assert.equal(updatedPayload.config.weeklyCap.cap, 85);
    assert.equal(updatedPayload.config.weeklyCap.resetDay, 3);
  });

  it('skips no-op Firestore writes in scheduled cron and preserves concurrent Officer settings updates during Discord roster sync', async () => {
    const env = {
      FIRESTORE_PROJECT_ID: 'bse-cron-test',
      SESSION_SECRET: 'test-session-secret-hmac',
      DISCORD_GUILD_ID: 'guild-123',
      DISCORD_BOT_TOKEN: 'bot-tok-123'
    };
    const fsClient = new FirestoreClient(env);
    const todayUtc = new Date().toISOString().slice(0, 10);
    const baseState = fsClient.getDefaultBseState();
    baseState.lastAutoBackupDate = todayUtc;
    baseState.wallets = {
      u1: {
        discordId: 'u1',
        username: 'thrall',
        globalName: 'Thrall',
        serverNickname: 'Warchief',
        avatarHash: 'av1',
        roles: ['r1'],
        spendableBones: 40,
        boneScore: 100,
        characters: []
      }
    };

    const docs = new Map();
    docs.set('exchange/bse_state', structuredClone(baseState));

    let stateReads = 0;
    let statePatches = 0;
    let discordMembers = [
      {
        user: { id: 'u1', username: 'thrall', global_name: 'Thrall', avatar: 'av1' },
        nick: 'Warchief',
        roles: ['r1']
      }
    ];
    let onDiscordMembersFetched = null;

    globalThis.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.startsWith('https://discord.com/api/v10/guilds/guild-123/members')) {
        if (onDiscordMembersFetched) await onDiscordMembersFetched();
        return makeJsonResponse(discordMembers);
      }
      if (urlStr.startsWith('https://firestore.googleapis.com/v1/')) {
        const prefix = `https://firestore.googleapis.com/v1/${fsClient.docPathPrefix}/`;
        const rel = urlStr.slice(prefix.length);
        if (rel === 'exchange_audit_log' && init.method === 'POST') {
          return makeJsonResponse({ name: `${fsClient.docPathPrefix}/exchange_audit_log/1` });
        }
        if (init.method === 'PATCH') {
          if (rel === 'exchange/bse_state') statePatches++;
          const raw = JSON.parse(init.body || '{}');
          const parsed = fromFirestoreDoc({ name: `${fsClient.docPathPrefix}/${rel}`, fields: raw.fields || {} });
          delete parsed._documentPath;
          delete parsed._id;
          docs.set(rel, parsed);
          return makeJsonResponse({ name: `${fsClient.docPathPrefix}/${rel}`, ...toFirestoreFields(parsed) });
        }
        if (rel === 'exchange/bse_state') stateReads++;
        if (!docs.has(rel)) return makeJsonResponse({ error: { code: 404 } }, 404);
        return makeJsonResponse({ name: `${fsClient.docPathPrefix}/${rel}`, ...toFirestoreFields(docs.get(rel)) });
      }
      return makeJsonResponse({}, 404);
    };

    // 1. No-op cron tick: 1 state read, 0 state PATCH writes!
    const tasks1 = [];
    await worker.scheduled({}, env, { waitUntil: (p) => tasks1.push(p) });
    await Promise.all(tasks1);
    assert.equal(stateReads, 1);
    assert.equal(statePatches, 0, 'Unchanged scheduled cron tick must perform 0 bse_state writes');

    // 2. Concurrent settings save while Discord roster fetch is in flight with a newly joined member
    discordMembers = [
      ...discordMembers,
      {
        user: { id: 'u2', username: 'sylvanas', global_name: 'Sylvanas', avatar: 'av2' },
        nick: 'Banshee',
        roles: []
      }
    ];
    const officerCookie = signTestSession({ id: 'off1', username: 'officer', isOfficer: true, issuedAt: Date.now() });
    onDiscordMembersFetched = async () => {
      // Officer saves Weekly Cap mid-flight while cron is fetching Discord members
      const res = await worker.fetch(
        new Request('https://bse.teasy2ez.win/api/exchange/settings/weekly-cap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: officerCookie },
          body: JSON.stringify({ enabled: true, cap: 125, resetDay: 4 })
        }),
        env,
        { waitUntil: () => {} }
      );
      assert.equal(res.status, 200);
    };

    const tasks2 = [];
    await worker.scheduled({}, env, { waitUntil: (p) => tasks2.push(p) });
    await Promise.all(tasks2);

    const savedState = docs.get('exchange/bse_state');
    assert.equal(savedState.config.weeklyCap.cap, 125, 'Concurrent Officer settings save must not be overwritten by cron roster sync');
    assert.ok(savedState.wallets.u2, 'Newly joined Discord member must also be imported');
  });

  it('prevents infinite cron force-refresh loops on 404, 0-profession, or missing-headshot characters and skips unchanged armory_crafting writes', async () => {
    const env = {
      BLIZZARD_CLIENT_ID: 'test-bnet-client-id',
      BLIZZARD_CLIENT_SECRET: 'test-bnet-secret',
      FIRESTORE_PROJECT_ID: 'bse-armory-loop-test'
    };
    const fsClient = new FirestoreClient(env);
    const state = fsClient.getDefaultBseState();
    state.config.armory = { enabled: true, autoSyncGuildRoster: false, guildSlug: 'black-sands' };
    state.wallets = {
      m1: {
        discordId: 'm1',
        characters: [
          {
            name: 'No',
            surname: 'Portrait',
            slug: 'no-portrait',
            // Synced 2h ago, missing avatarThumbUrl and 0 professions
            lastArmorySyncAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
            isPrimary: true
          },
          {
            name: 'Low',
            surname: 'Alt',
            slug: 'low-alt',
            isPrimary: false
          }
        ]
      }
    };

    const collections = new Map();
    let stateDoc = structuredClone(state);
    let directorySaves = 0;

    const firestore = {
      sanitizeDocId: (id) => fsClient.sanitizeDocId(id),
      async getBseState() { return structuredClone(stateDoc); },
      async saveBseState(next) { stateDoc = structuredClone(next); return true; },
      async getCollectionDoc(col, id) {
        return collections.get(`${col}/${id}`) ? structuredClone(collections.get(`${col}/${id}`)) : null;
      },
      async saveCollectionDoc(col, id, val) {
        if (col === 'armory_crafting' && id === 'directory') directorySaves++;
        collections.set(`${col}/${id}`, structuredClone(val));
        return true;
      },
      async batchGetCollectionDocs() { return {}; },
      async batchSaveCollectionDocs() { return true; }
    };

    let blizzardProfileHits = 0;
    const mockBlizzardFetch = async (url) => {
      const urlStr = String(url);
      if (urlStr === 'https://oauth.battle.net/token') {
        return makeJsonResponse({ access_token: 'bnet-tok', expires_in: 3600 });
      }
      const u = new URL(urlStr);
      if (u.pathname === '/profile/wow/character/no-portrait') {
        blizzardProfileHits++;
        return makeJsonResponse({
          name: 'No',
          surname: 'Portrait',
          level: 60,
          race: { name: 'Orc' },
          character_class: { name: 'Warrior' }
        });
      }
      if (u.pathname === '/profile/wow/character/low-alt') {
        blizzardProfileHits++;
        return makeJsonResponse({}, 404);
      }
      // Return 404 for character-media & professions (0 professions, still no portrait)
      return makeJsonResponse({}, 404);
    };

    // Tick 1 refreshes both candidates and stamps their lastArmorySyncAt
    const tick1 = await runScheduledArmoryTick(env, firestore, { fetchImpl: mockBlizzardFetch });
    assert.equal(tick1.charactersRefreshed, 2);
    assert.equal(blizzardProfileHits, 2);

    // Tick 2 immediately afterward should find 0 eligible candidates (no infinite retry loop!)
    const tick2 = await runScheduledArmoryTick(env, firestore, { fetchImpl: mockBlizzardFetch });
    assert.equal(tick2.charactersRefreshed, 0);
    assert.equal(blizzardProfileHits, 2);

    // Verify mergeCharacterIntoCraftingDirectory skips redundant writes when recipes are unchanged
    const sampleSnap = {
      found: true,
      slug: 'no-portrait',
      name: 'No',
      surname: 'Portrait',
      displayName: 'No Portrait',
      className: 'Warrior',
      level: 60,
      professions: {
        primaries: [{ name: 'Blacksmithing', skillPoints: 300, maxSkillPoints: 300, knownRecipes: [{ id: 12640, name: 'Lionheart Helm' }] }],
        secondaries: []
      }
    };
    await mergeCharacterIntoCraftingDirectory(sampleSnap, stateDoc, firestore);
    assert.equal(directorySaves, 1);
    await mergeCharacterIntoCraftingDirectory(sampleSnap, stateDoc, firestore);
    assert.equal(directorySaves, 1, 'Identical character recipes must not rewrite armory_crafting/directory');
  });
});
