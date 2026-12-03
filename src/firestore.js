/**
 * Lightweight Google Cloud Firestore REST Client for Cloudflare Workers
 * Supports reading/writing documents with standard JSON serialization.
 */

// Helper: Convert JS object to Firestore Value format
export function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: val.toString() } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    // Safety check: If the array has non-numeric properties, it's being used as a dictionary/map.
    // Convert it to a mapValue so named keys (like claims['claim_123']) are never lost.
    const nonNumericKeys = Object.keys(val).filter(k => !/^\d+$/.test(k));
    if (nonNumericKeys.length > 0) {
      const fields = {};
      for (const [k, v] of Object.entries(val)) {
        fields[k] = toFirestoreValue(v);
      }
      return { mapValue: { fields } };
    }
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

// Helper: Convert Firestore Value format to standard JS object
export function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return val;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return val.doubleValue;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const obj = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  return null;
}

// Helper: Convert Firestore document to JS object
export function fromFirestoreDoc(doc) {
  if (!doc || !doc.fields) return null;
  const obj = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    obj[k] = fromFirestoreValue(v);
  }
  if (doc.name) {
    obj._documentPath = doc.name;
    obj._id = doc.name.split('/').pop();
  }
  return obj;
}

// Normalizer: Ensure claims, deliveries, wallets are plain objects, and bounties/shop are arrays
export function normalizeStateObjects(state) {
  if (!state || typeof state !== 'object') return state;

  // 1. Claims MUST be a plain dictionary/object
  if (Array.isArray(state.claims)) {
    const map = {};
    for (const [k, v] of Object.entries(state.claims)) {
      if (v && typeof v === 'object' && v.id) {
        map[v.id] = v;
      }
    }
    state.claims = map;
  } else if (!state.claims || typeof state.claims !== 'object') {
    state.claims = {};
  }

  // 2. Deliveries MUST be a plain dictionary/object
  if (Array.isArray(state.deliveries)) {
    const map = {};
    for (const [k, v] of Object.entries(state.deliveries)) {
      if (v && typeof v === 'object' && v.id) {
        map[v.id] = v;
      }
    }
    state.deliveries = map;
  } else if (!state.deliveries || typeof state.deliveries !== 'object') {
    state.deliveries = {};
  }

  // 3. Wallets MUST be a plain dictionary/object
  if (Array.isArray(state.wallets)) {
    const map = {};
    for (const [k, v] of Object.entries(state.wallets)) {
      if (v && typeof v === 'object' && v.discordId) {
        map[v.discordId] = v;
      }
    }
    state.wallets = map;
  } else if (!state.wallets || typeof state.wallets !== 'object') {
    state.wallets = {};
  }

  // 4. Bounties and Shop MUST be arrays
  if (!Array.isArray(state.bounties)) {
    state.bounties = state.bounties && typeof state.bounties === 'object' ? Object.values(state.bounties) : [];
  }
  if (!Array.isArray(state.shop)) {
    state.shop = state.shop && typeof state.shop === 'object' ? Object.values(state.shop) : [];
  }
  if (!Array.isArray(state.auditLog)) {
    state.auditLog = state.auditLog && typeof state.auditLog === 'object' ? Object.values(state.auditLog) : [];
  }

  return state;
}

// Helper: Convert JS object to Firestore document fields
export function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('_')) continue;
    fields[k] = toFirestoreValue(v);
  }
  return { fields };
}

// Module-scoped caches per Cloudflare Worker isolate (avoids RSA-2048 key import + signing on every request)
const importedPrivateKeyCache = new Map(); // keyId -> CryptoKey
const googleAccessTokenCache = new Map();  // clientEmail -> { token, expiresAt, fetchRef }
const inFlightTokenPromises = new Map();   // clientEmail -> Promise<string|null>
const bseStateMemoryCache = new Map();     // projectId -> { state, expiresAt, fetchRef }
const inFlightBseStateReads = new Map();   // projectId -> Promise<object>
let bseStateWriteGeneration = 0;

export function getBseStateGeneration() {
  return bseStateWriteGeneration;
}

export function resetFirestoreCaches() {
  importedPrivateKeyCache.clear();
  googleAccessTokenCache.clear();
  inFlightTokenPromises.clear();
  bseStateMemoryCache.clear();
  inFlightBseStateReads.clear();
  bseStateWriteGeneration++;
}

