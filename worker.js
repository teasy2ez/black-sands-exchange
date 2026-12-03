import {
  verifyDiscordSignature,
  InteractionType,
  InteractionResponseType,
  getGuildMember,
  searchGuildMembers,
  sendChannelMessage,
  editChannelMessage,
  addGuildMemberRole,
  removeGuildMemberRole,
  buildLeaderboardEmbed,
  buildBountiesEmbed,
  buildShopEmbed,
  buildBountyClaimReviewMessage,
  buildShopDeliveryReviewMessage,
  Colors,
  recordTransaction,
  pushStandingsToDiscord,
  recordAuditLogAndSync,
  getGuildChannels,
  createDiscordScheduledEvent,
  updateDiscordScheduledEvent,
  deleteDiscordScheduledEvent,
  sendAnnouncementMessage,
  syncLeaderboardEmbed,
  syncBountiesEmbed,
  syncShopEmbed,
  getChannelRouting
} from './src/discord.js';
import { FirestoreClient, getBseStateGeneration } from './src/firestore.js';
import { handleApplicationCommand, resolveRank } from './src/commands.js';
import { handleMessageComponent } from './src/components.js';
import { WEEK_DAYS, getWeeklyCapConfig, applyWeeklyBoneAward } from './src/weeklyCap.js';
import { compactWalletSnapshot, compactBountySnapshot, revertAuditEntry } from './src/auditUndo.js';
import {
  getTithingConfig,
  calculateTithingBones,
  getMinimumGoldForOneBone,
  formatTithingNumber,
  formatTithingRate,
  deriveTithingPairFromConstant
} from './src/tithing.js';
import {
  DEFAULT_ARMORY_CONFIG,
  resolveArmoryConfig,
  isBlizzardConfigured,
  buildCharacterSlug,
  parseCharacterIdentity,
  normalizeGuildSlug,
  applyCharacterSummaryToWallets,
  mergeCharacterIntoCraftingState,
  pruneMissingCraftersFromCraftingState,
  hasFreshCrafterInStateIndex,
  getCachedCharacterArmorySnapshot,
  getCharacterArmory,
  getOrSyncGuildRoster,
  autoMatchGuildRosterToWallets,
  getGuildCraftingDirectory,
  getItemDetail,
  searchAndHydrateDatabaseItems,
  fetchForeverRulesets,
  runScheduledArmoryTick
} from './src/armory.js';
import {
  calculateBountyCreationCost,
  resolveContractPayoutDefaults,
  getBountyEscrowBones
} from './src/bountyCost.js';
import {
  buildBackupEnvelope,
  createCloudBackup,
  listCloudBackups,
  getCloudBackupEnvelope,
  deleteCloudBackup,
  runScheduledDailyBackup,
  restoreBseStateFromBackup
} from './src/backups.js';

const STATE_HTTP_CACHE_TTL_MS = 12 * 1000;
const serializedStateHttpCache = new Map(); // cacheKey -> { json, version, etag, expiresAt, generation, fetchRef }
const hmacSessionKeyCache = new Map();      // secret -> CryptoKey

function computeFastHash32(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Cloudflare Worker Export
 */
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const firestore = new FirestoreClient(env);

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return handleCors();
    }

    // 1. Discord Interactions Endpoint
    if (url.pathname === '/api/discord/interactions' && request.method === 'POST') {
      return handleDiscordInteractions(request, env, firestore);
    }

    // 2. Discord OAuth 2.0 Auth Flow
    if (url.pathname === '/api/auth/discord' && request.method === 'GET') {
      return handleDiscordAuthRedirect(url, env);
    }
    if (url.pathname === '/api/auth/discord/callback' && request.method === 'GET') {
      return handleDiscordAuthCallback(url, env, firestore);
    }
    if (url.pathname === '/api/auth/discord/me' && request.method === 'GET') {
      return handleDiscordAuthMe(request, env, firestore);
    }
    if (url.pathname === '/api/auth/logout') {
      return handleLogout();
    }

    // 3. Central Web Portal API
    if (url.pathname.startsWith('/api/exchange/')) {
      return handleExchangeApi(url, request, env, firestore, ctx);
    }

    if (url.pathname === '/api/discord/sync-standings' && request.method === 'POST') {
      return handleSyncStandingsApi(request, env, firestore);
    }

    // 4. Static Assets fallback (Serves web/ folder)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Black Sands Exchange API Running', { status: 200 });
  },

  async scheduled(event, env, ctx) {
    const firestore = new FirestoreClient(env);
    const runCronPipeline = async () => {
      const state = await firestore.getBseState();

      try {
        await runScheduledDailyBackup(firestore, { state });
      } catch (err) {
        console.error('Scheduled daily backup check failed:', err);
      }

      try {
        await syncDiscordRoster(env, firestore, { manual: false, state });
      } catch (err) {
        console.error('Scheduled Discord roster sync failed:', err);
      }

      try {
        await runScheduledArmoryTick(env, firestore, { state });
      } catch (err) {
        console.error('Scheduled Armory sync tick failed:', err);
      }
    };

    if (ctx?.waitUntil) {
      ctx.waitUntil(runCronPipeline());
    } else {
      await runCronPipeline();
    }
  }
};

/**
 * Handle Discord HTTP Interactions
 */
async function handleDiscordInteractions(request, env, firestore) {
  const signature = request.headers.get('x-signature-ed25519');
  const timestamp = request.headers.get('x-signature-timestamp');
  const rawBody = await request.text();

  // Signature verification
  const isValid = verifyDiscordSignature(rawBody, signature, timestamp, env.DISCORD_PUBLIC_KEY);
  if (!isValid) {
    return new Response('Invalid request signature', { status: 401 });
  }

  const interaction = JSON.parse(rawBody);

  // Interaction type 1: PING
  if (interaction.type === InteractionType.PING) {
    return jsonResponse({ type: InteractionResponseType.PONG });
  }

  // Interaction type 2: Slash Commands
  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    const result = await handleApplicationCommand(interaction, env, firestore);
    return jsonResponse(result);
  }

  // Interaction type 3: Message Components (Buttons)
  if (interaction.type === InteractionType.MESSAGE_COMPONENT) {
    const result = await handleMessageComponent(interaction, env, firestore);
    return jsonResponse(result);
  }

  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content: 'Unsupported interaction type', flags: 64 }
  });
}

/**
 * Discord OAuth Redirect
 */
function handleDiscordAuthRedirect(url, env) {
  const clientId = env.DISCORD_CLIENT_ID || '1568455199113084950';
  const redirectUri = `${url.origin}/api/auth/discord/callback`;
  const scopes = encodeURIComponent('identify guilds guilds.members.read');
  const authUrl = `https://discord.com/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scopes}`;
  return Response.redirect(authUrl, 302);
}

/**
 * Discord OAuth Callback
 */
