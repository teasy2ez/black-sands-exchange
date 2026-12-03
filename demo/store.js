import { FirestoreClient, normalizeStateObjects } from '../src/firestore.js';

export const OFFICER_ID = 'demo-officer';
export const MEMBER_ID = 'demo-member';

export function createDemoState() {
  const state = new FirestoreClient({}).getDefaultBseState();
  const now = new Date().toISOString();
  state.seasonTitle = 'Local Demo: Dust & Glory';
  state.branding.announcement.text = 'Demo guild: complete bounties and try the officer tools. All changes stay on this computer.';
  state.config.armory.enabled = false;
  state.config.armory.autoSyncGuildRoster = false;
  state.wallets = Object.fromEntries([
    [OFFICER_ID, 'Sandwarden', 150, 275, 'Warrior'],
    [MEMBER_ID, 'Dunewalker', 65, 120, 'Mage'],
    ['demo-healer', 'Sunmender', 90, 210, 'Priest'],
    ['demo-crafter', 'Emberforge', 35, 85, 'Paladin']
  ].map(([id, name, spendableBones, boneScore, className]) => [id, {
    discordId: id, username: name.toLowerCase(), serverNickname: name,
    globalName: name, spendableBones, boneScore, rankTier: 1,
    primaryCharacter: name, characters: [{ name, className, level: 60, role: className === 'Priest' ? 'Healer' : 'DPS' }],
    bountiesCompleted: 3, postedBountiesCompleted: 0, createdAt: now
  }]));
  state.claims = {
    demo_claim: {
      id: 'demo_claim', bountyId: 'bounty_guild_supplies',
      bountyTitle: 'Cartel Provisioning', discordId: MEMBER_ID,
      discordUsername: 'dunewalker', serverNickname: 'Dunewalker',
      rewardBones: 20, status: 'pending', notes: 'Sample claim: herbs deposited in the guild bank.',
      proofUrl: '', createdAt: now, submittedAt: now
    }
  };
  state.auditLog = [];
  return normalizeStateObjects(state);
}

// Implements the same document interface as Firestore, using Wrangler's local KV.
export class DemoStore extends FirestoreClient {
  constructor(kv) { super({}); this.kv = kv; }
  key(collection, id) { return `${this.sanitizeDocId(collection)}/${this.sanitizeDocId(id)}`; }
  async getCollectionDoc(collection, id) { return this.kv.get(this.key(collection, id), 'json'); }
  async saveCollectionDoc(collection, id, data) {
    await this.kv.put(this.key(collection, id), JSON.stringify(data));
    return true;
  }
  async deleteCollectionDoc(collection, id) { await this.kv.delete(this.key(collection, id)); return true; }
  async listCollectionDocsMetadata(collection, fields = [], pageSize = 50) {
    const prefix = `${this.sanitizeDocId(collection)}/`;
    const { keys } = await this.kv.list({ prefix, limit: Math.min(1000, pageSize) });
    return Promise.all(keys.map(async ({ name }) => {
      const doc = await this.kv.get(name, 'json');
      const value = fields.length ? Object.fromEntries(fields.map(field => [field, doc[field]])) : doc;
      return { ...value, _id: name.slice(prefix.length) };
    }));
  }
  async batchGetCollectionDocs(collection, ids = []) {
    const entries = await Promise.all(ids.map(async id => [id, await this.getCollectionDoc(collection, id)]));
    return Object.fromEntries(entries.filter(([, value]) => value));
  }
  async batchSaveCollectionDocs(collection, docs) {
    for (const [id, data] of Array.isArray(docs) ? docs : Object.entries(docs || {})) {
      await this.saveCollectionDoc(collection, id, data);
    }
    return true;
  }
  async getBseState() {
    const saved = await this.getCollectionDoc('exchange', 'bse_state');
    if (saved) return normalizeStateObjects(saved);
    const seed = createDemoState();
    await this.saveBseState(seed);
    return seed;
  }
  async saveBseState(state) { return this.saveCollectionDoc('exchange', 'bse_state', normalizeStateObjects(state)); }
  async logAuditEvent(event) {
    return this.saveCollectionDoc('exchange_audit_log', crypto.randomUUID(), {
      ...event, timestamp: event.timestamp || new Date().toISOString()
    });
  }
}