async function getImportedServiceAccountKey(clientEmail, privateKeyPem) {
  const cacheKey = `${clientEmail}:${privateKeyPem.length}:${privateKeyPem.slice(-32)}`;
  const cached = importedPrivateKeyCache.get(cacheKey);
  if (cached) return cached;

  const pem = privateKeyPem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binaryDer = Buffer.from(pem, 'base64');

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    binaryDer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  if (importedPrivateKeyCache.size > 8) {
    importedPrivateKeyCache.clear();
  }
  importedPrivateKeyCache.set(cacheKey, cryptoKey);
  return cryptoKey;
}

/**
 * Generate or reuse cached Google OAuth2 Access Token from Service Account JSON using Web Crypto
 */
async function getGoogleAccessToken(serviceAccountJson) {
  if (!serviceAccountJson) return null;
  const sa = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson;
  if (!sa.client_email || !sa.private_key) return null;

  const accountKey = sa.client_email;
  const currentFetch = globalThis.fetch;
  const nowMs = Date.now();
  const cached = googleAccessTokenCache.get(accountKey);
  if (cached && cached.fetchRef === currentFetch && nowMs < cached.expiresAt - 60000) {
    return cached.token;
  }

  const existingPromise = inFlightTokenPromises.get(accountKey);
  if (existingPromise) {
    return existingPromise;
  }

  const mintPromise = (async () => {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT' };
    const claim = {
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now
    };

    const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const unsignedToken = `${encode(header)}.${encode(claim)}`;
    const privateKey = await getImportedServiceAccountKey(sa.client_email, sa.private_key);

    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      privateKey,
      Buffer.from(unsignedToken)
    );

    const signedJwt = `${unsignedToken}.${Buffer.from(signature).toString('base64url')}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signedJwt
      })
    });

    if (!tokenRes.ok) {
      const err = await tokenRes.text();
      throw new Error(`Google OAuth2 Token Error: ${err}`);
    }
    const tokenData = await tokenRes.json();
    const expiresInSec = Number(tokenData.expires_in) || 3600;
    googleAccessTokenCache.set(accountKey, {
      token: tokenData.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      fetchRef: currentFetch
    });
    return tokenData.access_token;
  })();

  inFlightTokenPromises.set(accountKey, mintPromise);
  try {
    return await mintPromise;
  } finally {
    if (inFlightTokenPromises.get(accountKey) === mintPromise) {
      inFlightTokenPromises.delete(accountKey);
    }
  }
}

/**
 * BSE Firestore Client
 */
export class FirestoreClient {
  constructor(env = {}) {
    // Only the separate local demo entry point supplies this in-memory object.
    if (env?.LOCAL_DEMO?.firestore) return env.LOCAL_DEMO.firestore;
    this.env = env;
    this.projectId = env.FIRESTORE_PROJECT_ID || 'black-sands-exchange-addon';
    this.databaseId = '(default)';
    this.docPathPrefix = `projects/${this.projectId}/databases/${this.databaseId}/documents`;
    this.baseUrl = `https://firestore.googleapis.com/v1/${this.docPathPrefix}`;
  }

  sanitizeDocId(docId) {
    const clean = String(docId || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!clean) throw new Error('Firestore document ID cannot be empty');
    return clean;
  }

  async getHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (this.env.GCP_SERVICE_ACCOUNT_KEY) {
      const token = await getGoogleAccessToken(this.env.GCP_SERVICE_ACCOUNT_KEY);
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
    return headers;
  }

  /**
   * Read a single document from any collection (returns null on 404)
   */
  async getCollectionDoc(collection, docId) {
    try {
      const headers = await this.getHeaders();
      const safeCol = this.sanitizeDocId(collection);
      const safeId = this.sanitizeDocId(docId);
      const res = await fetch(`${this.baseUrl}/${safeCol}/${safeId}`, { headers });
      if (res.status === 404) return null;
      if (!res.ok) {
        const text = await res.text();
        console.warn(`Firestore getCollectionDoc warning (${safeCol}/${safeId} [${res.status}]):`, text);
        return null;
      }
      const doc = await res.json();
      return fromFirestoreDoc(doc);
    } catch (err) {
      console.error(`Failed to read ${collection}/${docId}:`, err);
      return null;
    }
  }

  /**
   * Upsert a single document in any collection
   */
  async saveCollectionDoc(collection, docId, data) {
    const headers = await this.getHeaders();
    const safeCol = this.sanitizeDocId(collection);
    const safeId = this.sanitizeDocId(docId);
    const body = toFirestoreFields(data);
    const res = await fetch(`${this.baseUrl}/${safeCol}/${safeId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Firestore write failed (${safeCol}/${safeId}) [${res.status}]: ${text}`);
    }
    return true;
  }

  /**
   * Delete a single document from any collection
   */
  async deleteCollectionDoc(collection, docId) {
    const headers = await this.getHeaders();
    const safeCol = this.sanitizeDocId(collection);
    const safeId = this.sanitizeDocId(docId);
    const res = await fetch(`${this.baseUrl}/${safeCol}/${safeId}`, {
      method: 'DELETE',
      headers
    });
    if (res.status === 404) return true;
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Firestore delete failed (${safeCol}/${safeId}) [${res.status}]: ${text}`);
    }
    return true;
  }

  /**
   * List lightweight metadata fields for documents in a collection without fetching large payload fields
   */
  async listCollectionDocsMetadata(collection, fieldPaths = [], pageSize = 50) {
    try {
      const headers = await this.getHeaders();
      const safeCol = this.sanitizeDocId(collection);
      const url = new URL(`${this.baseUrl}/${safeCol}`);
      url.searchParams.set('pageSize', String(Math.min(200, Math.max(1, Number(pageSize) || 50))));
      for (const fp of fieldPaths) {
        if (fp) url.searchParams.append('mask.fieldPaths', String(fp));
      }
      const res = await fetch(url.toString(), { headers });
      if (res.status === 404) return [];
      if (!res.ok) {
        const text = await res.text();
        console.warn(`Firestore listCollectionDocsMetadata warning (${safeCol} [${res.status}]):`, text);
        return [];
      }
      const data = await res.json();
      const docs = Array.isArray(data?.documents) ? data.documents : [];
      return docs.map(fromFirestoreDoc).filter(Boolean);
    } catch (err) {
      console.error(`Failed to list ${collection}:`, err);
      return [];
    }
  }

  /**
   * Batch read multiple documents from one collection in a single Firestore REST subrequest
   */
  async batchGetCollectionDocs(collection, docIds = []) {
    const result = {};
    const safeCol = this.sanitizeDocId(collection);
    const uniqueIds = [...new Set(docIds.map(id => this.sanitizeDocId(id)).filter(Boolean))];
    if (!uniqueIds.length) return result;

    try {
      const headers = await this.getHeaders();
      for (let i = 0; i < uniqueIds.length; i += 80) {
        const chunk = uniqueIds.slice(i, i + 80);
        const documents = chunk.map(id => `${this.docPathPrefix}/${safeCol}/${id}`);
        const res = await fetch(`${this.baseUrl}:batchGet`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ documents })
        });
        if (!res.ok) {
          const text = await res.text();
          console.warn(`Firestore batchGet warning (${safeCol} [${res.status}]):`, text);
          continue;
        }
        const rows = await res.json();
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (row?.found) {
              const parsed = fromFirestoreDoc(row.found);
              if (parsed?._id) {
                result[parsed._id] = parsed;
              }
            }
          }
        }
      }
    } catch (err) {
      console.error(`Failed batchGet on ${collection}:`, err);
    }
    return result;
  }

  /**
   * Batch upsert multiple documents in one Firestore REST :commit subrequest
   */
  async batchSaveCollectionDocs(collection, docMapOrEntries) {
    const entries = Array.isArray(docMapOrEntries)
      ? docMapOrEntries
      : Object.entries(docMapOrEntries || {});
    if (!entries.length) return true;

    const headers = await this.getHeaders();
    const safeCol = this.sanitizeDocId(collection);
    for (let i = 0; i < entries.length; i += 80) {
      const chunk = entries.slice(i, i + 80);
      const writes = chunk.map(([docId, data]) => {
        const safeId = this.sanitizeDocId(docId);
        return {
          update: {
            name: `${this.docPathPrefix}/${safeCol}/${safeId}`,
            fields: toFirestoreFields(data).fields
          }
        };
      });

      const res = await fetch(`${this.baseUrl}:commit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes })
      });
      if (!res.ok) {
        const text = await res.text();
        console.warn(`Firestore batchCommit warning (${safeCol} [${res.status}]):`, text);
      }
    }
    return true;
  }

  /**
   * Read BSE Central State with short-lived isolate caching + concurrent request coalescing.
   * Use for high-frequency read endpoints (GET /api/exchange/state, GET /api/auth/discord/me).
   */
  async getBseStateCached({ maxAgeMs = 15000, forceRefresh = false } = {}) {
    if (this.constructor !== FirestoreClient) {
      return this.getBseState();
    }
    const cacheKey = this.projectId;
    const currentFetch = globalThis.fetch;
    const now = Date.now();

    if (!forceRefresh) {
      const hit = bseStateMemoryCache.get(cacheKey);
      if (hit && hit.fetchRef === currentFetch && now < hit.expiresAt) {
        return structuredClone(hit.state);
      }
    }

    const existingRead = !forceRefresh ? inFlightBseStateReads.get(cacheKey) : null;
    if (existingRead) {
      const shared = await existingRead;
      return structuredClone(shared);
    }

    const readPromise = this._fetchLiveBseState(maxAgeMs);
    if (!forceRefresh) {
      inFlightBseStateReads.set(cacheKey, readPromise);
    }
    try {
      const fresh = await readPromise;
      return structuredClone(fresh);
    } finally {
      if (inFlightBseStateReads.get(cacheKey) === readPromise) {
        inFlightBseStateReads.delete(cacheKey);
      }
    }
  }

  async _fetchLiveBseState(cacheTtlMs = 15000) {
    const currentFetch = globalThis.fetch;
    try {
      const headers = await this.getHeaders();
      const res = await fetch(`${this.baseUrl}/exchange/bse_state`, { headers });
      if (res.status === 404) {
        const def = normalizeStateObjects(this.getDefaultBseState());
        bseStateMemoryCache.set(this.projectId, {
          state: structuredClone(def),
          expiresAt: Date.now() + cacheTtlMs,
          fetchRef: currentFetch
        });
        return def;
      }
      if (!res.ok) {
        const text = await res.text();
        console.warn(`Firestore read warning (${res.status}):`, text);
        return normalizeStateObjects(this.getDefaultBseState());
      }
      const doc = await res.json();
      const state = normalizeStateObjects(fromFirestoreDoc(doc) || this.getDefaultBseState());
      bseStateMemoryCache.set(this.projectId, {
        state: structuredClone(state),
        expiresAt: Date.now() + cacheTtlMs,
        fetchRef: currentFetch
      });
      return state;
    } catch (err) {
      console.error('Failed to get BSE state from Firestore:', err);
      return normalizeStateObjects(this.getDefaultBseState());
    }
  }

  /**
   * Get BSE Central State Document (live read for read-modify-write mutations)
   */
  async getBseState() {
    return this._fetchLiveBseState(15000);
  }

  /**
   * Save BSE Central State Document and immediately refresh/invalidate read caches
   */
  async saveBseState(state) {
    try {
      normalizeStateObjects(state);
      const headers = await this.getHeaders();
      const body = toFirestoreFields(state);
      const res = await fetch(`${this.baseUrl}/exchange/bse_state`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Firestore write failed [${res.status}]: ${text}`);
      }

      bseStateWriteGeneration++;
      bseStateMemoryCache.set(this.projectId, {
        state: structuredClone(state),
        expiresAt: Date.now() + 15000,
        fetchRef: globalThis.fetch
      });
      try {
        if (typeof caches !== 'undefined' && caches?.default) {
          await caches.default.delete(new Request(`https://bse-state-http-cache.internal/${this.projectId}`));
        }
      } catch {
        // Non-fatal in non-CF environments
      }
      return true;
    } catch (err) {
      console.error('Failed to save BSE state to Firestore:', err);
      throw err;
    }
  }

  /**
   * Append an entry to the immutable audit log
   */
  async logAuditEvent(event) {
    try {
      const headers = await this.getHeaders();
      const entry = {
        ...event,
        timestamp: event.timestamp || new Date().toISOString()
      };
      const res = await fetch(`${this.baseUrl}/exchange_audit_log`, {
        method: 'POST',
        headers,
        body: JSON.stringify(toFirestoreFields(entry))
      });
      return res.ok;
    } catch (err) {
      console.error('Failed to log audit event:', err);
      return false;
    }
  }

  /**
   * Default initial BSE State for Season 1
   */
  getDefaultBseState() {
    return {
      season: 1,
      seasonTitle: 'Season 1: Dust & Glory',
      updatedAt: new Date().toISOString(),
      branding: {
        guildName: 'Black Sands Exchange',
        tagline: 'Guild Economy & Bounty Hub',
        logoUrl: 'assets/favicon.svg',
        currencyName: 'Bones',
        currencySymbol: '🦴',
        currencyIcon: '🪙',
        bannerBgStyle: 'desert',
        customBgUrl: '',
        announcement: {
          enabled: true,
          text: 'Welcome to Season 1! Complete guild bounties or attend raids to earn Bones.',
          type: 'gold'
        }
      },
      siteModules: {
        leaderboard: { enabled: true, title: 'Ledger', order: 1 },
        bounties: { enabled: true, title: 'Bounty Board', order: 2 },
        shop: { enabled: false, title: 'Exchange Shop', order: 3 },
        faq: {
          enabled: true,
          title: 'How to Spend',
          order: 4,
          items: []
        }
      },
      theme: {
        activePreset: 'desert-gold',
        primaryColor: '#d4af37',
        accentColor: '#e5a93b',
        bgColor: '#0e0d0b',
        cardBgColor: '#1c1915',
        textColor: '#f0e6d2'
      },
      ranks: [
        { tier: 0, title: 'Initiate', costBones: 0, icon: '🪙', roleId: '' },
        { tier: 1, title: 'Dune Scavenger', costBones: 25, icon: '🏜️', roleId: '' },
        { tier: 2, title: 'Wasteland Raider', costBones: 75, icon: '⚔️', roleId: '' },
        { tier: 3, title: 'Shadow Broker', costBones: 150, icon: '💎', roleId: '' },
        { tier: 4, title: 'Exalted Broker', costBones: 300, icon: '👑', roleId: '' }
      ],
      wallets: {},
      bounties: [
        {
          id: 'bounty_raid_full_clear',
          title: 'Heroic Raid Clean Sweep',
          description: 'Participate in a full guild clear of current heroic raid content without missing a boss.',
          rewardBones: 50,
          category: 'Raid',
          status: 'active',
          createdAt: new Date().toISOString()
        },
        {
          id: 'bounty_mythic_plus_10',
          title: 'Wasteland Keymaster (+10 In-Time)',
          description: 'Complete a Mythic +10 or higher dungeon within timer alongside at least 3 guild members.',
          rewardBones: 25,
          category: 'Dungeon',
          status: 'active',
          createdAt: new Date().toISOString()
        },
        {
          id: 'bounty_guild_supplies',
          title: 'Cartel Provisioning',
          description: 'Deposit 200x Tier 3 Herbs or 50x Feast Cauldrons into the Guild Bank Vault.',
          rewardBones: 20,
          category: 'Economy',
          status: 'active',
          createdAt: new Date().toISOString()
        },
        {
          id: 'bounty_guild_tithing',
          title: 'Guild Tithing',
          description: 'Donate Gold directly to the Guild Bank Vault to support consumables, repairs, and guild operations. Claim Bones based on the current guild exchange rate.',
          rewardBones: 1,
          bountyType: 'tithing',
          category: 'Economy',
          status: 'active',
          createdAt: new Date().toISOString()
        }
      ],
      shop: [
        {
          id: 'shop_flask_pack',
          title: 'Raid Consumables Crate',
          description: 'A bundle of 20x Combat Flasks and 40x Combat Potions supplied directly from the Cartel Vault.',
          costBones: 15,
          category: 'Consumables',
          stock: 50,
          unlimitedStock: false,
          maxPerMemberPerWeek: 2,
          enabled: true,
          fulfillmentNotes: 'Officer mails items directly to the member in-game.'
        },
        {
          id: 'shop_weapon_enchant',
          title: 'Free Weapon Enchant Token',
          description: 'Redeem for any maximum rank weapon enchantment provided and crafted by the guild.',
          costBones: 30,
          category: 'Enhancements',
          stock: 25,
          unlimitedStock: false,
          maxPerMemberPerWeek: 1,
          enabled: true,
          fulfillmentNotes: 'Officer contacts player to craft on trade or send via Work Order.'
        },
        {
          id: 'shop_custom_discord_color',
          title: 'Custom Discord Nickname Color / Role',
          description: 'Receive a personalized cosmetic color role of your choice in the Black Sands Discord server.',
          costBones: 60,
          category: 'Discord Perks',
          stock: 999,
          unlimitedStock: true,
          enabled: true,
          fulfillmentNotes: 'Officer assigns custom HEX color role in Discord.'
        },
        {
          id: 'shop_priority_loot_token',
          title: 'Priority Bench / Loot Token',
          description: 'Gain priority roster inclusion for farm bosses or primary claim on one non-tier offspec drop.',
          costBones: 100,
          category: 'Guild Perks',
          stock: 5,
          unlimitedStock: false,
          maxPerMemberPerWeek: 1,
          enabled: true,
          fulfillmentNotes: 'Redeem during raid sign-ups or loot council distribution.'
        }
      ],
      claims: {},
      deliveries: {},
      config: {
        standingsMessageId: '',
        bountiesMessageId: '',
        shopMessageId: '',
        tithing: {
          goldAmount: 1,
          bonesAmount: 1
        },
        armory: {
          enabled: true,
          region: 'us',
          edition: 'forever',
          guildSlug: 'black-sands',
          guildRulesetId: 1,
          autoSyncGuildRoster: true,
          staticNamespaceCache: 'static-1.60.1_70399-forever-us'
        }
      }
    };
  }
}