async function handleDiscordAuthCallback(url, env, firestore) {
  const code = url.searchParams.get('code');
  if (!code) {
    return new Response('Missing authorization code', { status: 400 });
  }

  const redirectUri = `${url.origin}/api/auth/discord/callback`;

  // Exchange code for access token
  const tokenRes = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID || '1568455199113084950',
      client_secret: env.DISCORD_CLIENT_SECRET || '',
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri
    })
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    return new Response(`OAuth token exchange failed: ${err}`, { status: 400 });
  }

  const tokenData = await tokenRes.json();
  const accessToken = tokenData.access_token;

  // Fetch user profile from Discord
  const userRes = await fetch('https://discord.com/api/v10/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!userRes.ok) {
    return new Response('Failed to fetch Discord user profile', { status: 400 });
  }
  const user = await userRes.json();

  // Fetch guild member profile if GUILD_ID is configured
  let isOfficer = false;
  let serverNickname = user.global_name || user.username;
  if (env.DISCORD_GUILD_ID && env.DISCORD_BOT_TOKEN) {
    const member = await getGuildMember(env.DISCORD_GUILD_ID, user.id, env.DISCORD_BOT_TOKEN);
    if (member) {
      if (member.nick) serverNickname = member.nick;
      const permissions = BigInt(member.permissions || '0');
      const ADMINISTRATOR = 0x8n;
      const MANAGE_GUILD = 0x20n;
      const MANAGE_ROLES = 0x10000000n;
      const BAN_MEMBERS = 0x4n;
      if (
        (permissions & ADMINISTRATOR) === ADMINISTRATOR ||
        (permissions & MANAGE_GUILD) === MANAGE_GUILD ||
        (permissions & MANAGE_ROLES) === MANAGE_ROLES ||
        (permissions & BAN_MEMBERS) === BAN_MEMBERS
      ) {
        isOfficer = true;
      }
      if (env.DISCORD_OFFICER_ROLE_ID && member.roles?.includes(env.DISCORD_OFFICER_ROLE_ID)) {
        isOfficer = true;
      }
    }
  }

  // Create session payload
  const sessionUser = {
    id: user.id,
    username: user.username,
    globalName: user.global_name,
    serverNickname,
    avatar: user.avatar,
    isOfficer,
    issuedAt: Date.now()
  };

  const sessionToken = await signSessionToken(sessionUser, env.SESSION_SECRET || 'bse_secret_key');

  // Update or initialize wallet record in Firestore
  const state = await firestore.getBseState();
  state.wallets = state.wallets || {};
  if (!state.wallets[user.id]) {
    state.wallets[user.id] = {
      discordId: user.id,
      username: user.username,
      globalName: user.global_name,
      serverNickname,
      avatarHash: user.avatar,
      spendableBones: 0,
      boneScore: 0,
      createdAt: new Date().toISOString()
    };
  } else {
    // Keep username and nickname cached
    state.wallets[user.id].username = user.username;
    state.wallets[user.id].globalName = user.global_name;
    state.wallets[user.id].serverNickname = serverNickname;
    state.wallets[user.id].avatarHash = user.avatar;
  }
  await firestore.saveBseState(state);

  // Set secure cookie and redirect to portal root
  const headers = new Headers();
  headers.append('Location', `${url.origin}/`);
  headers.append('Set-Cookie', `bse_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);

  return new Response(null, { status: 302, headers });
}

/**
 * Return current logged-in user info
 */
async function handleDiscordAuthMe(request, env, firestore) {
  const session = await getSessionFromRequest(request, env);
  if (!session) {
    return jsonResponse({ authenticated: false });
  }

  const state = await firestore.getBseStateCached();
  const wallet = state.wallets?.[session.id] || {
    discordId: session.id,
    spendableBones: 0,
    boneScore: 0,
    bountiesCompleted: 0,
    postedBountiesCompleted: 0,
    rankTier: 0,
    primaryCharacter: null,
    characters: []
  };

  const rank = resolveRank(wallet.boneScore, state.ranks, wallet.rankTier);

  return jsonResponse({
    authenticated: true,
    user: {
      ...session,
      spendableBones: wallet.spendableBones || 0,
      boneScore: wallet.boneScore || 0,
      bountiesCompleted: wallet.bountiesCompleted || 0,
      postedBountiesCompleted: wallet.postedBountiesCompleted || 0,
      rankTier: wallet.rankTier || 0,
      primaryCharacter: wallet.primaryCharacter || null,
      characters: wallet.characters || [],
      guildNote: wallet.guildNote || '',
      preferences: wallet.preferences || {
        theme: 'default',
        density: 'expanded',
        defaultCharacter: null,
        notifyToasts: true
      },
      rank
    }
  });
}

/**
 * Logout
 */
function handleLogout() {
  const headers = new Headers();
  headers.append('Set-Cookie', 'bse_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  return jsonResponse({ success: true }, 200, headers);
}

function buildStateHttpHeaders(etag, version, status = 200) {
  const headers = new Headers();
  if (status !== 304) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Cache-Control', 'no-cache');
  headers.set('ETag', etag);
  headers.set('X-BSE-Version', version);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
  headers.set('Access-Control-Expose-Headers', 'ETag, X-BSE-Version');
  return headers;
}

/**
 * Handle Central BSE Web API Calls
 */
async function handleExchangeApi(url, request, env, firestore, ctx) {
  const path = url.pathname.replace('/api/exchange/', '');

  // GET State (with isolate + Edge pre-serialized caching and 304 Not Modified fast-path)
  if (path === 'state' && request.method === 'GET') {
    const isLocalDemo = Boolean(env?.LOCAL_DEMO);
    const forceFresh = url.searchParams.get('fresh') === '1' || url.searchParams.get('fresh') === 'true';
    const bypassHttpCache = forceFresh || isLocalDemo;
    const sinceParam = (url.searchParams.get('since') || '').trim();
    const rawIfNoneMatch = (request.headers.get('If-None-Match') || '').trim();
    const cleanIfNoneMatch = rawIfNoneMatch.replace(/^W\//, '').replace(/^"|"$/g, '').trim();

    const blizzardConfigured = isBlizzardConfigured(env);
    const cacheKey = `${firestore.projectId}:${blizzardConfigured ? '1' : '0'}`;
    const currentFetch = globalThis.fetch;
    const currentGen = getBseStateGeneration();
    const now = Date.now();

    let entry = !bypassHttpCache ? serializedStateHttpCache.get(cacheKey) : null;
    const isMemoryHitValid = Boolean(
      entry &&
      entry.fetchRef === currentFetch &&
      entry.generation === currentGen &&
      now < entry.expiresAt
    );

    if (!isMemoryHitValid) {
      entry = null;
      const edgeReq = new Request(`https://bse-state-http-cache.internal/${firestore.projectId}`);
      if (!bypassHttpCache && typeof caches !== 'undefined' && caches?.default) {
        try {
          const edgeHit = await caches.default.match(edgeReq);
          if (edgeHit) {
            const cachedVersion = edgeHit.headers.get('X-BSE-Version') || '';
            const cachedJson = await edgeHit.text();
            if (cachedJson && cachedVersion) {
              entry = {
                json: cachedJson,
                version: cachedVersion,
                etag: `"${cachedVersion}"`,
                expiresAt: now + 5000,
                generation: currentGen,
                fetchRef: currentFetch
              };
              serializedStateHttpCache.set(cacheKey, entry);
            }
          }
        } catch {
          // Ignore Edge Cache errors in non-CF environments
        }
      }

      if (!entry) {
        const state = await firestore.getBseStateCached({
          maxAgeMs: STATE_HTTP_CACHE_TTL_MS,
          forceRefresh: forceFresh
        });

        // One-time initialization for Guild Tithing config & default Guild Tithing bounty
        if (!state.config?.tithing) {
          state.config = state.config || {};
          state.config.tithing = { goldAmount: 1, bonesAmount: 1 };
          state.bounties = state.bounties || [];
          const existingTithing = state.bounties.find(b => b.bountyType === 'tithing')
            || state.bounties.find(b => b.id === 'bounty_guild_tithing' || String(b.title || '').trim().toLowerCase() === 'guild tithing');
          if (existingTithing) {
            existingTithing.bountyType = 'tithing';
          } else {
            state.bounties.push({
              id: 'bounty_guild_tithing',
              title: 'Guild Tithing',
              description: 'Donate Gold directly to the Guild Bank Vault to support consumables, repairs, and guild operations. Claim Bones based on the current guild exchange rate.',
              rewardBones: 1,
              bountyType: 'tithing',
              category: 'Economy',
              status: 'active',
              createdAt: new Date().toISOString()
            });
          }
          state.updatedAt = new Date().toISOString();
          await firestore.saveBseState(state);
          if (ctx && env.DISCORD_BOT_TOKEN) {
            ctx.waitUntil(
              syncBountiesEmbed(env, firestore, state).catch(err => {
                console.error('Failed initial tithing bounties embed sync:', err);
              })
            );
          }
        }

        const armoryConfig = resolveArmoryConfig(state);
        const payload = {
          ...state,
          config: {
            ...(state.config || {}),
            armory: armoryConfig
          },
          armoryStatus: {
            configured: blizzardConfigured
          }
        };

        const json = JSON.stringify(payload);
        const version = `${state.updatedAt || '0'}-${computeFastHash32(json)}`;
        const etag = `"${version}"`;

        entry = {
          json,
          version,
          etag,
          expiresAt: Date.now() + STATE_HTTP_CACHE_TTL_MS,
          generation: getBseStateGeneration(),
          fetchRef: currentFetch
        };

        if (!isLocalDemo) {
          serializedStateHttpCache.set(cacheKey, entry);
          if (typeof caches !== 'undefined' && caches?.default) {
            try {
              const edgeRes = new Response(json, {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': `public, max-age=${Math.floor(STATE_HTTP_CACHE_TTL_MS / 1000)}`,
                  'X-BSE-Version': version
                }
              });
              await caches.default.put(edgeReq, edgeRes);
            } catch {
              // Non-fatal
            }
          }
        }
      }
    }

    if (
      !forceFresh &&
      ((sinceParam && sinceParam === entry.version) ||
       (cleanIfNoneMatch && cleanIfNoneMatch === entry.version))
    ) {
      return new Response(null, {
        status: 304,
        headers: buildStateHttpHeaders(entry.etag, entry.version, 304)
      });
    }

    return new Response(entry.json, {
      status: 200,
      headers: buildStateHttpHeaders(entry.etag, entry.version, 200)
    });
  }

  // GET Member Autocomplete Search
  if (path === 'members/search' && request.method === 'GET') {
    const query = url.searchParams.get('q') || '';
    if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) {
      const state = await firestore.getBseStateCached();
      const results = Object.values(state.wallets || {})
        .filter(w => (w.username || '').toLowerCase().includes(query.toLowerCase()) ||
                     (w.serverNickname || '').toLowerCase().includes(query.toLowerCase()) ||
                     (w.primaryCharacter || '').toLowerCase().includes(query.toLowerCase()))
        .slice(0, 10);
      return jsonResponse(results);
    }
    const members = await searchGuildMembers(env.DISCORD_GUILD_ID, query, 10, env.DISCORD_BOT_TOKEN);
    const mapped = (members || []).map(m => ({
      discordId: m.user?.id,
      username: m.user?.username,
      serverNickname: m.nick || m.user?.global_name || m.user?.username,
      avatar: m.user?.avatar
    }));
    return jsonResponse(mapped);
  }

  // Parse JSON body for mutations (allow empty body for parameterless POSTs)
  let body = {};
  if (request.method === 'POST') {
    const rawBody = await request.text();
    if (rawBody && rawBody.trim().length > 0) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
    }
  }

  const session = await getSessionFromRequest(request, env);
  const isAuthorizedOfficer = Boolean(session && session.isOfficer);

  // POST Manage Character Name(s), Classic Classes, Professions, & Public Guild Note
  if (path === 'characters' && request.method === 'POST') {
    if (!session) {
      return jsonResponse({ error: 'Unauthorized: Discord login required' }, 401);
    }
    const { characters, primaryCharacter, guildNote } = body;
    if (!Array.isArray(characters)) {
      return jsonResponse({ error: 'characters must be an array' }, 400);
    }

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[session.id] || {
      discordId: session.id,
      username: session.username,
      globalName: session.globalName || session.username,
      serverNickname: session.serverNickname || session.globalName || session.username,
      avatarHash: session.avatar || null,
      spendableBones: 0,
      boneScore: 0
    };

    const existingBySlug = new Map();
    for (const prev of wallet.characters || []) {
      const pSlug = prev.slug || buildCharacterSlug(prev.name, prev.surname || '');
      if (pSlug) existingBySlug.set(pSlug, prev);
    }

    wallet.characters = characters.map(c => {
      const rawName = String(c.name || '').trim();
      const rawSurname = String(c.surname || '').trim();
      const parsed = parseCharacterIdentity(c.slug || rawName, rawSurname);
      const cleanName = rawName ? (rawName.includes('-') && !rawSurname ? parsed.name : rawName) : parsed.name;
      const cleanSurname = rawSurname || (rawName.includes('-') ? parsed.surname : '');
      const slug = buildCharacterSlug(cleanName, cleanSurname);
      const prev = slug ? existingBySlug.get(slug) : null;

      const entry = {
        name: cleanName,
        surname: cleanSurname,
        slug,
        class: String(c.class || prev?.class || 'Warrior').trim(),
        role: String(c.role || prev?.role || 'DPS').trim(),
        professions: String(c.professions !== undefined ? c.professions : (prev?.professions || '')).trim(),
        isPrimary: Boolean(c.isPrimary)
      };

      const ruleset = c.ruleset || prev?.ruleset || '';
      const race = c.race || prev?.race || '';
      const level = Number(c.level || prev?.level || 0);
      const avgItemLevel = Number(c.avgItemLevel || prev?.avgItemLevel || 0);
      const guildName = c.guildName || prev?.guildName || '';
      const avatarThumbUrl = c.avatarThumbUrl || prev?.avatarThumbUrl || '';
      const lastArmorySyncAt = c.lastArmorySyncAt || prev?.lastArmorySyncAt || '';

      if (ruleset) entry.ruleset = String(ruleset).trim();
      if (race) entry.race = String(race).trim();
      if (level > 0) entry.level = level;
      if (avgItemLevel > 0) entry.avgItemLevel = avgItemLevel;
      if (guildName) entry.guildName = String(guildName).trim();
      if (avatarThumbUrl) entry.avatarThumbUrl = String(avatarThumbUrl).trim();
      if (c.armoryVerified || prev?.armoryVerified) entry.armoryVerified = true;
      if (lastArmorySyncAt) entry.lastArmorySyncAt = String(lastArmorySyncAt);

      return entry;
    }).filter(c => c.name.length > 0);

    // Save expanded public guild note if provided
    if (typeof guildNote === 'string') {
      wallet.guildNote = guildNote.trim();
    }

    // Determine primary character
    const primaryObj = wallet.characters.find(c => c.isPrimary);
    wallet.primaryCharacter = primaryCharacter || (primaryObj ? primaryObj.name : (wallet.characters[0]?.name || null));
    wallet.updatedAt = new Date().toISOString();
    state.wallets[session.id] = wallet;

    // Keep compact crafting index clean & immediately index any just-verified cached snapshots or missing headshots
    pruneMissingCraftersFromCraftingState(state);
    const pendingBackfillSlugs = [];
    for (const ch of wallet.characters) {
      if (!ch.slug) continue;
      const needsHeadshot = !ch.avatarThumbUrl;
      if (!needsHeadshot && hasFreshCrafterInStateIndex(state, ch.slug)) continue;
      const cachedSnap = await getCachedCharacterArmorySnapshot(ch.slug, { firestore }).catch(() => null);
      if (cachedSnap?.found) {
        applyCharacterSummaryToWallets(state, cachedSnap);
        mergeCharacterIntoCraftingState(state, cachedSnap);
      } else if (ch.armoryVerified || ch.surname) {
        pendingBackfillSlugs.push(ch.slug);
      }
    }

    await firestore.saveBseState(state);

    if (pendingBackfillSlugs.length > 0 && ctx?.waitUntil && isBlizzardConfigured(env)) {
      ctx.waitUntil(
        (async () => {
          const freshState = await firestore.getBseState().catch(() => state);
          for (const slug of pendingBackfillSlugs.slice(0, 2)) {
            await getCharacterArmory({ slug, forceRefresh: false, env, firestore, state: freshState }).catch(() => {});
          }
        })()
      );
    }

    return jsonResponse({
      success: true,
      characters: wallet.characters,
      primaryCharacter: wallet.primaryCharacter,
      guildNote: wallet.guildNote || ''
    });
  }

  // POST Member Personal Preferences
  if (path === 'settings/member' && request.method === 'POST') {
    if (!session) {
      return jsonResponse({ error: 'Unauthorized: Discord login required' }, 401);
    }
    const { preferences } = body;
    if (!preferences || typeof preferences !== 'object') {
      return jsonResponse({ error: 'Invalid preferences object' }, 400);
    }

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[session.id] || {
      discordId: session.id,
      username: session.username,
      serverNickname: session.serverNickname,
      spendableBones: 0,
      boneScore: 0
    };

    wallet.preferences = {
      theme: String(preferences.theme || 'default'),
      density: String(preferences.density || 'expanded'),
      defaultCharacter: preferences.defaultCharacter ? String(preferences.defaultCharacter) : null,
      notifyToasts: preferences.notifyToasts !== false
    };
    wallet.updatedAt = new Date().toISOString();
    state.wallets[session.id] = wallet;

    await firestore.saveBseState(state);
    return jsonResponse({ success: true, preferences: wallet.preferences });
  }

  // POST Member Prestige Rank Promotion (Purchased strictly with spendable bones)
  if (path === 'promote' && request.method === 'POST') {
    if (!session) {
      return jsonResponse({ error: 'Unauthorized: Discord login required' }, 401);
    }
    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[session.id] || {
      discordId: session.id,
      username: session.username,
      serverNickname: session.serverNickname,
      spendableBones: 0,
      boneScore: 0,
      rankTier: 0
    };

    const currentTier = wallet.rankTier || 0;
    const prevRankTitle = wallet.rankTitle || null;
    const sortedRanks = [...(state.ranks || [])].sort((a, b) => (a.tier || 0) - (b.tier || 0));
    const nextRank = sortedRanks.find(r => r.tier === currentTier + 1);

    if (!nextRank) {
      return jsonResponse({ error: 'Max prestige rank already achieved!' }, 400);
    }

    if ((wallet.spendableBones || 0) < nextRank.costBones) {
      return jsonResponse({ error: `Insufficient spendable Bones. Need ${nextRank.costBones} Bones, but you have ${wallet.spendableBones || 0}.` }, 400);
    }

    wallet.spendableBones -= nextRank.costBones;
    wallet.rankTier = nextRank.tier;
    wallet.rankTitle = nextRank.title;
    wallet.updatedAt = new Date().toISOString();
    state.wallets[session.id] = wallet;

    // Grant Discord Role if configured
    if (nextRank.roleId && env.DISCORD_GUILD_ID && env.DISCORD_BOT_TOKEN) {
      try {
        await addGuildMemberRole(env.DISCORD_GUILD_ID, session.id, nextRank.roleId, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.error('Failed to grant promotion role in Discord:', err);
      }
    }

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'PRESTIGE_PROMOTION',
      officerId: null,
      officerName: 'System',
      targetId: session.id,
      targetName: wallet.serverNickname || session.username,
      amount: -nextRank.costBones,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: `Purchased Prestige Promotion to ${nextRank.title} (Tier ${nextRank.tier}) for ${nextRank.costBones} Bones`,
      undoMeta: {
        kind: 'prestige_promotion',
        targetId: session.id,
        refundBones: nextRank.costBones,
        prevRankTier: currentTier,
        prevRankTitle,
        newRankTier: nextRank.tier,
        grantedRoleId: nextRank.roleId || null
      }
    });

    return jsonResponse({
      success: true,
      rank: nextRank,
      remainingBones: wallet.spendableBones,
      rankTier: wallet.rankTier
    });
  }

  // POST Member Request to Post a Bounty (Rank-Scaled Fee Held in Escrow until approved or refunded)
  if (path === 'bounty/request' && request.method === 'POST') {
    if (!session) {
      return jsonResponse({ error: 'Unauthorized: Discord login required' }, 401);
    }
    const { title, contractType, description, category } = body;

    if (!title || title.trim().length === 0) {
      return jsonResponse({ error: 'Bounty title is required' }, 400);
    }

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[session.id] || {
      discordId: session.id,
      username: session.username,
      serverNickname: session.serverNickname,
      spendableBones: 0,
      boneScore: 0,
      rankTier: 0
    };

    const memberRank = resolveRank(wallet.boneScore || 0, state.ranks, wallet.rankTier || 0);
    const escrowBones = calculateBountyCreationCost(wallet.rankTier || 0, state.ranks);
    const contractDefaults = resolveContractPayoutDefaults(contractType);

    if ((wallet.spendableBones || 0) < escrowBones) {
      return jsonResponse({
        error: `Insufficient Bones. Posting a contract at your current rank (${memberRank.title}) costs ${escrowBones} Bones, and you have ${wallet.spendableBones || 0}.`
      }, 400);
    }

    // Deduct rank-based posting fee into escrow
    if (escrowBones > 0) {
      wallet.spendableBones -= escrowBones;
    }
    wallet.updatedAt = new Date().toISOString();
    state.wallets[session.id] = wallet;

    const bountyId = `bounty_req_${Date.now()}_${session.id.slice(-4)}`;
    const resolvedCategory = category || contractDefaults.defaultCategory;

    const newBounty = {
      id: bountyId,
      title: title.trim(),
      description: (description || '').trim(),
      category: resolvedCategory,
      contractType: contractDefaults.contractType,
      creatorId: session.id,
      creatorUsername: session.username,
      creatorNickname: session.serverNickname || session.username,
      creatorRankTitle: memberRank.title,
      escrowBones,
      baseRewardBones: contractDefaults.baseRewardBones,
      ...(contractDefaults.contractType === 'kill' ? { maxRewardBones: contractDefaults.maxRewardBones } : {}),
      officerBonusBones: 0,
      rewardBones: contractDefaults.baseRewardBones,
      status: 'pending_review',
      bonuses: [],
      createdAt: new Date().toISOString()
    };

    state.bounties = state.bounties || [];
    state.bounties.push(newBounty);

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'BOUNTY_REQUEST_ESCROW',
      officerId: null,
      officerName: 'System',
      targetId: session.id,
      targetName: session.serverNickname || session.username,
      amount: -escrowBones,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: `Member (${memberRank.title}) submitted ${contractDefaults.contractType === 'kill' ? 'Kill' : 'Help'} contract "${newBounty.title}" (${escrowBones} Bones held in escrow; payout: ${contractDefaults.payoutLabel})`,
      undoMeta: {
        kind: 'bounty_request_escrow',
        targetId: session.id,
        bountyId,
        refundBones: escrowBones
      }
    });

    // Notify #officer-exchange if configured
    if (env.DISCORD_OFFICER_CHANNEL_ID && env.DISCORD_BOT_TOKEN) {
      try {
        await sendChannelMessage(env.DISCORD_OFFICER_CHANNEL_ID, {
          embeds: [{
            title: '📜 Member Contract Request Pending Review',
            description: `**${session.serverNickname || session.username}** (*${memberRank.title}*) requested to post a **${contractDefaults.contractType === 'kill' ? 'Kill Contract' : 'Help Contract'}**:\n**${newBounty.title}**\n\n> ${newBounty.description || 'No description provided'}\n\nEscrow Paid: **${escrowBones} Bones**\nContract Payout: **${contractDefaults.payoutLabel}**\nCategory: **${newBounty.category}**`,
            color: Colors.BLUE,
            footer: { text: 'Review in Officer Hall' },
            timestamp: new Date().toISOString()
          }]
        }, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.error('Failed to notify #officer-exchange of bounty request:', err);
      }
    }

    return jsonResponse({
      success: true,
      bounty: newBounty,
      escrowBones,
      remainingBones: wallet.spendableBones
    });
  }

  // POST Submit Bounty Claim (Member or Officer)
  if (path === 'claim' && request.method === 'POST') {
    const { bountyId, proofUrl, notes, discordId, discordUsername, characterName, achievedBonusIds, goldDonated } = body;
    const targetId = session?.id || discordId;
    const targetUsername = session?.username || discordUsername || 'Anonymous';

    if (!targetId || !bountyId) {
      return jsonResponse({ error: 'Missing bountyId or discord identity' }, 400);
    }

    const state = await firestore.getBseState();
    const bounty = (state.bounties || []).find(b => b.id === bountyId);
    if (!bounty) return jsonResponse({ error: 'Bounty not found' }, 404);
    if ((bounty.status || 'active') !== 'active') {
      return jsonResponse({ error: `Bounty is currently ${bounty.status} and cannot be claimed.` }, 400);
    }

    const isTithing = bounty.bountyType === 'tithing';
    let rewardBones = bounty.rewardBones || 0;
    let normalizedGold = null;
    let tithingRate = null;

    if (isTithing) {
      const tithingCfg = getTithingConfig(state);
      const parsedGold = Number(goldDonated);
      if (!Number.isFinite(parsedGold) || parsedGold <= 0) {
        return jsonResponse({ error: 'Please enter the positive Gold amount donated to the guild vault.' }, 400);
      }
      const calculatedBones = calculateTithingBones(parsedGold, tithingCfg);
      if (calculatedBones < 1) {
        const minGold = formatTithingNumber(getMinimumGoldForOneBone(tithingCfg));
        return jsonResponse({
          error: `At the current rate (${formatTithingRate(tithingCfg)}), at least ${minGold} Gold is required to claim 1 Bone.`
        }, 400);
      }
      normalizedGold = Number(parsedGold.toFixed(4));
      rewardBones = calculatedBones;
      tithingRate = {
        goldAmount: tithingCfg.goldAmount,
        bonesAmount: tithingCfg.bonesAmount,
        ratio: tithingCfg.ratio
      };
    }

    const userWallet = state.wallets?.[targetId];
    const resolvedChar = characterName || userWallet?.primaryCharacter || null;

    const claimId = `claim_${Date.now()}_${targetId.slice(-4)}`;
    const claim = {
      id: claimId,
      bountyId: bounty.id,
      bountyTitle: bounty.title,
      rewardBones,
      ...(normalizedGold !== null ? { goldDonated: normalizedGold, tithingRate } : {}),
      achievedBonusIds: Array.isArray(achievedBonusIds) ? achievedBonusIds : [],
      discordId: targetId,
      discordUsername: targetUsername,
      serverNickname: session?.serverNickname || targetUsername,
      characterName: resolvedChar,
      proofUrl: proofUrl ? String(proofUrl).trim() : '',
      notes: notes ? String(notes).trim() : '',
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    state.claims = state.claims || {};
    state.claims[claimId] = claim;
    await firestore.saveBseState(state);

    // Notify #officer-exchange with interactive buttons
    if (env.DISCORD_OFFICER_CHANNEL_ID && env.DISCORD_BOT_TOKEN) {
      try {
        const reviewMsg = buildBountyClaimReviewMessage(claim, bounty, userWallet || claim);
        await sendChannelMessage(env.DISCORD_OFFICER_CHANNEL_ID, reviewMsg, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.error('Failed to notify #officer-exchange:', err);
      }
    }

    return jsonResponse({ success: true, claim });
  }

  // POST Purchase Item or Rank Promotion
  if (path === 'buy' && request.method === 'POST') {
    const { itemId, discordId, characterName } = body;
    const targetId = session?.id || discordId;

    if (!targetId || !itemId) {
      return jsonResponse({ error: 'Missing itemId or user identity' }, 400);
    }

    const state = await firestore.getBseState();
    const item = (state.shop || []).find(i => i.id === itemId);
    if (!item || item.enabled === false) {
      return jsonResponse({ error: 'Item not available' }, 404);
    }

    if (!item.unlimitedStock && item.stock <= 0) {
      return jsonResponse({ error: 'Item is sold out' }, 400);
    }

    const wallet = state.wallets?.[targetId] || { spendableBones: 0, boneScore: 0 };
    if ((wallet.spendableBones || 0) < item.costBones) {
      return jsonResponse({ error: 'Insufficient Bones' }, 400);
    }

    // Deduct bones
    wallet.spendableBones -= item.costBones;
    wallet.updatedAt = new Date().toISOString();
    state.wallets[targetId] = wallet;

    if (!item.unlimitedStock) {
      item.stock = Math.max(0, item.stock - 1);
    }

    const resolvedChar = characterName || wallet.primaryCharacter || null;
    const orderId = `order_${Date.now()}_${targetId.slice(-4)}`;
    const delivery = {
      id: orderId,
      itemId: item.id,
      itemTitle: item.title,
      costBones: item.costBones,
      discordId: targetId,
      discordUsername: session?.username || wallet.username || 'Member',
      serverNickname: session?.serverNickname || wallet.serverNickname || wallet.username,
      characterName: resolvedChar,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    state.deliveries = state.deliveries || {};
    state.deliveries[orderId] = delivery;

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'SHOP_PURCHASE',
      officerId: null,
      officerName: 'System',
      targetId,
      targetName: delivery.serverNickname,
      amount: -item.costBones,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: `Purchased ${item.title} (Order: ${orderId}${resolvedChar ? ` for ${resolvedChar}` : ''})`,
      undoMeta: {
        kind: 'shop_purchase',
        targetId,
        orderId,
        itemId: item.id,
        refundBones: item.costBones,
        decrementedStock: !item.unlimitedStock
      }
    });

    // Notify #officer-exchange
    if (env.DISCORD_OFFICER_CHANNEL_ID && env.DISCORD_BOT_TOKEN) {
      try {
        const ticket = buildShopDeliveryReviewMessage(delivery, item, wallet);
        await sendChannelMessage(env.DISCORD_OFFICER_CHANNEL_ID, ticket, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.error('Failed to notify #officer-exchange of purchase:', err);
      }
    }

    return jsonResponse({ success: true, remainingBones: wallet.spendableBones, delivery });
  }

  // =========================================================================
  // WOW: FOREVER US ARMORY, ITEM DB & CRAFTING ENDPOINTS
  // =========================================================================
  if (path.startsWith('armory/') && !['armory/config', 'armory/sync-roster', 'armory/auto-match', 'armory/rulesets'].includes(path)) {
    try {
      // GET Armory & API configuration health (booleans only, zero secrets)
      if (path === 'armory/status' && request.method === 'GET') {
        const state = await firestore.getBseStateCached();
        return jsonResponse({
          configured: isBlizzardConfigured(env),
          armory: resolveArmoryConfig(state)
        });
      }

      // GET Character Armory Snapshot (?name=&surname=&slug=&refresh=1)
      if (path === 'armory/character' && request.method === 'GET') {
        const name = url.searchParams.get('name') || '';
        const surname = url.searchParams.get('surname') || '';
        const slug = url.searchParams.get('slug') || '';
        const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';

        const state = await firestore.getBseState();
        const result = await getCharacterArmory({
          name,
          surname,
          slug,
          forceRefresh: refresh,
          env,
          firestore,
          state
        });
        return jsonResponse(result);
      }

      // GET Forever Guild Roster (?guildSlug=&refresh=1)
      if (path === 'armory/guild-roster' && request.method === 'GET') {
        const guildSlug = url.searchParams.get('guildSlug') || '';
        const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
        const forceRosterRefresh = Boolean(refresh && isAuthorizedOfficer);
        const state = forceRosterRefresh ? await firestore.getBseState() : await firestore.getBseStateCached();
        const result = await getOrSyncGuildRoster({
          guildSlug,
          forceRefresh: forceRosterRefresh,
          env,
          firestore,
          state
        });
        return jsonResponse(result);
      }

      // GET Guild Crafting Directory (?q=&profession=)
      if (path === 'armory/crafting' && request.method === 'GET') {
        const q = url.searchParams.get('q') || '';
        const profession = url.searchParams.get('profession') || '';
        const state = await firestore.getBseStateCached().catch(() => null);
        const result = await getGuildCraftingDirectory({ firestore, state, query: q, profession });
        return jsonResponse(result);
      }

      // GET Search Forever Items (?q=&page=&pageSize=)
      if (path === 'armory/items/search' && request.method === 'GET') {
        const q = url.searchParams.get('q') || '';
        const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
        const pageSize = Math.min(30, Math.max(1, parseInt(url.searchParams.get('pageSize') || '24', 10) || 24));
        const state = await firestore.getBseStateCached();
        const result = await searchAndHydrateDatabaseItems({
          query: q,
          page,
          pageSize,
          env,
          firestore,
          state
        });
        return jsonResponse(result);
      }

      // GET Item Detail by numeric ID (/api/exchange/armory/item/:id)
      const itemMatch = path.match(/^armory\/item\/(\d+)$/);
      if (itemMatch && request.method === 'GET') {
        const state = await firestore.getBseStateCached();
        const item = await getItemDetail({
          itemId: Number(itemMatch[1]),
          env,
          firestore,
          state
        });
        return jsonResponse(item);
      }
    } catch (err) {
      const status = Number(err?.status) || 500;
      return jsonResponse({
        error: err.message || 'Armory API error',
        code: err.code || 'ARMORY_ERROR'
      }, status >= 400 && status < 600 ? status : 500);
    }
  }

  // =========================================================================
  // OFFICER EXCLUSIVE API ENDPOINTS (Strictly requires session.isOfficer)
  // =========================================================================
  if (!isAuthorizedOfficer) {
    return jsonResponse({ error: 'Forbidden: Officer role required' }, 403);
  }

  const officerName = session.serverNickname || session.username || 'Officer';
  const officerId = session.id;

  // POST Approve Claim with optional custom reward override and notes
  if (path === 'claim/approve' && request.method === 'POST') {
    const { claimId, customReward, officerNote, achievedBonusIds } = body;
    const state = await firestore.getBseState();
    const claim = state.claims?.[claimId];
    if (!claim) return jsonResponse({ error: 'Claim not found' }, 404);
    if (claim.status === 'approved') {
      return jsonResponse({ error: 'Claim was already approved' }, 400);
    }

    const bounty = (state.bounties || []).find(b => b.id === claim.bountyId);
    const verifiedBonusIds = Array.isArray(achievedBonusIds) ? achievedBonusIds : (claim.achievedBonusIds || []);
    const achievedBonuses = (bounty?.bonuses || []).filter(bn => verifiedBonusIds.includes(bn.id));
    const bonusSum = achievedBonuses.reduce((acc, bn) => acc + Math.max(0, parseInt(bn.bonusBones, 10) || 0), 0);

    const prevClaimStatus = claim.status || 'pending';
    const prevClaimRewardBones = claim.rewardBones;
    const prevClaimAchievedBonusIds = Array.isArray(claim.achievedBonusIds) ? [...claim.achievedBonusIds] : [];

    claim.status = 'approved';
    claim.achievedBonusIds = verifiedBonusIds;
    claim.reviewedBy = officerName;
    claim.reviewedById = officerId;
    claim.reviewedAt = new Date().toISOString();
    if (officerNote) claim.officerNote = officerNote;

    const baseReward = claim.rewardBones ?? bounty?.rewardBones ?? 0;
    const reward = customReward !== undefined && Number.isInteger(customReward)
      ? Math.max(1, customReward)
      : Math.max(0, baseReward + bonusSum);

    state.wallets = state.wallets || {};
    const wallet = state.wallets[claim.discordId] || {
      discordId: claim.discordId,
      username: claim.discordUsername,
      serverNickname: claim.serverNickname,
      spendableBones: 0,
      boneScore: 0
    };

    const awardResult = applyWeeklyBoneAward(wallet, reward, state);
    claim.rewardBones = awardResult.granted;
    wallet.bountiesCompleted = (wallet.bountiesCompleted || 0) + 1; // Track member verified bounties completed
    wallet.updatedAt = new Date().toISOString();
    state.wallets[claim.discordId] = wallet;

    // Increment postedBountiesCompleted for the creator if player-sponsored
    const hasSponsoredCreator = Boolean(bounty?.creatorId && state.wallets[bounty.creatorId]);
    if (hasSponsoredCreator) {
      const creatorWallet = state.wallets[bounty.creatorId];
      creatorWallet.postedBountiesCompleted = (creatorWallet.postedBountiesCompleted || 0) + 1;
      creatorWallet.updatedAt = new Date().toISOString();
    }

    const tithingNote = Number(claim.goldDonated) > 0
      ? ` (Gold Donated: ${formatTithingNumber(claim.goldDonated)}g @ ${formatTithingRate(claim.tithingRate || state)})`
      : '';
    const bonusNote = bonusSum > 0
      ? ` + Bonuses (+${bonusSum}: ${achievedBonuses.map(bn => bn.description).join(', ')})`
      : '';
    const capNote = awardResult.capped
      ? ` (Capped from ${reward} to ${awardResult.granted} — weekly cap ${awardResult.weeklyEarned}/${awardResult.cap})`
      : '';

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'BOUNTY_REWARD',
      officerId,
      officerName,
      targetId: claim.discordId,
      targetName: claim.serverNickname || claim.discordUsername,
      amount: awardResult.granted,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: `Approved claim ${claimId} (${claim.bountyTitle})${tithingNote}${bonusNote}${officerNote ? ` - Note: ${officerNote}` : ''}${capNote}`,
      undoMeta: {
        kind: 'bounty_reward',
        claimId,
        targetId: claim.discordId,
        bountyId: claim.bountyId,
        creatorId: hasSponsoredCreator ? bounty.creatorId : null,
        deltaSpendable: awardResult.granted,
        deltaScore: awardResult.granted,
        deltaWeeklyEarned: awardResult.granted,
        weeklyWindowStart: wallet.weeklyWindowStart,
        prevClaimStatus,
        prevClaimRewardBones,
        prevClaimAchievedBonusIds
      }
    });

    return jsonResponse({
      success: true,
      claim,
      wallet,
      grantedAmount: awardResult.granted,
      capped: awardResult.capped
    });
  }

  // POST Deny Claim with reason
  if (path === 'claim/deny' && request.method === 'POST') {
    const { claimId, denyReason } = body;
    const state = await firestore.getBseState();
    const claim = state.claims?.[claimId];
    if (!claim) return jsonResponse({ error: 'Claim not found' }, 404);

    claim.status = 'denied';
    claim.reviewedBy = officerName;
    claim.reviewedById = officerId;
    claim.reviewedAt = new Date().toISOString();
    claim.denyReason = denyReason || 'Does not meet bounty verification criteria';
    await firestore.saveBseState(state);

    // Audit log
    await firestore.logAuditEvent({
      action: 'BOUNTY_CLAIM_DENIED_WEB',
      officerId,
      officerName,
      targetId: claim.discordId,
      targetName: claim.serverNickname,
      reason: `Denied claim ${claimId} (${claim.bountyTitle}): ${claim.denyReason}`,
      timestamp: new Date().toISOString()
    });

    return jsonResponse({ success: true, claim });
  }

  // POST Approve Member Bounty Request (Officer Review)
  if (path === 'bounty/approve-request' && request.method === 'POST') {
    const { bountyId, officerBonusBones, approvedRewardBones } = body;
    const state = await firestore.getBseState();
    const bounty = (state.bounties || []).find(b => b.id === bountyId);
    if (!bounty) return jsonResponse({ error: 'Bounty not found' }, 404);

    if (bounty.status !== 'pending_review') {
      return jsonResponse({ error: `Bounty request is already ${bounty.status}` }, 400);
    }

    const prevStatus = bounty.status;
    const prevOfficerBonusBones = bounty.officerBonusBones || 0;
    const prevBaseRewardBones = bounty.baseRewardBones !== undefined ? bounty.baseRewardBones : (bounty.rewardBones || 0);
    const prevRewardBones = bounty.rewardBones !== undefined ? bounty.rewardBones : prevBaseRewardBones;

    const bonus = Math.max(0, parseInt(officerBonusBones, 10) || 0);
    const parsedOverride = approvedRewardBones !== undefined && approvedRewardBones !== null && approvedRewardBones !== ''
      ? parseInt(approvedRewardBones, 10)
      : NaN;
    const basePayout = Number.isFinite(parsedOverride)
      ? Math.max(0, parsedOverride)
      : prevBaseRewardBones;
    const escrowPaid = getBountyEscrowBones(bounty);

    bounty.status = 'active';
    bounty.baseRewardBones = basePayout;
    bounty.officerBonusBones = bonus;
    bounty.rewardBones = basePayout + bonus;
    bounty.approvedBy = officerName;
    bounty.approvedAt = new Date().toISOString();

    state.updatedAt = new Date().toISOString();

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'BOUNTY_REQUEST_APPROVED',
      officerId,
      officerName,
      targetId: bounty.creatorId,
      targetName: bounty.creatorNickname || bounty.creatorUsername,
      amount: 0,
      reason: `Approved member bounty "${bounty.title}" (Rank Fee Paid: ${escrowPaid} Bones, Base Payout: ${basePayout} Bones, Officer Bonus: +${bonus} Bones, Total Payout: ${bounty.rewardBones} Bones)`,
      undoMeta: {
        kind: 'bounty_request_approved',
        bountyId: bounty.id,
        targetId: bounty.creatorId,
        prevStatus,
        prevBaseRewardBones,
        prevOfficerBonusBones,
        prevRewardBones
      }
    });

    try {
      await syncBountiesEmbed(env, firestore, state);
    } catch (err) {
      console.error('Auto-sync bounties embed error:', err);
    }

    return jsonResponse({ success: true, bounty });
  }

  // POST Reject Member Bounty Request with Full Escrow Refund (Officer Review)
  if (path === 'bounty/reject-request' && request.method === 'POST') {
    const { bountyId, rejectReason } = body;
    const state = await firestore.getBseState();
    const bounty = (state.bounties || []).find(b => b.id === bountyId);
    if (!bounty) return jsonResponse({ error: 'Bounty not found' }, 404);

    if (bounty.status !== 'pending_review') {
      return jsonResponse({ error: `Bounty request is already ${bounty.status}` }, 400);
    }

    const prevStatus = bounty.status;
    bounty.status = 'rejected';
    bounty.rejectedBy = officerName;
    bounty.rejectedAt = new Date().toISOString();
    bounty.rejectReason = rejectReason || 'Does not align with guild guidelines';

    // Refund exact rank-based escrowed bones to creator
    const refundAmount = getBountyEscrowBones(bounty);
    state.wallets = state.wallets || {};
    const creatorWallet = state.wallets[bounty.creatorId];
    if (creatorWallet && refundAmount > 0) {
      creatorWallet.spendableBones = (creatorWallet.spendableBones || 0) + refundAmount;
      creatorWallet.updatedAt = new Date().toISOString();
    }

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'BOUNTY_ESCROW_REFUND',
      officerId,
      officerName,
      targetId: bounty.creatorId,
      targetName: bounty.creatorNickname || bounty.creatorUsername,
      amount: refundAmount,
      spendableBones: creatorWallet?.spendableBones,
      reason: `Rejected member bounty "${bounty.title}": ${bounty.rejectReason} (${refundAmount} Bones refunded to creator)`,
      undoMeta: {
        kind: 'bounty_escrow_refund',
        mode: 'bounty_reject',
        bountyId: bounty.id,
        targetId: bounty.creatorId,
        deductBones: refundAmount,
        prevStatus
      }
    });

    return jsonResponse({ success: true, bounty, refundedBones: refundAmount });
  }

  // POST Mark Order Delivered
  if (path === 'deliver' && request.method === 'POST') {
    const { orderId, fulfillmentNote } = body;
    const state = await firestore.getBseState();
    const delivery = state.deliveries?.[orderId];
    if (!delivery) return jsonResponse({ error: 'Delivery order not found' }, 404);

    delivery.status = 'fulfilled';
    delivery.fulfilledBy = officerName;
    delivery.fulfilledById = officerId;
    delivery.fulfilledAt = new Date().toISOString();
    if (fulfillmentNote) delivery.fulfillmentNote = fulfillmentNote;
    await firestore.saveBseState(state);

    // Audit log
    await firestore.logAuditEvent({
      action: 'SHOP_ORDER_DELIVERED',
      officerId,
      officerName,
      targetId: delivery.discordId,
      targetName: delivery.serverNickname,
      reason: `Delivered ${delivery.itemTitle} to ${delivery.characterName || delivery.serverNickname}`,
      timestamp: new Date().toISOString()
    });

    return jsonResponse({ success: true, delivery });
  }

  // POST 1-Click Refund Shop Order
  if (path === 'deliver/refund' && request.method === 'POST') {
    const { orderId, refundReason } = body;
    const state = await firestore.getBseState();
    const delivery = state.deliveries?.[orderId];
    if (!delivery) return jsonResponse({ error: 'Delivery order not found' }, 404);

    if (delivery.status === 'refunded') {
      return jsonResponse({ error: 'Order was already refunded' }, 400);
    }

    const prevStatus = delivery.status || 'pending';
    delivery.status = 'refunded';
    delivery.refundedBy = officerName;
    delivery.refundedAt = new Date().toISOString();
    delivery.refundReason = refundReason || 'Refunded by officer';

    // Return Bones to member
    state.wallets = state.wallets || {};
    const wallet = state.wallets[delivery.discordId];
    if (wallet) {
      wallet.spendableBones = (wallet.spendableBones || 0) + delivery.costBones;
      wallet.updatedAt = new Date().toISOString();
    }

    // Restore item stock if limited
    const item = (state.shop || []).find(i => i.id === delivery.itemId);
    const incrementedStock = Boolean(item && !item.unlimitedStock);
    if (incrementedStock) {
      item.stock = (item.stock || 0) + 1;
    }

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'SHOP_REFUND',
      officerId,
      officerName,
      targetId: delivery.discordId,
      targetName: delivery.serverNickname,
      amount: delivery.costBones,
      spendableBones: wallet ? wallet.spendableBones : null,
      reason: `Refunded ${delivery.itemTitle} (${orderId}): ${delivery.refundReason}`,
      undoMeta: {
        kind: 'shop_refund',
        orderId,
        itemId: delivery.itemId,
        targetId: delivery.discordId,
        deductBones: delivery.costBones,
        prevStatus,
        incrementedStock
      }
    });

    return jsonResponse({ success: true, delivery, refundedBones: delivery.costBones });
  }

  // POST Award Bones
  if (path === 'award' && request.method === 'POST') {
    const { targetId, amount, reason } = body;
    const numAmount = Math.max(1, parseInt(amount, 10) || 0);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId] || {
      discordId: targetId,
      spendableBones: 0,
      boneScore: 0
    };

    const prevWeeklyWindowStart = wallet.weeklyWindowStart || null;
    const targetName = wallet.serverNickname || wallet.globalName || wallet.username || targetId;
    const awardResult = applyWeeklyBoneAward(wallet, numAmount, state);
    if (awardResult.hitCap) {
      return jsonResponse({
        error: `${targetName} has already reached the weekly Bone cap (${awardResult.weeklyEarned}/${awardResult.cap} earned this week).`,
        weeklyCapReached: true,
        weeklyEarned: awardResult.weeklyEarned,
        weeklyCap: awardResult.cap
      }, 400);
    }

    wallet.updatedAt = new Date().toISOString();
    state.wallets[targetId] = wallet;

    const capNote = awardResult.capped
      ? ` (Capped from +${numAmount} to +${awardResult.granted}; weekly cap ${awardResult.weeklyEarned}/${awardResult.cap})`
      : '';

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'AWARD',
      officerId,
      officerName,
      targetId,
      targetName,
      amount: awardResult.granted,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: `${reason || 'Guild contribution'}${capNote}`,
      undoMeta: {
        kind: 'wallet_award',
        targetId,
        deltaSpendable: awardResult.granted,
        deltaScore: awardResult.granted,
        deltaWeeklyEarned: awardResult.granted,
        prevWeeklyWindowStart,
        newWeeklyWindowStart: wallet.weeklyWindowStart
      }
    });

    return jsonResponse({
      success: true,
      wallet,
      grantedAmount: awardResult.granted,
      capped: awardResult.capped,
      weeklyEarned: awardResult.weeklyEarned,
      weeklyCap: awardResult.cap
    });
  }

  // POST Deduct Bones
  if (path === 'deduct' && request.method === 'POST') {
    const { targetId, amount, reason } = body;
    const numAmount = Math.max(1, parseInt(amount, 10) || 0);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId] || {
      discordId: targetId,
      spendableBones: 0,
      boneScore: 0
    };

    const oldSpendable = wallet.spendableBones || 0;
    wallet.spendableBones = Math.max(0, oldSpendable - numAmount);
    const actualDeducted = oldSpendable - wallet.spendableBones;
    wallet.updatedAt = new Date().toISOString();
    state.wallets[targetId] = wallet;

    const targetName = wallet.serverNickname || wallet.globalName || wallet.username || targetId;

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'DEDUCT',
      officerId,
      officerName,
      targetId,
      targetName,
      amount: -numAmount,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: reason || 'Administrative adjustment',
      undoMeta: {
        kind: 'wallet_deduct',
        targetId,
        deltaSpendable: actualDeducted
      }
    });

    return jsonResponse({ success: true, wallet });
  }

  // POST Member Balance Adjust / Ledger Correction (Spendable and/or Lifetime Bones)
  if (path === 'member/adjust' && request.method === 'POST') {
    const { targetId, spendableBones, boneScore, officerHidden, reason } = body;
    if (!targetId) {
      return jsonResponse({ error: 'Missing targetId' }, 400);
    }

    const hasSpendable = spendableBones !== undefined && spendableBones !== null && String(spendableBones).trim() !== '';
    const hasScore = boneScore !== undefined && boneScore !== null && String(boneScore).trim() !== '';

    let parsedSpendable = null;
    if (hasSpendable) {
      parsedSpendable = parseInt(String(spendableBones).trim(), 10);
      if (!Number.isFinite(parsedSpendable) || parsedSpendable < 0) {
        return jsonResponse({ error: 'Invalid spendableBones value (must be 0 or higher).' }, 400);
      }
    }

    let parsedScore = null;
    if (hasScore) {
      parsedScore = parseInt(String(boneScore).trim(), 10);
      if (!Number.isFinite(parsedScore) || parsedScore < 0) {
        return jsonResponse({ error: 'Invalid boneScore value (must be 0 or higher).' }, 400);
      }
    }

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId] || {
      discordId: targetId,
      spendableBones: 0,
      boneScore: 0
    };

    const oldSpendable = wallet.spendableBones || 0;
    const oldScore = wallet.boneScore || 0;
    const oldBountiesCompleted = wallet.bountiesCompleted || 0;
    const oldPostedBountiesCompleted = wallet.postedBountiesCompleted || 0;
    const oldRankTier = wallet.rankTier || 0;
    const oldRankTitle = wallet.rankTitle || null;
    const oldOfficerHidden = Boolean(wallet.officerHidden);

    const changedFields = [];

    // Direct overrides are intentionally independent of Career Score & Weekly Earn Cap
    if (hasSpendable) {
      if (parsedSpendable !== oldSpendable) changedFields.push('spendableBones');
      wallet.spendableBones = parsedSpendable;
    }
    if (hasScore) {
      if (parsedScore !== oldScore) changedFields.push('boneScore');
      wallet.boneScore = parsedScore;
    }
    if (body.bountiesCompleted !== undefined && body.bountiesCompleted !== null) {
      const nextBc = Math.max(0, parseInt(body.bountiesCompleted, 10) || 0);
      if (nextBc !== oldBountiesCompleted) changedFields.push('bountiesCompleted');
      wallet.bountiesCompleted = nextBc;
    }
    if (body.postedBountiesCompleted !== undefined && body.postedBountiesCompleted !== null) {
      const nextPbc = Math.max(0, parseInt(body.postedBountiesCompleted, 10) || 0);
      if (nextPbc !== oldPostedBountiesCompleted) changedFields.push('postedBountiesCompleted');
      wallet.postedBountiesCompleted = nextPbc;
    }
    if (body.rankTier !== undefined && body.rankTier !== null) {
      const nextTier = Math.max(0, parseInt(body.rankTier, 10) || 0);
      if (nextTier !== oldRankTier) changedFields.push('rankTier');
      wallet.rankTier = nextTier;
    }
    if (officerHidden !== undefined) {
      const nextHidden = Boolean(officerHidden);
      if (nextHidden !== oldOfficerHidden) changedFields.push('officerHidden');
      wallet.officerHidden = nextHidden;
    }
    wallet.updatedAt = new Date().toISOString();
    state.wallets[targetId] = wallet;

    const targetName = wallet.serverNickname || wallet.globalName || wallet.username || targetId;
    const diff = (wallet.spendableBones || 0) - oldSpendable;
    const spendableChanged = hasSpendable && wallet.spendableBones !== oldSpendable;
    const scoreChanged = hasScore && wallet.boneScore !== oldScore;

    let action = 'LEDGER_CORRECTION';
    let defaultDetail = `Adjusted balances: Spendable ${oldSpendable} -> ${wallet.spendableBones}, Career ${oldScore} -> ${wallet.boneScore}`;
    if ((hasSpendable && !hasScore) || (spendableChanged && !scoreChanged)) {
      action = 'SPENDABLE_BONES_OVERRIDE';
      defaultDetail = `Spendable Bones override: ${oldSpendable} -> ${wallet.spendableBones} (separate from weekly cap)`;
    } else if ((!hasSpendable && hasScore) || (!spendableChanged && scoreChanged)) {
      action = 'LIFETIME_BONES_ADJUST';
      defaultDetail = `Lifetime Bones (Career Score) override: ${oldScore} -> ${wallet.boneScore}`;
    } else if (!hasSpendable && !hasScore && (body.bountiesCompleted !== undefined || body.postedBountiesCompleted !== undefined)) {
      action = 'BOUNTY_STATS_ADJUST';
      defaultDetail = `Updated bounty stats (Completed: ${wallet.bountiesCompleted || 0}, Posted: ${wallet.postedBountiesCompleted || 0})`;
    }

    const detailMsg = reason || defaultDetail;

    await recordAuditLogAndSync(state, env, firestore, {
      action,
      officerId,
      officerName,
      targetId,
      targetName,
      amount: diff,
      spendableBones: wallet.spendableBones,
      boneScore: wallet.boneScore,
      reason: detailMsg,
      undoMeta: changedFields.length > 0 ? {
        kind: 'member_adjust',
        targetId,
        changedFields,
        prev: {
          spendableBones: oldSpendable,
          boneScore: oldScore,
          bountiesCompleted: oldBountiesCompleted,
          postedBountiesCompleted: oldPostedBountiesCompleted,
          rankTier: oldRankTier,
          rankTitle: oldRankTitle,
          officerHidden: oldOfficerHidden
        }
      } : undefined
    });

    return jsonResponse({
      success: true,
      wallet,
      action,
      spendableChanged,
      scoreChanged
    });
  }

  // POST Undo Audit Trail Entry (Officer only)
  if (path === 'audit/undo' && request.method === 'POST') {
    const { entryId, reason } = body;
    if (!entryId) {
      return jsonResponse({ error: 'Missing entryId' }, 400);
    }

    const state = await firestore.getBseState();
    const result = revertAuditEntry(state, entryId, {
      officerId,
      officerName,
      reason
    });

    if (!result.ok) {
      return jsonResponse({ error: result.error }, result.status || 400);
    }

    if (result.discordRoleRemoval && env.DISCORD_GUILD_ID && env.DISCORD_BOT_TOKEN) {
      await removeGuildMemberRole(
        env.DISCORD_GUILD_ID,
        result.discordRoleRemoval.userId,
        result.discordRoleRemoval.roleId,
        env.DISCORD_BOT_TOKEN
      );
    }

    const undoEntry = await recordAuditLogAndSync(state, env, firestore, result.auditPayload);

    if (result.syncBounties) {
      try {
        await syncBountiesEmbed(env, firestore, state);
      } catch (err) {
        console.error('Auto-sync bounties embed after audit undo error:', err);
      }
    }

    return jsonResponse({
      success: true,
      undoEntry,
      undoneEntry: result.undoneEntry
    });
  }

  // POST Toggle Member Hide (Officer Override)
  if (path === 'member/toggle-hide' && request.method === 'POST') {
    const { targetId, reason } = body;
    if (!targetId) return jsonResponse({ error: 'Missing targetId' }, 400);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId];
    if (!wallet) return jsonResponse({ error: 'Member not found' }, 404);

    const prevHidden = Boolean(wallet.officerHidden);
    wallet.officerHidden = !prevHidden;
    wallet.updatedAt = new Date().toISOString();

    const targetName = wallet.serverNickname || wallet.globalName || wallet.username || targetId;
    const action = wallet.officerHidden ? 'MEMBER_HIDE' : 'MEMBER_UNHIDE';

    await recordAuditLogAndSync(state, env, firestore, {
      action,
      officerId,
      officerName,
      targetId,
      targetName,
      amount: 0,
      spendableBones: wallet.spendableBones || 0,
      boneScore: wallet.boneScore || 0,
      reason: reason || (wallet.officerHidden ? 'Officer hid member from public leaderboard' : 'Officer restored member to public leaderboard'),
      undoMeta: {
        kind: 'member_toggle_hide',
        targetId,
        prevHidden
      }
    });

    return jsonResponse({ success: true, officerHidden: wallet.officerHidden, wallet });
  }

  // POST Officer Connect / Manage Member Characters (Link Main, Set Primary, Remove Character)
  if (path === 'member/characters' && request.method === 'POST') {
    const action = String(body.action || 'link_main').trim();
    const targetId = String(body.targetId || '').trim();
    if (!targetId) {
      return jsonResponse({ error: 'Missing targetId' }, 400);
    }

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId];
    if (!wallet) {
      return jsonResponse({ error: 'Member wallet not found in guild ledger' }, 404);
    }

    const prevCharacters = Array.isArray(wallet.characters)
      ? wallet.characters.map(c => ({ ...c }))
      : [];
    const prevPrimaryCharacter = wallet.primaryCharacter || null;
    const targetName = wallet.serverNickname || wallet.globalName || wallet.username || targetId;
    let auditReason = '';

    const inferRole = (specName, requestedRole) => {
      if (requestedRole && ['Tank', 'Healer', 'DPS'].includes(requestedRole)) return requestedRole;
      const s = String(specName || '').toLowerCase();
      if (s.includes('protection')) return 'Tank';
      if (s.includes('holy') || s.includes('restoration') || s.includes('discipline')) return 'Healer';
      return 'DPS';
    };

    if (action === 'link_main') {
      const rawName = String(body.characterName || body.name || '').trim();
      const rawSurname = String(body.surname || '').trim();
      const rawSlug = String(body.slug || '').trim();
      const allowUnverified = Boolean(body.allowUnverified || body.fromGuildRoster);

      const identity = parseCharacterIdentity(rawSlug || rawName, rawSurname);
      if (!identity.name) {
        return jsonResponse({ error: 'Character name is required' }, 400);
      }

      let armorySnap = null;
      if (isBlizzardConfigured(env)) {
        try {
          armorySnap = await getCharacterArmory({
            name: identity.name,
            surname: identity.surname,
            slug: identity.slug,
            forceRefresh: false,
            env,
            firestore,
            state
          });
        } catch (err) {
          if (!allowUnverified) {
            return jsonResponse({ error: err.message || 'Armory lookup failed', canForceUnverified: true }, 502);
          }
        }

        if (armorySnap?.ambiguous) {
          return jsonResponse({
            error: armorySnap.message || 'Multiple guild characters match that name.',
            code: 'AMBIGUOUS_CHARACTER',
            matches: armorySnap.matches || []
          }, 409);
        }

        if ((!armorySnap || !armorySnap.found) && !allowUnverified) {
          return jsonResponse({
            error: armorySnap?.message || `Character "${identity.slug}" was not found on WoW: Forever Armory.`,
            code: 'CHARACTER_NOT_FOUND',
            canForceUnverified: true
          }, 404);
        }
      } else if (identity.slug) {
        armorySnap = await getCachedCharacterArmorySnapshot(identity.slug, { firestore }).catch(() => null);
      }

      const verified = Boolean(armorySnap?.found);
      const resolvedName = verified ? (armorySnap.name || identity.name) : identity.name;
      const resolvedSurname = verified ? (armorySnap.surname || identity.surname || '') : (identity.surname || '');
      const resolvedSlug = verified
        ? (armorySnap.slug || buildCharacterSlug(resolvedName, resolvedSurname))
        : (buildCharacterSlug(resolvedName, resolvedSurname) || identity.slug);

      const existingList = Array.isArray(wallet.characters) ? wallet.characters.map(c => ({ ...c, isPrimary: false })) : [];
      const matchIdx = existingList.findIndex(c => {
        const cSlug = c.slug || buildCharacterSlug(c.name, c.surname || '');
        if (resolvedSlug && cSlug && cSlug.toLowerCase() === resolvedSlug.toLowerCase()) return true;
        return !c.surname && !resolvedSurname && String(c.name || '').toLowerCase() === resolvedName.toLowerCase();
      });
      const prevEntry = matchIdx >= 0 ? existingList[matchIdx] : null;

      const entry = {
        name: resolvedName,
        surname: resolvedSurname,
        slug: resolvedSlug,
        class: String(
          (verified ? armorySnap.className : null) ||
          body.className ||
          prevEntry?.class ||
          'Warrior'
        ).trim(),
        role: inferRole(verified ? armorySnap.activeSpec : null, body.role || prevEntry?.role),
        professions: String(
          (verified ? armorySnap.professions?.allSummary : '') ||
          prevEntry?.professions ||
          ''
        ).trim(),
        isPrimary: true
      };

      const levelVal = Number((verified ? armorySnap.level : 0) || body.level || prevEntry?.level || 0);
      const raceVal = (verified ? armorySnap.race : '') || body.race || prevEntry?.race || '';
      const avgIlvlVal = Number((verified ? armorySnap.avgItemLevel : 0) || prevEntry?.avgItemLevel || 0);
      const guildVal = (verified ? armorySnap.guild?.name : '') || body.guildName || prevEntry?.guildName || '';
      const rulesetVal = (verified ? armorySnap.ruleset?.name : '') || prevEntry?.ruleset || '';
      const avatarVal = (verified ? armorySnap.media?.avatar : '') || prevEntry?.avatarThumbUrl || '';

      if (levelVal > 0) entry.level = levelVal;
      if (raceVal) entry.race = String(raceVal).trim();
      if (avgIlvlVal > 0) entry.avgItemLevel = avgIlvlVal;
      if (guildVal) entry.guildName = String(guildVal).trim();
      if (rulesetVal) entry.ruleset = String(rulesetVal).trim();
      if (avatarVal) entry.avatarThumbUrl = String(avatarVal).trim();
      if (verified || prevEntry?.armoryVerified) {
        entry.armoryVerified = true;
        entry.lastArmorySyncAt = (verified ? armorySnap.syncedAt : prevEntry?.lastArmorySyncAt) || new Date().toISOString();
      }

      if (matchIdx >= 0) {
        existingList.splice(matchIdx, 1);
      }
      wallet.characters = [entry, ...existingList];
      wallet.primaryCharacter = entry.name;
      wallet.updatedAt = new Date().toISOString();

      if (verified) {
        applyCharacterSummaryToWallets(state, armorySnap);
        mergeCharacterIntoCraftingState(state, armorySnap);
      }
      pruneMissingCraftersFromCraftingState(state);

      const fullCharLabel = entry.surname ? `${entry.name} ${entry.surname}` : entry.name;
      auditReason = `Officer linked main character "${fullCharLabel}" (${entry.level ? `Lv ${entry.level} ` : ''}${entry.class}${verified ? ', Armory Verified' : ''}) to ${targetName}`;
    } else if (action === 'set_primary') {
      const key = String(body.slugOrName || '').trim().toLowerCase();
      const list = Array.isArray(wallet.characters) ? wallet.characters : [];
      const idx = list.findIndex(c =>
        String(c.slug || '').toLowerCase() === key ||
        String(c.name || '').toLowerCase() === key
      );
      if (idx < 0) {
        return jsonResponse({ error: 'Character not found on member wallet' }, 404);
      }
      wallet.characters = list.map((c, i) => ({ ...c, isPrimary: i === idx }));
      const chosen = wallet.characters[idx];
      wallet.primaryCharacter = chosen.name;
      wallet.updatedAt = new Date().toISOString();
      const fullCharLabel = chosen.surname ? `${chosen.name} ${chosen.surname}` : chosen.name;
      auditReason = `Officer set "${fullCharLabel}" as Main Character for ${targetName}`;
    } else if (action === 'remove_character') {
      const key = String(body.slugOrName || '').trim().toLowerCase();
      const list = Array.isArray(wallet.characters) ? wallet.characters : [];
      const removed = list.find(c =>
        String(c.slug || '').toLowerCase() === key ||
        String(c.name || '').toLowerCase() === key
      );
      if (!removed) {
        return jsonResponse({ error: 'Character not found on member wallet' }, 404);
      }
      const nextList = list.filter(c => c !== removed).map(c => ({ ...c }));
      if (nextList.length > 0 && !nextList.some(c => c.isPrimary)) {
        nextList[0].isPrimary = true;
      }
      const nextPrimary = nextList.find(c => c.isPrimary) || nextList[0] || null;
      wallet.characters = nextList;
      wallet.primaryCharacter = nextPrimary ? nextPrimary.name : null;
      wallet.updatedAt = new Date().toISOString();
      pruneMissingCraftersFromCraftingState(state);
      const removedLabel = removed.surname ? `${removed.name} ${removed.surname}` : removed.name;
      auditReason = `Officer unlinked character "${removedLabel}" from ${targetName}`;
    } else {
      return jsonResponse({ error: `Unsupported action "${action}"` }, 400);
    }

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'OFFICER_CHARACTER_LINK',
      officerId,
      officerName,
      targetId,
      targetName,
      amount: 0,
      spendableBones: wallet.spendableBones || 0,
      boneScore: wallet.boneScore || 0,
      reason: body.reason ? `${auditReason} — ${String(body.reason).trim()}` : auditReason,
      undoMeta: {
        kind: 'member_characters_override',
        targetId,
        prevPrimaryCharacter,
        prevCharacters
      }
    });

    return jsonResponse({
      success: true,
      wallet,
      characters: wallet.characters,
      primaryCharacter: wallet.primaryCharacter
    });
  }

  // POST Batch Award Bones (Raid & Event Multi-Award)
  if (path === 'batch-award' && request.method === 'POST') {
    const { targetIds, amount, reason, eventName } = body;
    if (!Array.isArray(targetIds) || targetIds.length === 0) {
      return jsonResponse({ error: 'targetIds array is required' }, 400);
    }
    const numAmount = Math.max(1, parseInt(amount, 10) || 0);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};

    const awardedNames = [];
    for (const tid of targetIds) {
      const w = state.wallets[tid] || {
        discordId: tid,
        spendableBones: 0,
        boneScore: 0
      };
      w.spendableBones = (w.spendableBones || 0) + numAmount;
      w.boneScore = (w.boneScore || 0) + numAmount;
      w.updatedAt = new Date().toISOString();
      state.wallets[tid] = w;
      awardedNames.push(w.serverNickname || w.globalName || w.username || tid);
    }

    const eventPrefix = eventName ? `[${eventName}] ` : '';
    const fullReason = `${eventPrefix}${reason || 'Raid/Event participation reward'} (${targetIds.length} members awarded)`;

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'BATCH_AWARD',
      officerId,
      officerName,
      targetId: targetIds.slice(0, 5).join(',') + (targetIds.length > 5 ? ` (+${targetIds.length - 5} more)` : ''),
      targetName: `${targetIds.length} Guild Members`,
      amount: numAmount,
      spendableBones: null,
      boneScore: null,
      reason: fullReason,
      undoMeta: {
        kind: 'batch_award',
        targetIds: [...targetIds],
        amount: numAmount
      }
    });

    return jsonResponse({
      success: true,
      awardedCount: targetIds.length,
      amountPerMember: numAmount,
      members: awardedNames
    });
  }

  // POST Sync Roster from Guild Discord Server
  if (path === 'sync-discord-roster' && request.method === 'POST') {
    if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) {
      return jsonResponse({ error: 'Missing Discord Guild ID or Bot Token' }, 500);
    }

    const res = await fetch(`https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members?limit=1000`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!res.ok) {
      return jsonResponse({ error: `Discord API error: ${res.status}` }, 502);
    }
    const rawMembers = await res.json();
    const members = rawMembers.filter(m => !m.user?.bot);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};

    let newlyImported = 0;
    let updatedCount = 0;
    const joinedIds = [];

    for (const m of members) {
      const uid = m.user.id;
      const existing = state.wallets[uid];
      if (existing) {
        existing.username = m.user.username;
        existing.globalName = m.user.global_name || m.user.username;
        existing.serverNickname = m.nick || existing.serverNickname || null;
        existing.avatarHash = m.user.avatar || null;
        existing.roles = m.roles || [];
        updatedCount++;
      } else {
        state.wallets[uid] = {
          discordId: uid,
          username: m.user.username,
          globalName: m.user.global_name || m.user.username,
          serverNickname: m.nick || null,
          avatarHash: m.user.avatar || null,
          roles: m.roles || [],
          spendableBones: 0,
          boneScore: 0,
          characters: [],
          primaryCharacter: null,
          guildNote: '',
          officerHidden: false,
          createdAt: new Date().toISOString()
        };
        newlyImported++;
        joinedIds.push(uid);
      }
    }

    state.updatedAt = new Date().toISOString();

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'ROSTER_DISCORD_SYNC',
      officerId,
      officerName,
      targetId: 'ALL',
      targetName: 'Guild Roster',
      amount: 0,
      spendableBones: null,
      boneScore: null,
      reason: `Synchronized ${members.length} Discord members (${newlyImported} new, ${updatedCount} refreshed)`,
      undoMeta: joinedIds.length > 0 ? { kind: 'roster_sync', joinedIds: joinedIds.slice(0, 100), removedWallets: [] } : undefined
    });

    return jsonResponse({
      success: true,
      totalMembers: members.length,
      importedCount: newlyImported,
      updatedCount
    });
  }

  // GET Discord Guild Channels (Text channels for routing)
  if (path === 'discord/channels' && request.method === 'GET') {
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
      return jsonResponse({ error: 'Missing Discord Bot Token or Guild ID' }, 400);
    }
    try {
      const channels = await getGuildChannels(env.DISCORD_GUILD_ID, env.DISCORD_BOT_TOKEN);
      if (!Array.isArray(channels)) {
        return jsonResponse({ error: 'Failed to fetch Discord channels' }, 500);
      }
      const textChannels = channels
        .filter(c => c.type === 0)
        .sort((a, b) => (a.position || 0) - (b.position || 0))
        .map(c => ({ id: c.id, name: c.name, parentId: c.parent_id }));
      return jsonResponse({ channels: textChannels });
    } catch (err) {
      return jsonResponse({ error: err.message }, 500);
    }
  }

  // POST Update Discord Channel Routing
  if (path === 'discord/channels/update' && request.method === 'POST') {
    const { leaderboardChannelId, bountiesChannelId, shopChannelId, announcementsChannelId } = body;
    const state = await firestore.getBseState();
    state.config = state.config || {};
    state.config.channels = state.config.channels || {};
    state.config.messages = state.config.messages || {};

    const oldChannels = { ...state.config.channels };

    if (leaderboardChannelId !== undefined) {
      if (oldChannels.leaderboardChannelId && oldChannels.leaderboardChannelId !== leaderboardChannelId) {
        delete state.config.messages.leaderboardMessageId;
        delete state.config.standingsMessageId;
      }
      state.config.channels.leaderboardChannelId = leaderboardChannelId;
    }

    if (bountiesChannelId !== undefined) {
      if (oldChannels.bountiesChannelId && oldChannels.bountiesChannelId !== bountiesChannelId) {
        delete state.config.messages.bountiesMessageId;
        delete state.config.bountiesMessageId;
      }
      state.config.channels.bountiesChannelId = bountiesChannelId;
    }

    if (shopChannelId !== undefined) {
      if (oldChannels.shopChannelId && oldChannels.shopChannelId !== shopChannelId) {
        delete state.config.messages.shopMessageId;
        delete state.config.shopMessageId;
      }
      state.config.channels.shopChannelId = shopChannelId;
    }

    if (announcementsChannelId !== undefined) {
      state.config.channels.announcementsChannelId = announcementsChannelId || null;
    }

    await firestore.saveBseState(state);

    // Re-push embeds to the assigned channels
    const ok = await pushStandingsToDiscord(env, firestore, state);

    return jsonResponse({
      success: true,
      channels: state.config.channels,
      messages: state.config.messages,
      syncSuccess: ok !== false
    });
  }

  // POST Push Standings to Discord
  if (path === 'push-discord-standings' && request.method === 'POST') {
    const state = await firestore.getBseState();
    const ok = await pushStandingsToDiscord(env, firestore, state);
    return jsonResponse({ success: ok !== false, message: 'Standings pushed to Discord channels' });
  }

  // POST Create Bounty (with optional Discord Announcement & Guild Scheduled Event)
  if (path === 'bounty/create' && request.method === 'POST') {
    const {
      title,
      rewardBones,
      bountyType,
      description,
      category,
      bonuses,
      announce,
      announceChannelId,
      mentionType,
      eventStartTime,
      eventEndTime,
      eventLocation
    } = body;

    const state = await firestore.getBseState();
    const normalizedType = bountyType === 'tithing' ? 'tithing' : 'fixed';
    const tithingCfg = getTithingConfig(state);
    const parsedReward = parseInt(rewardBones, 10);
    const resolvedReward = normalizedType === 'tithing'
      ? Math.max(0, Number.isFinite(parsedReward) ? parsedReward : tithingCfg.bonesAmount)
      : Math.max(1, Number.isFinite(parsedReward) ? parsedReward : 10);

    const parsedBonuses = Array.isArray(bonuses) ? bonuses.map((b, idx) => ({
      id: b.id || `bonus_${Date.now()}_${idx}`,
      description: String(b.description || '').trim(),
      bonusBones: Math.max(0, parseInt(b.bonusBones, 10) || 0)
    })).filter(b => b.description.length > 0 && b.bonusBones > 0) : [];

    const bounty = {
      id: `bounty_${Date.now()}`,
      title,
      rewardBones: resolvedReward,
      bountyType: normalizedType,
      description: description || '',
      category: category || (normalizedType === 'tithing' ? 'Economy' : 'General'),
      status: 'active',
      bonuses: parsedBonuses,
      createdAt: new Date().toISOString()
    };

    const rewardSummaryText = normalizedType === 'tithing'
      ? `${formatTithingRate(tithingCfg)} (Guild Vault Gold → Bones)`
      : `${bounty.rewardBones} Bones`;

    // If requested, create Discord Guild Scheduled Event & Broadcast Announcement
    if (announce && env.DISCORD_BOT_TOKEN) {
      const now = Date.now();
      let startIso = new Date(now + 60000).toISOString();
      if (eventStartTime) {
        const parsedStart = new Date(eventStartTime).getTime();
        if (!isNaN(parsedStart) && parsedStart > now) {
          startIso = new Date(parsedStart).toISOString();
        }
      }

      let endIso = new Date(new Date(startIso).getTime() + 7 * 86400000).toISOString();
      if (eventEndTime) {
        const parsedEnd = new Date(eventEndTime).getTime();
        if (!isNaN(parsedEnd) && parsedEnd > new Date(startIso).getTime()) {
          endIso = new Date(parsedEnd).toISOString();
        }
      }

      // 1. Create Discord Scheduled Event
      if (env.DISCORD_GUILD_ID) {
        try {
          const bonusDesc = parsedBonuses.length > 0
            ? '\n\nBonus Objectives:\n' + parsedBonuses.map(b => `• ${b.description} (+${b.bonusBones} Bones)`).join('\n')
            : '';
          const eventDesc = `Reward: ${rewardSummaryText}\nCategory: ${bounty.category}\n\n${bounty.description || 'No description'}${bonusDesc}\n\nClaim and submit proof on the Exchange Portal: https://bse.teasy2ez.win`.slice(0, 1000);

          const event = await createDiscordScheduledEvent(env.DISCORD_GUILD_ID, {
            name: `[Bounty] ${bounty.title}`.slice(0, 100),
            description: eventDesc,
            scheduled_start_time: startIso,
            scheduled_end_time: endIso,
            entity_type: 3,
            entity_metadata: { location: (eventLocation || 'Azeroth / Black Sands Exchange').slice(0, 100) }
          }, env.DISCORD_BOT_TOKEN);

          if (event?.id) {
            bounty.discordEventId = event.id;
            bounty.discordEventUrl = `https://discord.com/events/${env.DISCORD_GUILD_ID}/${event.id}`;
          }
        } catch (err) {
          console.error('Failed to create Discord scheduled event for bounty:', err);
        }
      }

      // 2. Broadcast Announcement Message to Channel
      const routing = getChannelRouting(env, state);
      const targetChannel = announceChannelId || routing.announcementsChannelId || routing.leaderboardChannelId;
      if (targetChannel) {
        try {
          let pingPrefix = '';
          let allowedMentions = { parse: [] };
          if (mentionType === 'everyone') {
            pingPrefix = '@everyone ';
            allowedMentions = { parse: ['everyone'] };
          } else if (mentionType === 'here') {
            pingPrefix = '@here ';
            allowedMentions = { parse: ['everyone'] };
          }

          const fields = [
            { name: '🦴 Reward', value: `**${rewardSummaryText}**`, inline: true },
            { name: '📁 Category', value: bounty.category, inline: true }
          ];
          if (bounty.discordEventUrl) {
            fields.push({ name: '📅 Discord Event', value: `[View Guild Event](${bounty.discordEventUrl})`, inline: true });
          }
          if (parsedBonuses.length > 0) {
            fields.push({
              name: '⭐ Optional Bonuses',
              value: parsedBonuses.map(b => `• **${b.description}** (+${b.bonusBones} Bones)`).join('\n'),
              inline: false
            });
          }

          const announceMsg = await sendAnnouncementMessage(targetChannel, {
            content: `${pingPrefix}🚨 **NEW GUILD BOUNTY POSTED!**`,
            embeds: [{
              title: `📜 Bounty: ${bounty.title}`,
              description: bounty.description || 'A new guild bounty has been posted by the Officers. Complete the objectives and claim your Bones!',
              color: Colors.GOLD,
              fields,
              footer: { text: 'Black Sands Exchange • Log in to claim & submit proof' },
              timestamp: new Date().toISOString()
            }],
            components: [{
              type: 1,
              components: [{
                type: 2,
                style: 5,
                label: 'Open Exchange Portal',
                url: 'https://bse.teasy2ez.win'
              }]
            }],
            allowedMentions
          }, env.DISCORD_BOT_TOKEN);

          if (announceMsg?.id) {
            bounty.announcementMessageId = announceMsg.id;
            bounty.announcementChannelId = targetChannel;
          }
        } catch (err) {
          console.error('Failed to broadcast bounty announcement:', err);
        }
      }
    }

    state.bounties = state.bounties || [];
    state.bounties.push(bounty);
    await firestore.saveBseState(state);

    // Auto-sync bounty board in Discord
    try {
      await syncBountiesEmbed(env, firestore, state);
    } catch (err) {
      console.error('Auto-sync bounties embed error:', err);
    }

    return jsonResponse({ success: true, bounty });
  }

  // POST Update Existing Bounty
  if (path === 'bounty/update' && request.method === 'POST') {
    const { bountyId, title, rewardBones, bountyType, description, category, status, bonuses } = body;
    const state = await firestore.getBseState();
    const bounty = (state.bounties || []).find(b => b.id === bountyId);
    if (!bounty) return jsonResponse({ error: 'Bounty not found' }, 404);

    if (title) bounty.title = title;
    if (bountyType === 'tithing' || bountyType === 'fixed') {
      bounty.bountyType = bountyType;
    }
    if (rewardBones !== undefined) {
      const parsedUpd = parseInt(rewardBones, 10);
      if (!Number.isNaN(parsedUpd) && parsedUpd >= 0) {
        bounty.rewardBones = parsedUpd;
      }
    }
    if (description !== undefined) bounty.description = description;
    if (category) bounty.category = category;
    if (status) bounty.status = status;
    if (Array.isArray(bonuses)) {
      bounty.bonuses = bonuses.map((b, idx) => ({
        id: b.id || `bonus_${Date.now()}_${idx}`,
        description: String(b.description || '').trim(),
        bonusBones: Math.max(0, parseInt(b.bonusBones, 10) || 0)
      })).filter(b => b.description.length > 0 && b.bonusBones > 0);
    }
    bounty.updatedAt = new Date().toISOString();

    // If linked to a Discord Scheduled Event, update it in Discord as well
    if (bounty.discordEventId && env.DISCORD_GUILD_ID && env.DISCORD_BOT_TOKEN) {
      try {
        const tithingCfg = getTithingConfig(state);
        const rewardSummaryText = bounty.bountyType === 'tithing'
          ? `${formatTithingRate(tithingCfg)} (Guild Vault Gold → Bones)`
          : `${bounty.rewardBones} Bones`;
        const bonusDesc = Array.isArray(bounty.bonuses) && bounty.bonuses.length > 0
          ? '\n\nBonus Objectives:\n' + bounty.bonuses.map(b => `• ${b.description} (+${b.bonusBones} Bones)`).join('\n')
          : '';
        const eventDesc = `Reward: ${rewardSummaryText}\nCategory: ${bounty.category}\n\n${bounty.description || 'No description'}${bonusDesc}\n\nClaim and submit proof on the Exchange Portal: https://bse.teasy2ez.win`.slice(0, 1000);

        const eventUpdateData = {
          name: `[Bounty] ${bounty.title}`.slice(0, 100),
          description: eventDesc
        };
        if (bounty.status === 'completed') {
          eventUpdateData.status = 3; // COMPLETED
        }
        await updateDiscordScheduledEvent(env.DISCORD_GUILD_ID, bounty.discordEventId, eventUpdateData, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.warn('Could not update Discord scheduled event:', err.message);
      }
    }

    await firestore.saveBseState(state);

    // Auto-sync bounty board
    try {
      await syncBountiesEmbed(env, firestore, state);
    } catch (err) {
      console.error('Auto-sync bounties embed error:', err);
    }

    return jsonResponse({ success: true, bounty });
  }

  // POST Delete Bounty
  if (path === 'bounty/delete' && request.method === 'POST') {
    const { bountyId } = body;
    const state = await firestore.getBseState();
    const bounty = (state.bounties || []).find(b => b.id === bountyId);

    // Clean up Discord Scheduled Event if present
    if (bounty?.discordEventId && env.DISCORD_GUILD_ID && env.DISCORD_BOT_TOKEN) {
      try {
        await deleteDiscordScheduledEvent(env.DISCORD_GUILD_ID, bounty.discordEventId, env.DISCORD_BOT_TOKEN);
      } catch (err) {
        console.warn('Could not delete Discord scheduled event for bounty:', err.message);
      }
    }

    const hasApprovedClaim = Object.values(state.claims || {}).some(c => c.bountyId === bountyId && c.status === 'approved');
    const isRefundableStatus = bounty && ['pending_review', 'active', 'paused'].includes(bounty.status || 'active');
    const refundAmount = bounty ? getBountyEscrowBones(bounty) : 0;
    let refundedBones = 0;

    state.bounties = (state.bounties || []).filter(b => b.id !== bountyId);

    if (bounty?.creatorId && isRefundableStatus && !hasApprovedClaim && state.wallets?.[bounty.creatorId]) {
      const creatorWallet = state.wallets[bounty.creatorId];
      if (refundAmount > 0) {
        creatorWallet.spendableBones = (creatorWallet.spendableBones || 0) + refundAmount;
        creatorWallet.updatedAt = new Date().toISOString();
      }
      refundedBones = refundAmount;
      const bountySnap = compactBountySnapshot(bounty);

      await recordAuditLogAndSync(state, env, firestore, {
        action: 'BOUNTY_ESCROW_REFUND',
        officerId,
        officerName,
        targetId: bounty.creatorId,
        targetName: bounty.creatorNickname || bounty.creatorUsername,
        amount: refundAmount,
        spendableBones: creatorWallet.spendableBones,
        reason: `Cancelled player-sponsored bounty "${bounty.title}" (${refundAmount} escrowed Bones refunded to creator)`,
        undoMeta: {
          kind: 'bounty_escrow_refund',
          mode: 'bounty_delete',
          bountyId: bounty.id,
          targetId: bounty.creatorId,
          deductBones: refundAmount,
          bountySnapshot: bountySnap
        }
      });
    } else {
      await firestore.saveBseState(state);
    }

    // Auto-sync bounty board
    try {
      await syncBountiesEmbed(env, firestore, state);
    } catch (err) {
      console.error('Auto-sync bounties embed error:', err);
    }

    return jsonResponse({ success: true, refundedBones });
  }

  // POST Create Shop Item
  if (path === 'shop/create' && request.method === 'POST') {
    const { title, costBones, description, category, stock, unlimitedStock, fulfillmentNotes } = body;
    const state = await firestore.getBseState();
    const item = {
      id: `shop_${Date.now()}`,
      title,
      costBones: Math.max(1, parseInt(costBones, 10) || 10),
      description: description || '',
      category: category || 'General',
      stock: parseInt(stock, 10) || 10,
      unlimitedStock: Boolean(unlimitedStock),
      fulfillmentNotes: fulfillmentNotes || '',
      enabled: true,
      createdAt: new Date().toISOString()
    };
    state.shop = state.shop || [];
    state.shop.push(item);
    await firestore.saveBseState(state);

    return jsonResponse({ success: true, item });
  }

  // POST Update Shop Item
  if (path === 'shop/update' && request.method === 'POST') {
    const { itemId, title, costBones, description, category, stock, unlimitedStock, fulfillmentNotes, enabled } = body;
    const state = await firestore.getBseState();
    const item = (state.shop || []).find(i => i.id === itemId);
    if (!item) return jsonResponse({ error: 'Item not found' }, 404);

    if (title) item.title = title;
    if (costBones) item.costBones = Math.max(1, parseInt(costBones, 10));
    if (description !== undefined) item.description = description;
    if (category) item.category = category;
    if (stock !== undefined) item.stock = parseInt(stock, 10);
    if (unlimitedStock !== undefined) item.unlimitedStock = Boolean(unlimitedStock);
    if (fulfillmentNotes !== undefined) item.fulfillmentNotes = fulfillmentNotes;
    if (enabled !== undefined) item.enabled = Boolean(enabled);
    item.updatedAt = new Date().toISOString();

    await firestore.saveBseState(state);

    return jsonResponse({ success: true, item });
  }

  // POST Update Officer Site Branding, Themes, Modules, & Ranks
  if (path === 'settings/officer' && request.method === 'POST') {
    const { branding, siteModules, theme, ranks } = body;
    const state = await firestore.getBseState();

    if (branding && typeof branding === 'object') {
      state.branding = { ...(state.branding || {}), ...branding };
    }
    if (siteModules && typeof siteModules === 'object') {
      state.siteModules = { ...(state.siteModules || {}), ...siteModules };
    }
    if (theme && typeof theme === 'object') {
      state.theme = { ...(state.theme || {}), ...theme };
    }
    if (Array.isArray(ranks)) {
      state.ranks = ranks.map((r, idx) => ({
        tier: typeof r.tier === 'number' ? r.tier : idx,
        title: String(r.title || 'Rank'),
        costBones: Math.max(0, parseInt(r.costBones, 10) || 0),
        icon: String(r.icon || ''),
        roleId: String(r.roleId || '')
      }));
    }

    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    await firestore.logAuditEvent({
      action: 'OFFICER_SETTINGS_UPDATE',
      officerId,
      officerName,
      reason: 'Published updated guild branding, themes, modules, or ranks',
      timestamp: new Date().toISOString()
    });

    return jsonResponse({
      success: true,
      branding: state.branding,
      siteModules: state.siteModules,
      theme: state.theme,
      ranks: state.ranks
    });
  }

  // POST Update Leaderboard Default Add/Subtract Bones Settings
  if (path === 'settings/leaderboard-defaults' && request.method === 'POST') {
    const { defaultAwardBones, defaultDeductBones, defaultAwardReason, defaultDeductReason } = body;
    const state = await firestore.getBseState();
    state.config = state.config || {};
    state.config.leaderboardDefaults = state.config.leaderboardDefaults || {};

    if (defaultAwardBones !== undefined) {
      state.config.leaderboardDefaults.defaultAwardBones = Math.max(1, parseInt(defaultAwardBones, 10) || 25);
    }
    if (defaultDeductBones !== undefined) {
      state.config.leaderboardDefaults.defaultDeductBones = Math.max(1, parseInt(defaultDeductBones, 10) || 10);
    }
    if (defaultAwardReason !== undefined) {
      state.config.leaderboardDefaults.defaultAwardReason = String(defaultAwardReason || '').trim() || 'Guild event contribution';
    }
    if (defaultDeductReason !== undefined) {
      state.config.leaderboardDefaults.defaultDeductReason = String(defaultDeductReason || '').trim() || 'Ledger correction';
    }

    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    await firestore.logAuditEvent({
      action: 'OFFICER_SETTINGS_UPDATE',
      officerId,
      officerName,
      reason: `Updated leaderboard default bones: +${state.config.leaderboardDefaults.defaultAwardBones} / -${state.config.leaderboardDefaults.defaultDeductBones}`,
      timestamp: new Date().toISOString()
    });

    return jsonResponse({
      success: true,
      leaderboardDefaults: state.config.leaderboardDefaults
    });
  }

  // POST Update Weekly Bone Cap & Reset Day Settings
  if (path === 'settings/weekly-cap' && request.method === 'POST') {
    const { enabled, cap, resetDay } = body;
    const state = await firestore.getBseState();
    state.config = state.config || {};
    const current = getWeeklyCapConfig(state);

    const nextEnabled = enabled !== undefined ? Boolean(enabled) : current.enabled;
    const parsedCap = cap !== undefined ? parseInt(cap, 10) : current.cap;
    const nextCap = Number.isFinite(parsedCap) && parsedCap >= 1 ? parsedCap : current.cap;
    const parsedDay = resetDay !== undefined ? parseInt(resetDay, 10) : current.resetDay;
    const nextResetDay = Number.isInteger(parsedDay) && parsedDay >= 0 && parsedDay <= 6 ? parsedDay : current.resetDay;

    state.config.weeklyCap = {
      enabled: nextEnabled,
      cap: nextCap,
      resetDay: nextResetDay
    };

    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    const dayLabel = WEEK_DAYS[nextResetDay] || 'Tuesday';
    await firestore.logAuditEvent({
      action: 'OFFICER_SETTINGS_UPDATE',
      officerId,
      officerName,
      reason: nextEnabled
        ? `Updated weekly Bone cap: ${nextCap} Bones/week, resets every ${dayLabel}`
        : `Disabled weekly Bone cap (reset day set to ${dayLabel})`,
      timestamp: new Date().toISOString()
    });

    return jsonResponse({
      success: true,
      weeklyCap: state.config.weeklyCap
    });
  }

  // POST Update Global Guild Tithing Proportionality Ratio (Y Gold = X Bones)
  if (path === 'settings/tithing' && request.method === 'POST') {
    const { goldAmount, bonesAmount, ratioConstant } = body;
    let nextGold = 1;
    let nextBones = 1;

    if (goldAmount !== undefined || bonesAmount !== undefined) {
      const parsedGold = Number(goldAmount);
      const parsedBones = Number(bonesAmount);
      if (!Number.isFinite(parsedGold) || parsedGold <= 0 || !Number.isFinite(parsedBones) || parsedBones <= 0) {
        return jsonResponse({ error: 'Gold (Y) and Bones (X) must both be positive numbers greater than 0.' }, 400);
      }
      nextGold = Number(parsedGold.toFixed(6));
      nextBones = Number(parsedBones.toFixed(6));
    } else if (ratioConstant !== undefined) {
      const parsedK = Number(ratioConstant);
      if (!Number.isFinite(parsedK) || parsedK <= 0) {
        return jsonResponse({ error: 'Proportionality constant (k) must be a positive number greater than 0.' }, 400);
      }
      const derived = deriveTithingPairFromConstant(parsedK);
      nextGold = derived.goldAmount;
      nextBones = derived.bonesAmount;
    } else {
      return jsonResponse({ error: 'Missing tithing ratio parameters.' }, 400);
    }

    const state = await firestore.getBseState();
    state.config = state.config || {};
    state.config.tithing = {
      goldAmount: nextGold,
      bonesAmount: nextBones
    };

    const resolvedTithing = getTithingConfig(state);
    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    await firestore.logAuditEvent({
      action: 'OFFICER_SETTINGS_UPDATE',
      officerId,
      officerName,
      reason: `Updated Guild Tithing exchange rate: ${formatTithingRate(resolvedTithing)} (k = ${formatTithingNumber(resolvedTithing.ratio)})`,
      timestamp: new Date().toISOString()
    });

    try {
      await syncBountiesEmbed(env, firestore, state);
    } catch (err) {
      console.error('Auto-sync bounties embed error after tithing update:', err);
    }

    return jsonResponse({
      success: true,
      tithing: resolvedTithing,
      rateText: formatTithingRate(resolvedTithing)
    });
  }

  // POST Update FAQ Items
  if (path === 'settings/faq' && request.method === 'POST') {
    const { items } = body;
    if (!Array.isArray(items)) {
      return jsonResponse({ error: 'items must be an array' }, 400);
    }

    const state = await firestore.getBseState();
    state.siteModules = state.siteModules || {};
    state.siteModules.faq = state.siteModules.faq || { enabled: true, title: 'How to Spend', order: 4 };
    if (state.siteModules.faq.title === 'Rules & FAQ') {
      state.siteModules.faq.title = 'How to Spend';
    }
    state.siteModules.faq.items = items.map(item => ({
      q: String(item.q || '').trim(),
      a: String(item.a || '').trim()
    })).filter(item => item.q.length > 0);

    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    return jsonResponse({ success: true, faq: state.siteModules.faq });
  }

  // POST Delete Shop Item
  if (path === 'shop/delete' && request.method === 'POST') {
    const { itemId } = body;
    const state = await firestore.getBseState();
    state.shop = (state.shop || []).filter(i => i.id !== itemId);
    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);
    return jsonResponse({ success: true });
  }

  // POST Officer Edit Member Data (Balances, Public Guild Note, Characters)
  if (path === 'member/update' && request.method === 'POST') {
    const { targetId, spendableBones, boneScore, guildNote, characters, primaryCharacter } = body;
    if (!targetId) return jsonResponse({ error: 'Missing targetId' }, 400);

    const state = await firestore.getBseState();
    state.wallets = state.wallets || {};
    const wallet = state.wallets[targetId] || {
      discordId: targetId,
      username: 'Member',
      serverNickname: 'Member',
      spendableBones: 0,
      boneScore: 0
    };

    if (spendableBones !== undefined) wallet.spendableBones = Math.max(0, parseInt(spendableBones, 10) || 0);
    if (boneScore !== undefined) wallet.boneScore = Math.max(0, parseInt(boneScore, 10) || 0);
    if (body.bountiesCompleted !== undefined) wallet.bountiesCompleted = Math.max(0, parseInt(body.bountiesCompleted, 10) || 0);
    if (body.postedBountiesCompleted !== undefined) wallet.postedBountiesCompleted = Math.max(0, parseInt(body.postedBountiesCompleted, 10) || 0);
    if (body.rankTier !== undefined) wallet.rankTier = Math.max(0, parseInt(body.rankTier, 10) || 0);
    if (typeof guildNote === 'string') wallet.guildNote = guildNote.trim();
    if (Array.isArray(characters)) wallet.characters = characters;
    if (primaryCharacter !== undefined) wallet.primaryCharacter = primaryCharacter;
    wallet.updatedAt = new Date().toISOString();
    state.wallets[targetId] = wallet;

    await firestore.saveBseState(state);

    await firestore.logAuditEvent({
      action: 'OFFICER_MEMBER_DATA_EDIT',
      officerId,
      officerName,
      targetId,
      reason: 'Officer updated member profile and ledger in Data Editor',
      timestamp: new Date().toISOString()
    });

    return jsonResponse({ success: true, wallet });
  }

  // POST Delete Member Record from Ledger
  if (path === 'member/delete' && request.method === 'POST') {
    const { targetId, reason } = body;
    if (!targetId) return jsonResponse({ error: 'Missing targetId' }, 400);

    const state = await firestore.getBseState();
    if (state.wallets && state.wallets[targetId]) {
      const oldWallet = state.wallets[targetId];
      const memberName = oldWallet.serverNickname || oldWallet.globalName || oldWallet.username || targetId;
      const spendable = oldWallet.spendableBones || 0;
      const score = oldWallet.boneScore || 0;

      const walletSnap = compactWalletSnapshot(oldWallet);

      delete state.wallets[targetId];
      pruneMissingCraftersFromCraftingState(state);
      state.updatedAt = new Date().toISOString();

      await recordAuditLogAndSync(state, env, firestore, {
        action: 'MEMBER_DELETE',
        officerId,
        officerName,
        targetId,
        targetName: memberName,
        amount: -spendable,
        spendableBones: 0,
        boneScore: 0,
        reason: reason ? `${reason} (Purged: ${spendable} Bones, ${score} Pts)` : `Purged from roster with ${spendable} Bones and ${score} Career Pts`,
        undoMeta: {
          kind: 'member_delete',
          targetId,
          walletSnapshot: walletSnap
        }
      });
    }

    return jsonResponse({ success: true });
  }

  // POST Delete Bounty Claim Record
  if (path === 'claim/delete' && request.method === 'POST') {
    const { claimId } = body;
    const state = await firestore.getBseState();
    if (state.claims && state.claims[claimId]) {
      delete state.claims[claimId];
      state.updatedAt = new Date().toISOString();
      await firestore.saveBseState(state);
    }
    return jsonResponse({ success: true });
  }

  // POST Delete Delivery Order Record
  if (path === 'deliver/delete' && request.method === 'POST') {
    const { orderId } = body;
    const state = await firestore.getBseState();
    if (state.deliveries && state.deliveries[orderId]) {
      delete state.deliveries[orderId];
      state.updatedAt = new Date().toISOString();
      await firestore.saveBseState(state);
    }
    return jsonResponse({ success: true });
  }

  // POST Update Announcement Banner
  if (path === 'settings/announcement' && request.method === 'POST') {
    const { enabled, text, type } = body;
    const state = await firestore.getBseState();
    state.branding = state.branding || {};
    state.branding.announcement = {
      enabled: Boolean(enabled),
      text: String(text || '').trim(),
      type: String(type || 'gold').trim()
    };
    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);
    return jsonResponse({ success: true, announcement: state.branding.announcement });
  }

  // =========================================================================
  // OFFICER DATA BACKUPS & 1-CLICK RESTORE ENDPOINTS
  // =========================================================================
  if (path === 'backups' && request.method === 'GET') {
    const backups = await listCloudBackups(firestore, { limit: 40 });
    return jsonResponse({ backups });
  }

  if (path === 'backups/create' && request.method === 'POST') {
    const state = await firestore.getBseState();
    const label = String(body.label || '').trim();
    const backup = await createCloudBackup(firestore, state, {
      kind: 'manual',
      label: label || `Manual Snapshot by ${officerName}`,
      createdBy: officerName
    });
    await firestore.logAuditEvent({
      action: 'DATA_BACKUP_CREATED',
      officerId,
      officerName,
      reason: `Created manual cloud snapshot "${backup.label}" (${backup.id})`,
      timestamp: new Date().toISOString()
    }).catch(() => {});
    return jsonResponse({ success: true, backup });
  }

  if (path === 'backups/download' && request.method === 'GET') {
    const backupId = (url.searchParams.get('id') || '').trim();
    let envelope = null;
    if (backupId) {
      envelope = await getCloudBackupEnvelope(firestore, backupId);
      if (!envelope) {
        return jsonResponse({ error: `Backup "${backupId}" not found` }, 404);
      }
    } else {
      const state = await firestore.getBseState();
      envelope = buildBackupEnvelope(state, {
        createdBy: officerName,
        label: 'Live State JSON Export'
      });
    }
    const dateStamp = String(envelope.createdAt || new Date().toISOString()).slice(0, 10);
    const safeFileTag = backupId ? backupId.replace(/[^a-zA-Z0-9_-]/g, '_') : dateStamp;
    const headers = new Headers();
    headers.set('Content-Disposition', `attachment; filename="bse_backup_${safeFileTag}.json"`);
    return jsonResponse(envelope, 200, headers);
  }

  if (path === 'backups/restore' && request.method === 'POST') {
    try {
      const result = await restoreBseStateFromBackup({
        firestore,
        backupId: body.backupId || null,
        backupData: body.backupData !== undefined ? body.backupData : null,
        officerId,
        officerName,
        reason: String(body.reason || '').trim()
      });

      const syncTask = pushStandingsToDiscord(env, firestore, result.state).catch(err => {
        console.error('Post-restore Discord standings sync warning:', err);
      });
      if (ctx?.waitUntil) {
        ctx.waitUntil(syncTask);
      } else {
        await syncTask;
      }

      return jsonResponse({
        success: true,
        restoredFrom: result.restoredFrom,
        safetyBackup: result.safetyBackup,
        stats: result.stats
      });
    } catch (err) {
      const status = Number(err?.status) || 500;
      return jsonResponse({ error: err.message || 'Restore failed' }, status >= 400 && status < 600 ? status : 500);
    }
  }

  if (path === 'backups/delete' && request.method === 'POST') {
    const backupId = String(body.backupId || '').trim();
    if (!backupId) {
      return jsonResponse({ error: 'backupId is required' }, 400);
    }
    const deleted = await deleteCloudBackup(firestore, backupId);
    return jsonResponse({ success: true, deleted, backupId });
  }

  // POST Raw Central State Direct Override (Full Master Data Control)
  if (path === 'state/raw' && request.method === 'POST') {
    const { rawState } = body;
    if (!rawState || typeof rawState !== 'object') {
      return jsonResponse({ error: 'rawState must be a valid JSON object' }, 400);
    }

    // Automatically capture a pre-restore safety snapshot before overwriting live state
    try {
      const currentLiveState = await firestore.getBseState();
      await createCloudBackup(firestore, currentLiveState, {
        id: `pre_restore_${Date.now()}`,
        kind: 'pre_restore',
        label: `Pre-Raw-Override Safety Backup (${officerName})`,
        createdBy: officerName
      });
    } catch (err) {
      console.warn('Pre-raw-override backup warning:', err.message);
    }

    // Ensure core keys exist
    rawState.wallets = rawState.wallets || {};
    rawState.bounties = Array.isArray(rawState.bounties) ? rawState.bounties : [];
    rawState.shop = Array.isArray(rawState.shop) ? rawState.shop : [];
    rawState.claims = rawState.claims || {};
    rawState.deliveries = rawState.deliveries || {};
    rawState.updatedAt = new Date().toISOString();

    await firestore.saveBseState(rawState);

    await firestore.logAuditEvent({
      action: 'OFFICER_RAW_STATE_APPLIED',
      officerId,
      officerName,
      reason: 'Officer published full raw database state',
      timestamp: new Date().toISOString()
    });

    return jsonResponse({ success: true, state: rawState });
  }

  // GET Available Forever Rulesets (Officer Diagnostic)
  if (path === 'armory/rulesets' && request.method === 'GET') {
    if (!isBlizzardConfigured(env)) {
      return jsonResponse({
        configured: false,
        rulesets: [
          { id: 1, name: 'PvP' },
          { id: 2, name: 'Normal' },
          { id: 3, name: 'Roleplay' },
          { id: 15, name: 'Roleplay PvP' }
        ]
      });
    }
    try {
      const data = await fetchForeverRulesets(env);
      return jsonResponse({ configured: true, ...data });
    } catch (err) {
      return jsonResponse({ error: err.message || 'Failed to query rulesets' }, err.status || 502);
    }
  }

  // POST Save Forever Armory Settings (Guild Slug, Ruleset, Auto-sync)
  if (path === 'armory/config' && request.method === 'POST') {
    const state = await firestore.getBseState();
    state.config = state.config || {};
    const prevCfg = resolveArmoryConfig(state);
    const nextCfg = {
      ...prevCfg,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : prevCfg.enabled,
      guildSlug: body.guildSlug !== undefined
        ? (normalizeGuildSlug(body.guildSlug) || DEFAULT_ARMORY_CONFIG.guildSlug)
        : prevCfg.guildSlug,
      guildRulesetId: body.guildRulesetId !== undefined
        ? (Number(body.guildRulesetId) || 1)
        : prevCfg.guildRulesetId,
      autoSyncGuildRoster: body.autoSyncGuildRoster !== undefined
        ? Boolean(body.autoSyncGuildRoster)
        : prevCfg.autoSyncGuildRoster
    };
    delete nextCfg.defaultAuctionHouseId;

    state.config.armory = nextCfg;
    state.updatedAt = new Date().toISOString();
    await firestore.saveBseState(state);

    await firestore.logAuditEvent({
      action: 'OFFICER_SETTINGS_UPDATE',
      officerId,
      officerName,
      reason: `Updated WoW: Forever Armory config (Guild: ${nextCfg.guildSlug}, Ruleset: ${nextCfg.guildRulesetId})`,
      timestamp: new Date().toISOString()
    });

    return jsonResponse({ success: true, armory: nextCfg });
  }

  // POST Force Sync WoW: Forever In-Game Guild Roster
  if (path === 'armory/sync-roster' && request.method === 'POST') {
    try {
      const state = await firestore.getBseState();
      const targetSlug = normalizeGuildSlug(body.guildSlug || '') || resolveArmoryConfig(state).guildSlug;
      const roster = await getOrSyncGuildRoster({
        guildSlug: targetSlug,
        forceRefresh: true,
        env,
        firestore,
        state
      });
      await firestore.logAuditEvent({
        action: 'ARMORY_ROSTER_SYNC',
        officerId,
        officerName,
        reason: `Synced WoW: Forever guild roster for "${targetSlug}" (${roster.memberCount || 0} characters)`,
        timestamp: new Date().toISOString()
      });
      return jsonResponse({ success: true, roster });
    } catch (err) {
      return jsonResponse({ error: err.message || 'Armory roster sync failed' }, err.status || 502);
    }
  }

  // POST Auto-Match Forever Guild Roster Characters -> Discord Member Wallets
  if (path === 'armory/auto-match' && request.method === 'POST') {
    try {
      const state = await firestore.getBseState();
      const targetSlug = normalizeGuildSlug(body.guildSlug || '') || resolveArmoryConfig(state).guildSlug;
      const result = await autoMatchGuildRosterToWallets({
        guildSlug: targetSlug,
        env,
        firestore,
        state
      });
      if (result.matchedCount > 0) {
        await firestore.logAuditEvent({
          action: 'ARMORY_WALLET_MATCH',
          officerId,
          officerName,
          reason: `Auto-matched ${result.matchedCount} Forever characters to Discord wallets for "${targetSlug}"`,
          timestamp: new Date().toISOString()
        });
      }
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Auto-match failed' }, err.status || 502);
    }
  }

  return jsonResponse({ error: 'Endpoint not found' }, 404);
}

/**
 * Handle sync-standings triggered from Web Officer Panel
 */
/**
 * Fetch all non-bot members from a Discord guild (with pagination)
 */
async function fetchAllGuildMembers(guildId, botToken) {
  const allMembers = [];
  let after = null;

  while (true) {
    const qs = after ? `?limit=1000&after=${after}` : '?limit=1000';
    const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members${qs}`, {
      headers: { Authorization: `Bot ${botToken}` }
    });
    if (!res.ok) {
      throw new Error(`Discord API error: ${res.status}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;

    allMembers.push(...batch);
    if (batch.length < 1000) break;

    const lastId = batch[batch.length - 1]?.user?.id;
    if (!lastId || lastId === after) break;
    after = lastId;
  }

  return allMembers.filter(m => !m.user?.bot);
}

/**
 * Sync guild roster from Discord: import new members, update profiles/roles, and remove members who left
 */
function applyDiscordMembersDiff(targetState, members, nowIso) {
  targetState.wallets = targetState.wallets || {};
  const discordMemberIds = new Set();

  let newlyImported = 0;
  let updatedCount = 0;
  let removedCount = 0;
  const joinedNames = [];
  const leftNames = [];
  const joinedIds = [];
  const removedWallets = [];

  for (const m of members) {
    const uid = m.user?.id;
    if (!uid) continue;
    discordMemberIds.add(uid);

    const nextUsername = m.user.username;
    const nextGlobalName = m.user.global_name || m.user.username;
    const nextServerNickname = m.nick || null;
    const nextAvatarHash = m.user.avatar || null;
    const nextRoles = Array.isArray(m.roles) ? m.roles : [];

    const existing = targetState.wallets[uid];
    if (existing) {
      const rolesChanged =
        (existing.roles || []).length !== nextRoles.length ||
        nextRoles.some((r, idx) => (existing.roles || [])[idx] !== r);

      const profileChanged =
        existing.username !== nextUsername ||
        existing.globalName !== nextGlobalName ||
        (existing.serverNickname || null) !== nextServerNickname ||
        (existing.avatarHash || null) !== nextAvatarHash ||
        rolesChanged;

      if (profileChanged) {
        existing.username = nextUsername;
        existing.globalName = nextGlobalName;
        existing.serverNickname = nextServerNickname;
        existing.avatarHash = nextAvatarHash;
        existing.roles = nextRoles;
        existing.updatedAt = nowIso;
        updatedCount++;
      }
    } else {
      targetState.wallets[uid] = {
        discordId: uid,
        username: nextUsername,
        globalName: nextGlobalName,
        serverNickname: nextServerNickname,
        avatarHash: nextAvatarHash,
        roles: nextRoles,
        spendableBones: 0,
        boneScore: 0,
        characters: [],
        primaryCharacter: null,
        guildNote: '',
        officerHidden: false,
        createdAt: nowIso
      };
      newlyImported++;
      joinedIds.push(uid);
      joinedNames.push(nextServerNickname || nextGlobalName || nextUsername || uid);
    }
  }

  for (const [uid, wallet] of Object.entries(targetState.wallets)) {
    if (!discordMemberIds.has(uid)) {
      const displayName = wallet.serverNickname || wallet.globalName || wallet.username || uid;
      const spendable = wallet.spendableBones || 0;
      const score = wallet.boneScore || 0;
      if (removedWallets.length < 40) {
        removedWallets.push(compactWalletSnapshot(wallet));
      }
      delete targetState.wallets[uid];
      removedCount++;
      leftNames.push(spendable || score ? `${displayName} (${spendable} Bones, ${score} Pts)` : displayName);
    }
  }

  if (removedCount > 0) {
    pruneMissingCraftersFromCraftingState(targetState);
  }

  return {
    newlyImported,
    updatedCount,
    removedCount,
    joinedNames,
    leftNames,
    joinedIds,
    removedWallets,
    rosterChanged: newlyImported > 0 || removedCount > 0,
    anyDataChanged: newlyImported > 0 || removedCount > 0 || updatedCount > 0
  };
}

async function syncDiscordRoster(env, firestore, options = {}) {
  if (!env.DISCORD_GUILD_ID || !env.DISCORD_BOT_TOKEN) {
    return { success: false, skipped: true, reason: 'Missing Discord Guild ID or Bot Token' };
  }

  const members = await fetchAllGuildMembers(env.DISCORD_GUILD_ID, env.DISCORD_BOT_TOKEN);
  if (!members.length) {
    throw new Error('Discord returned 0 guild members; aborting sync to protect roster');
  }

  const nowIso = new Date().toISOString();

  // If a pre-read state was supplied (e.g. from scheduled cron), dry-check first to avoid
  // extra reads/writes when nothing changed, and re-read fresh state before writing if
  // changes occurred while Discord's HTTP call was in flight (preventing stale config overwrites).
  let state = options.state ? structuredClone(options.state) : await firestore.getBseState();
  let diff = applyDiscordMembersDiff(state, members, nowIso);

  if (!options.manual && !diff.anyDataChanged) {
    if (options.state) {
      options.state.lastRosterSyncAt = nowIso;
    }
    return {
      success: true,
      skippedWrite: true,
      totalMembers: members.length,
      importedCount: 0,
      removedCount: 0,
      updatedCount: 0
    };
  }

  if (options.state) {
    state = await firestore.getBseState();
    diff = applyDiscordMembersDiff(state, members, nowIso);
  }

  const {
    newlyImported,
    updatedCount,
    removedCount,
    joinedNames,
    leftNames,
    joinedIds,
    removedWallets,
    rosterChanged,
    anyDataChanged
  } = diff;

  state.lastRosterSyncAt = nowIso;
  const rosterUndoMeta = rosterChanged
    ? { kind: 'roster_sync', joinedIds: joinedIds.slice(0, 100), removedWallets }
    : undefined;

  if (options.manual) {
    state.updatedAt = nowIso;
    await recordAuditLogAndSync(state, env, firestore, {
      action: 'ROSTER_DISCORD_SYNC',
      officerId: options.officerId || null,
      officerName: options.officerName || 'Officer',
      targetId: 'ALL',
      targetName: 'Guild Roster',
      amount: 0,
      spendableBones: null,
      boneScore: null,
      reason: `Synchronized ${members.length} Discord members (${newlyImported} joined, ${removedCount} removed, ${updatedCount} refreshed)`,
      undoMeta: rosterUndoMeta
    });
  } else if (rosterChanged) {
    state.updatedAt = nowIso;
    const parts = [];
    if (newlyImported > 0) {
      const preview = joinedNames.slice(0, 5).join(', ') + (joinedNames.length > 5 ? ', ...' : '');
      parts.push(`${newlyImported} joined (${preview})`);
    }
    if (removedCount > 0) {
      const preview = leftNames.slice(0, 5).join(', ') + (leftNames.length > 5 ? ', ...' : '');
      parts.push(`${removedCount} left (${preview})`);
    }
    if (updatedCount > 0) {
      parts.push(`${updatedCount} refreshed`);
    }

    await recordAuditLogAndSync(state, env, firestore, {
      action: 'ROSTER_AUTO_SYNC',
      officerId: null,
      officerName: 'System',
      targetId: 'ALL',
      targetName: 'Guild Roster',
      amount: 0,
      spendableBones: null,
      boneScore: null,
      reason: `Auto-synced Discord roster: ${parts.join(', ')}`,
      undoMeta: rosterUndoMeta
    });
  } else if (anyDataChanged) {
    state.updatedAt = nowIso;
    await firestore.saveBseState(state);
  }

  if (options.state && typeof options.state === 'object') {
    Object.assign(options.state, state);
  }

  return {
    success: true,
    totalMembers: members.length,
    importedCount: newlyImported,
    removedCount,
    updatedCount
  };
}

async function handleSyncStandingsApi(request, env, firestore) {
  const session = await getSessionFromRequest(request, env);
  if (!session?.isOfficer) {
    return jsonResponse({ error: 'Forbidden: Officer role required' }, 403);
  }

  if (!env.DISCORD_STANDINGS_CHANNEL_ID || !env.DISCORD_BOT_TOKEN) {
    return jsonResponse({ error: 'Standings channel or Bot token not configured' }, 400);
  }

  const state = await firestore.getBseState();
  const ok = await pushStandingsToDiscord(env, firestore, state);
  if (ok === false) {
    return jsonResponse({ error: 'Failed to push standings to Discord channel' }, 500);
  }

  return jsonResponse({ success: true, message: 'Standings embeds refreshed in designated Discord channels' });
}

/**
 * Session Token Signing & Verification (HMAC SHA-256 with module-scoped CryptoKey cache)
 */
async function getHmacSessionKey(secret) {
  let key = hmacSessionKeyCache.get(secret);
  if (key) return key;

  const enc = new TextEncoder();
  key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
  if (hmacSessionKeyCache.size > 8) {
    hmacSessionKeyCache.clear();
  }
  hmacSessionKeyCache.set(secret, key);
  return key;
}

async function signSessionToken(payload, secret) {
  const enc = new TextEncoder();
  const data = JSON.stringify(payload);
  const b64Data = Buffer.from(data).toString('base64url');
  const key = await getHmacSessionKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(b64Data));
  const b64Sig = Buffer.from(sig).toString('base64url');
  return `${b64Data}.${b64Sig}`;
}

async function verifySessionToken(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [b64Data, b64Sig] = token.split('.');
  try {
    const enc = new TextEncoder();
    const key = await getHmacSessionKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      Buffer.from(b64Sig, 'base64url'),
      enc.encode(b64Data)
    );
    if (!valid) return null;
    const payload = JSON.parse(Buffer.from(b64Data, 'base64url').toString('utf8'));
    // Check 7-day expiration
    if (Date.now() - payload.issuedAt > 7 * 86400 * 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

async function getSessionFromRequest(request, env) {
  // Injected by demo/worker.js, never by a request header or a production flag.
  if (env.LOCAL_DEMO) return env.LOCAL_DEMO.user;
  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader.match(/bse_session=([^;]+)/);
  if (!match) return null;
  return verifySessionToken(match[1], env.SESSION_SECRET || 'bse_secret_key');
}

/**
 * JSON Response Helper with CORS
 */
function jsonResponse(data, status = 200, customHeaders = new Headers()) {
  customHeaders.set('Content-Type', 'application/json');
  if (!customHeaders.has('Cache-Control')) {
    customHeaders.set('Cache-Control', 'no-store');
  }
  customHeaders.set('Access-Control-Allow-Origin', '*');
  customHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  customHeaders.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  return new Response(JSON.stringify(data), { status, headers: customHeaders });
}

function handleCors() {
  const headers = new Headers();
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  return new Response(null, { status: 204, headers });
}
