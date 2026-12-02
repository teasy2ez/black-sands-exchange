/**
 * Black Sands Exchange (BSE) - Full Modular Application Client
 */

// Application State
const SMART_POLL_INTERVAL_MS = 25000;
const FOCUS_REFRESH_DEBOUNCE_MS = 5000;

const state = {
  user: null,
  bseState: null,
  lastStateVersion: null,
  lastPollAtMs: 0,
  activeTab: 'leaderboard',
  lastMemberTab: 'leaderboard',
  officerMode: false,
  activeOfficerSubtab: 'claims',
  selectedBountyForClaim: null,
  selectedItemForBuy: null,
  inspectedMemberId: null,
  userCharacters: [],
  pollTimer: null,
  // Per-section dirty flags for Officer settings cards & interactive queues
  dirtySettings: {},
  claimBonusOverrides: {},
  // Draft rank and FAQ builders for live officer editing
  draftRanks: [],
  draftFaq: [],
  officerLeaderboardFilter: 'active',
  officerRosterSearch: '',
  pendingRestoreFileData: null,
  tithingDraftDirty: false,
  // Member UI filters & pagination
  ledgerRoleFilter: 'all',
  ledgerClassFilter: 'all',
  ledgerPage: 1,
  ledgerPageSize: 20,
  ledgerShowAll: false,
  bountyCategoryFilter: 'all',
  bountySearchQuery: '',
  auditSearchQuery: '',
  onboardingDismissed: false
};

function setSettingsDirty(section, isDirty = true) {
  if (!section) return;
  const flag = Boolean(isDirty);
  state.dirtySettings[section] = flag;
  if (section === 'tithing') {
    state.tithingDraftDirty = flag;
  }
  document.querySelectorAll(`[data-dirty-section="${section}"]`).forEach(el => {
    el.classList.toggle('is-dirty', flag);
  });
}

function isSettingsDirty(section) {
  if (section === 'tithing') {
    return Boolean(state.dirtySettings.tithing || state.tithingDraftDirty);
  }
  return Boolean(state.dirtySettings[section]);
}

try {
  state.onboardingDismissed = sessionStorage.getItem('bse_onboarding_dismissed') === '1';
} catch (_) {
  state.onboardingDismissed = false;
}

// Helper: Safely generate Discord CDN avatar URLs with power-of-2 sizes and fallback
function getDiscordAvatarUrl(discordId, avatarHash, size = 128) {
  const validSize = [16, 32, 64, 128, 256, 512].includes(size) ? size : 128;
  if (avatarHash) {
    return `https://cdn.discordapp.com/avatars/${discordId}/${avatarHash}.png?size=${validSize}`;
  }
  if (discordId) {
    try {
      const idx = Number((BigInt(discordId) >> 22n) % 6n);
      return `https://cdn.discordapp.com/embed/avatars/${Math.max(0, idx)}.png`;
    } catch (_) {}
  }
  return 'assets/favicon.svg';
}

// DOM Elements
const authContainer = document.getElementById('authContainer');
const discordLoginBtn = document.getElementById('discordLoginBtn');
const userProfileBadge = document.getElementById('userProfileBadge');
const headerAvatar = document.getElementById('headerAvatar');
const headerDisplayName = document.getElementById('headerDisplayName');
const headerRoleBadge = document.getElementById('headerRoleBadge');
const logoutBtn = document.getElementById('logoutBtn');
const officerModeToggle = document.getElementById('officerModeToggle');
const officerToggleBadge = document.getElementById('officerToggleBadge');

const announcementBanner = document.getElementById('announcementBanner');
const announcementIcon = document.getElementById('announcementIcon');
const announcementText = document.getElementById('announcementText');

const brandLogo = document.getElementById('brandLogo');
const brandGuildName = document.getElementById('brandGuildName');
const brandTagline = document.getElementById('brandTagline');
const pageTitle = document.getElementById('pageTitle');
const pageFavicon = document.getElementById('pageFavicon');

const walletGuestState = document.getElementById('walletGuestState');
const walletAuthState = document.getElementById('walletAuthState');
const guestOnboardingHero = document.getElementById('guestOnboardingHero');

const walletAvatar = document.getElementById('walletAvatar');
const walletName = document.getElementById('walletName');
const walletHandle = document.getElementById('walletHandle');
const walletSpendable = document.getElementById('walletSpendable');
const walletScore = document.getElementById('walletScore');
const walletRankTitle = document.getElementById('walletRankTitle');
const nextRankTitle = document.getElementById('nextRankTitle');
const rankProgressText = document.getElementById('rankProgressText');
const rankProgressBar = document.getElementById('rankProgressBar');
const btnPromoteRank = document.getElementById('btnPromoteRank');

const walletCharContainer = document.getElementById('walletCharContainer');
const walletPrimaryCharName = document.getElementById('walletPrimaryCharName');
const btnOpenCharModal = document.getElementById('btnOpenCharModal');

const labelSpendableCurrency = document.getElementById('labelSpendableCurrency');
const labelCareerScore = document.getElementById('labelCareerScore');
const thSpendable = document.getElementById('thSpendable');
const thScore = document.getElementById('thScore');

const tabNavLeaderboard = document.getElementById('tabNavLeaderboard');
const tabNavBounties = document.getElementById('tabNavBounties');
const tabNavShop = document.getElementById('tabNavShop');
const tabNavFaq = document.getElementById('tabNavFaq');
const tabHistory = document.getElementById('tabHistory');
const subtabClaimCount = document.getElementById('subtabClaimCount');
const subtabDeliveryCount = document.getElementById('subtabDeliveryCount');
const subtabBountyReqCount = document.getElementById('subtabBountyReqCount');

const leaderboardTbody = document.getElementById('leaderboardTbody');
const mobileLeaderboardList = document.getElementById('mobileLeaderboardList');
const searchLeaderboard = document.getElementById('searchLeaderboard');

const memberHistoryTbody = document.getElementById('memberHistoryTbody');
const mobileHistoryList = document.getElementById('mobileHistoryList');

const bountiesGrid = document.getElementById('bountiesGrid');
const shopGrid = document.getElementById('shopGrid');
const faqAccordionContainer = document.getElementById('faqAccordionContainer');

// Mobile Bottom Nav elements
const mobileBottomNav = document.getElementById('mobileBottomNav');
const mobileTabHistory = document.getElementById('mobileTabHistory');

// Officer views
const pendingClaimsList = document.getElementById('pendingClaimsList');
const pendingDeliveriesList = document.getElementById('pendingDeliveriesList');
const officerBountiesList = document.getElementById('officerBountiesList');
const officerShopList = document.getElementById('officerShopList');
const auditTrailTbody = document.getElementById('auditTrailTbody');
const ranksBuilderContainer = document.getElementById('ranksBuilderContainer');
// Data Editor elements
const dataEditorAnnounceEnabled = document.getElementById('dataEditorAnnounceEnabled');
const dataEditorAnnounceText = document.getElementById('dataEditorAnnounceText');
const dataEditorAnnounceType = document.getElementById('dataEditorAnnounceType');

// Officer Roster Filter Elements (inside Officer Hall #subview-roster)
const btnFilterActive = document.getElementById('btnFilterActive');
const btnFilterZero = document.getElementById('btnFilterZero');
const btnFilterHidden = document.getElementById('btnFilterHidden');
const btnFilterAll = document.getElementById('btnFilterAll');
const cntActive = document.getElementById('cntActive');
const cntZero = document.getElementById('cntZero');
const cntHidden = document.getElementById('cntHidden');
const cntAll = document.getElementById('cntAll');

// Officer Hall Header Workflow Buttons
const btnSyncDiscordRoster = document.getElementById('btnSyncDiscordRoster');
const btnOpenRaidAwardModal = document.getElementById('btnOpenRaidAwardModal');
const btnExportLedgerCsv = document.getElementById('btnExportLedgerCsv');
const btnSyncDiscordStandings = document.getElementById('btnSyncDiscordStandings');

// Raid Multi-Award Modal elements
const modalRaidAward = document.getElementById('modalRaidAward');
const raidAwardMemberList = document.getElementById('raidAwardMemberList');
const batchAwardAmount = document.getElementById('batchAwardAmount');
const batchEventName = document.getElementById('batchEventName');
const batchAwardReason = document.getElementById('batchAwardReason');
const btnSelectAllRaid = document.getElementById('btnSelectAllRaid');
const btnDeselectAllRaid = document.getElementById('btnDeselectAllRaid');
const filterRaidMembers = document.getElementById('filterRaidMembers');
const raidAwardSummary = document.getElementById('raidAwardSummary');
const btnExecuteBatchAward = document.getElementById('btnExecuteBatchAward');

// Inspector officer hide checkbox
const inspectorOfficerHidden = document.getElementById('inspectorOfficerHidden');

function syncOfficerModeUi() {
  const isOfficer = Boolean(state.user?.isOfficer);
  const active = Boolean(isOfficer && state.officerMode);
  if (officerModeToggle) {
    officerModeToggle.style.display = isOfficer ? 'inline-flex' : 'none';
    officerModeToggle.classList.toggle('is-active', active);
    officerModeToggle.setAttribute('aria-checked', active ? 'true' : 'false');
  }
  if (headerRoleBadge && state.user?.authenticated) {
    headerRoleBadge.textContent = active ? 'Officer Mode' : 'Guild Member';
    headerRoleBadge.style.color = active ? 'var(--gold-300)' : '';
  }
}

function toggleOfficerMode(forceState) {
  if (!state.user?.isOfficer) return;
  const next = typeof forceState === 'boolean' ? forceState : !state.officerMode;
  state.officerMode = next;
  syncOfficerModeUi();

  if (next) {
    if (state.activeTab && state.activeTab !== 'officer') {
      state.lastMemberTab = state.activeTab;
    }
    switchTab('officer');

    const pendingClaims = Object.values(state.bseState?.claims || {}).filter(c => c.status === 'pending').length;
    const pendingBounties = (state.bseState?.bounties || []).filter(b => b.status === 'pending_review').length;
    if (pendingClaims > 0) {
      switchOfficerSubtab('claims');
    } else if (pendingBounties > 0) {
      switchOfficerSubtab('manage-bounties');
    }
  } else {
    const returnTab = (state.lastMemberTab && state.lastMemberTab !== 'officer')
      ? state.lastMemberTab
      : 'leaderboard';
    switchTab(returnTab);
  }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
  setupNavigation();
  setupOfficerSubtabs();
  setupModals();
  setupOnboardingAndGuide();
  setupLedgerControls();
  setupBountyBoardControls();
  setupCharacterManagement();
  setupHistory();
  setupOfficerTools();
  setupOfficerLeaderboardFilters();
  setupRaidMultiAward();
  setupDataEditor();
  setupTithingSettingsControls();
  setupCreateBountyFormControls();
  setupDiscordChannelsManager();
  setupBackupsManager();

  officerModeToggle?.addEventListener('click', () => {
    toggleOfficerMode();
  });

  window.BSEArmory?.init?.({
    getState: () => state,
    showToast,
    refreshBseState,
    getDiscordAvatarUrl,
    resolveRankTitle,
    resolveClientMemberWeeklyStatus,
    openCharacterModal,
    addUnverifiedCharacter: () => forceAddDraftCharacterFn?.(),
    setSettingsDirty,
    isSettingsDirty
  });

  // Concurrently fetch auth session and central BSE state
  await Promise.allSettled([checkAuthSession(), refreshBseState({ initial: true })]);

  // Ensure leaderboard renders immediately
  renderLeaderboard();
  renderFaqRankCostGrid();
  updateFaqSpendActions();

  // Smart adaptive polling: 25s while visible, paused when hidden, instant on tab focus
  startSmartStatePolling();
});

function startSmartStatePolling() {
  const stopPollingTimer = () => {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  };

  const ensurePollingTimer = () => {
    if (document.visibilityState === 'hidden') {
      stopPollingTimer();
      return;
    }
    if (!state.pollTimer) {
      state.pollTimer = setInterval(() => {
        if (document.visibilityState === 'hidden') {
          stopPollingTimer();
          return;
        }
        refreshBseState({ background: true });
      }, SMART_POLL_INTERVAL_MS);
    }
  };

  const onTabBecameActive = () => {
    if (document.visibilityState === 'hidden') return;
    ensurePollingTimer();
    if (Date.now() - state.lastPollAtMs >= FOCUS_REFRESH_DEBOUNCE_MS) {
      refreshBseState({ background: true });
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopPollingTimer();
    } else {
      onTabBecameActive();
    }
  });

  window.addEventListener('focus', onTabBecameActive);
  ensurePollingTimer();
}

/**
 * Check Discord OAuth Session
 */
async function checkAuthSession() {
  try {
    const res = await fetch('/api/auth/discord/me');
    const data = await res.json();
    if (data.authenticated && data.user) {
      state.user = {
        ...data.user,
        characters: (data.user.characters || []).map(c => ({ ...c })),
        authenticated: true
      };
      if (!document.getElementById('modalCharacters')?.classList.contains('active')) {
        state.userCharacters = (state.user.characters || []).map(c => ({ ...c }));
      }
      renderAuthenticatedUser(state.user);
      if (state.bseState) {
        syncAuthenticatedWalletFromBseState(state.bseState);
        renderBseDependentViews();
      }
    } else {
      renderUnauthenticatedUser();
    }
  } catch (err) {
    console.warn('Session check failed:', err);
    renderUnauthenticatedUser();
  }
}

function renderAuthenticatedUser(user) {
  if (discordLoginBtn) discordLoginBtn.style.display = 'none';
  if (userProfileBadge) userProfileBadge.style.display = 'flex';
  if (walletGuestState) walletGuestState.style.display = 'none';
  if (walletAuthState) walletAuthState.style.display = '';
  if (guestOnboardingHero) guestOnboardingHero.style.display = 'none';

  const avatarUrl = getDiscordAvatarUrl(user.id, user.avatar, 64);

  headerAvatar.src = avatarUrl;
  headerAvatar.onerror = () => { headerAvatar.src = 'assets/favicon.svg'; };
  headerDisplayName.textContent = user.serverNickname || user.globalName || user.username;

  walletAvatar.src = avatarUrl;
  walletAvatar.onerror = () => { walletAvatar.src = 'assets/favicon.svg'; };
  walletName.textContent = user.serverNickname || user.globalName || user.username;
  walletHandle.textContent = `@${user.username}`;
  walletSpendable.textContent = (user.spendableBones || 0).toLocaleString();
  walletScore.textContent = (user.boneScore || 0).toLocaleString();

  // Populate Public Guild Note
  const modalNoteInput = document.getElementById('modalGuildNoteInput');
  if (modalNoteInput) modalNoteInput.value = user.guildNote || '';

  // Primary Character Pill in Wallet
  walletCharContainer.style.display = 'flex';
  if (user.primaryCharacter) {
    walletPrimaryCharName.textContent = user.primaryCharacter;
  } else {
    walletPrimaryCharName.textContent = 'None';
  }

  updatePrestigeBanner(user.boneScore || 0, user.spendableBones || 0);
  renderFaqRankCostGrid();
  updateFaqSpendActions();

  // Show Member Transaction History Tab (Desktop + Mobile)
  if (tabHistory) tabHistory.style.display = 'flex';
  if (mobileTabHistory) mobileTabHistory.style.display = 'flex';

  // STRICT OFFICER PERMISSION CHECK: Show or Hide Header Officer Mode Toggle
  if (!user.isOfficer) {
    state.officerMode = false;
    if (state.activeTab === 'officer') {
      switchTab('leaderboard');
    }
  }
  syncOfficerModeUi();
  updateOfficerBadge();
}

function renderUnauthenticatedUser() {
  if (discordLoginBtn) discordLoginBtn.style.display = 'inline-flex';
  if (userProfileBadge) userProfileBadge.style.display = 'none';
  if (walletGuestState) walletGuestState.style.display = '';
  if (walletAuthState) walletAuthState.style.display = 'none';
  if (guestOnboardingHero) {
    guestOnboardingHero.style.display = state.onboardingDismissed ? 'none' : 'block';
  }

  state.officerMode = false;
  syncOfficerModeUi();

  walletName.textContent = 'Welcome, Traveler';
  walletHandle.textContent = 'Sign in with Discord to access your ledger';
  walletSpendable.textContent = '0';
  walletScore.textContent = '0';
  walletCharContainer.style.display = 'none';
  const reqBtn = document.getElementById('btnOpenRequestBountyModal');
  if (reqBtn) reqBtn.style.display = 'none';
  if (tabHistory) tabHistory.style.display = 'none';
  if (mobileTabHistory) mobileTabHistory.style.display = 'none';
  if (state.activeTab === 'officer' || state.activeTab === 'history') {
    switchTab('leaderboard');
  }
  renderFaqRankCostGrid();
  updateFaqSpendActions();
}

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  state.user = null;
  window.location.reload();
});

function syncAuthenticatedWalletFromBseState(bse) {
  if (!bse || !state.user || !bse.wallets?.[state.user.id]) return;

  const w = bse.wallets[state.user.id];
  state.user.spendableBones = w.spendableBones || 0;
  state.user.boneScore = w.boneScore || 0;
  if (w.rankTier !== undefined && w.rankTier !== null) {
    state.user.rankTier = w.rankTier;
  }
  if (typeof w.guildNote === 'string') {
    state.user.guildNote = w.guildNote;
  }
  state.user.primaryCharacter = w.primaryCharacter || state.user.primaryCharacter;
  state.user.characters = (w.characters || state.user.characters || []).map(c => ({ ...c }));
  const isCharModalOpen = Boolean(document.getElementById('modalCharacters')?.classList.contains('active'));
  if (!isCharModalOpen) {
    state.userCharacters = state.user.characters.map(c => ({ ...c }));
  }

  walletSpendable.textContent = state.user.spendableBones.toLocaleString();
  walletScore.textContent = state.user.boneScore.toLocaleString();
  walletPrimaryCharName.textContent = state.user.primaryCharacter || 'None';
  updatePrestigeBanner(state.user.boneScore, state.user.spendableBones);

  const weeklyCapEl = document.getElementById('walletWeeklyEarned');
  const weeklyCapBox = document.getElementById('walletWeeklyCapBox');
  const weeklyBarFill = document.getElementById('walletWeeklyBarFill');
  if (weeklyCapEl && weeklyCapBox) {
    const wk = resolveClientMemberWeeklyStatus(w, bse);

    if (!wk.enabled) {
      weeklyCapEl.textContent = `${wk.weeklyEarned.toLocaleString()} / ∞`;
      weeklyCapEl.style.color = 'var(--gold-200)';
      weeklyCapBox.title = 'Weekly Bone cap is currently disabled';
      if (weeklyBarFill) {
        weeklyBarFill.style.width = '100%';
        weeklyBarFill.style.opacity = '0.35';
      }
    } else {
      weeklyCapEl.textContent = `${wk.weeklyEarned.toLocaleString()} / ${wk.effectiveCap.toLocaleString()}`;
      weeklyCapEl.style.color = wk.weeklyEarned >= wk.effectiveCap ? '#f87171' : 'var(--gold-200)';
      weeklyCapBox.title = `Resets every ${wk.resetDayName} at 00:00 UTC (Unused cap rolls over; Spendable Bones can exceed ${wk.effectiveCap})`;
      if (weeklyBarFill) {
        const pct = Math.min(100, Math.round((wk.weeklyEarned / Math.max(1, wk.effectiveCap)) * 100));
        weeklyBarFill.style.width = `${pct}%`;
        weeklyBarFill.style.opacity = '1';
      }
    }
  }
}

function resolveClientMemberWeeklyStatus(wallet = {}, bse = state.bseState) {
  const capCfg = bse?.config?.weeklyCap || {};
  const enabled = capCfg.enabled !== false;
  const baseCap = parseInt(capCfg.cap, 10) || 50;
  const resetDay = Number.isInteger(parseInt(capCfg.resetDay, 10)) ? parseInt(capCfg.resetDay, 10) : 2;
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const now = new Date();
  const utcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  const diff = (utcStart.getUTCDay() - resetDay + 7) % 7;
  utcStart.setUTCDate(utcStart.getUTCDate() - diff);
  const currentWindowIso = utcStart.toISOString();

  let weeklyEarned = 0;
  let effectiveCap = baseCap;
  if (wallet && wallet.weeklyWindowStart) {
    const prevRollover = Math.max(0, wallet.weeklyCapRollover || 0);
    const prevEarned = Math.max(0, wallet.weeklyBonesEarned || 0);
    if (wallet.weeklyWindowStart === currentWindowIso) {
      weeklyEarned = prevEarned;
      effectiveCap = baseCap + prevRollover;
    } else {
      const currentMs = Date.parse(currentWindowIso);
      const prevMs = Date.parse(wallet.weeklyWindowStart);
      const weeksElapsed = (Number.isFinite(currentMs) && Number.isFinite(prevMs) && currentMs > prevMs)
        ? Math.round((currentMs - prevMs) / (7 * 24 * 60 * 60 * 1000))
        : 0;
      if (weeksElapsed > 0) {
        const unusedPrev = Math.max(0, (baseCap + prevRollover) - prevEarned);
        const newRollover = unusedPrev + (weeksElapsed - 1) * baseCap;
        weeklyEarned = 0;
        effectiveCap = baseCap + newRollover;
      } else {
        weeklyEarned = prevEarned;
        effectiveCap = baseCap + prevRollover;
      }
    }
  }

  return {
    enabled,
    baseCap,
    resetDay,
    resetDayName: dayNames[resetDay] || 'Tuesday',
    weeklyEarned,
    effectiveCap,
    label: enabled ? `${weeklyEarned.toLocaleString()} / ${effectiveCap.toLocaleString()}` : `${weeklyEarned.toLocaleString()} / ∞`
  };
}

let fallbackCraftingCache = null;
let fallbackCraftingFetchPromise = null;

function ensureFallbackCraftingIndexIfNeeded(bse) {
  if (bse?.craftingIndex?.byProf && Object.keys(bse.craftingIndex.byProf).length > 0) {
    return;
  }
  if (fallbackCraftingFetchPromise || fallbackCraftingCache) return;
  fallbackCraftingFetchPromise = fetch('/api/exchange/armory/crafting')
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data && Array.isArray(data.recipes) && data.recipes.length > 0) {
        fallbackCraftingCache = data;
        buildLedgerRecipeIndex();
        if (String(searchLeaderboard?.value || '').trim().length >= 2) {
          renderLeaderboard();
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      fallbackCraftingFetchPromise = null;
    });
}

function renderBseDependentViews() {
  if (!state.bseState) return;
  buildLedgerRecipeIndex();
  renderLeaderboard();
  renderMemberHistory();
  renderBounties();
  renderShop();
  renderFaq();
  renderFaqRankCostGrid();
  updateFaqSpendActions();
  window.BSEArmory?.onBseStateUpdated?.();

  if (state.user?.isOfficer) {
    renderOfficerQueues();
    renderOfficerRosterManager();
    renderOfficerBountiesList();
    renderOfficerShopList();
    renderAuditTrail();
    populateOfficerSettingsForms();
  }
}

let bseFetchSeq = 0;

/**
 * Fetch and Render Central BSE State
 * - Background polls send ?since=<version> + If-None-Match and skip all JSON/DOM work on 304
 * - Explicit post-action calls (default) send ?fresh=1 to bypass Edge cache immediately
 */
async function refreshBseState(options = {}) {
  const isBackground = Boolean(options?.background);
  const isInitial = Boolean(options?.initial);
  const mySeq = ++bseFetchSeq;
  state.lastPollAtMs = Date.now();

  try {
    const params = new URLSearchParams();
    const headers = {};
    if (isBackground && state.lastStateVersion) {
      params.set('since', state.lastStateVersion);
      headers['If-None-Match'] = `"${state.lastStateVersion}"`;
    } else if (!isBackground && !isInitial) {
      params.set('fresh', '1');
    }

    const qs = params.toString();
    const res = await fetch(`/api/exchange/state${qs ? `?${qs}` : ''}`, { headers });
    if (res.status === 304) {
      return;
    }
    if (!res.ok) return;

    const nextVersion = (res.headers.get('X-BSE-Version') || res.headers.get('ETag') || '')
      .replace(/^W\//, '')
      .replace(/^"|"$/g, '')
      .trim();

    if (isBackground && nextVersion && nextVersion === state.lastStateVersion) {
      return;
    }

    const bse = await res.json();
    if (mySeq !== bseFetchSeq) return;

    state.bseState = bse;
    state.lastStateVersion = nextVersion || bse.updatedAt || null;

    // Apply modular customizations
    applySiteCustomization(bse);

    // Refresh wallet if logged in
    syncAuthenticatedWalletFromBseState(bse);
    renderBseDependentViews();
    ensureFallbackCraftingIndexIfNeeded(bse);
  } catch (err) {
    console.error('State refresh error:', err);
  }
}

/**
 * Apply Modular Branding, Theme, and Navigation Modules
 */
function applySiteCustomization(bse) {
  if (!bse) return;
  const branding = bse.branding || {};
  const modules = bse.siteModules || {};

  const currName = branding.currencyName || 'Bones';

  // Currency Labels
  if (labelSpendableCurrency) labelSpendableCurrency.textContent = `Spendable ${currName}`;
  if (labelCareerScore) labelCareerScore.textContent = `Career ${currName} Score`;
  if (thSpendable) thSpendable.textContent = `Spendable ${currName}`;
  if (thScore) thScore.textContent = `Career Score`;

  // Branding text & title
  if (branding.guildName) {
    if (brandGuildName) brandGuildName.textContent = branding.guildName;
    if (pageTitle) pageTitle.textContent = `${branding.guildName} — Guild Economy & Bounty Board`;
  }
  if (branding.tagline && brandTagline) brandTagline.textContent = branding.tagline;
  if (branding.logoUrl && brandLogo) brandLogo.src = branding.logoUrl;
  if (branding.logoUrl && pageFavicon) pageFavicon.href = branding.logoUrl;

  // Announcement Banner
  if (announcementBanner && announcementText) {
    if (branding.announcement?.enabled && branding.announcement?.text) {
      announcementBanner.style.display = 'flex';
      announcementBanner.className = `announcement-banner ${branding.announcement.type || 'gold'}`;
      announcementText.textContent = branding.announcement.text;
    } else {
      announcementBanner.style.display = 'none';
    }
  }

  // Update Guild Tithing labels in Onboarding Hero, Officer Summary Bar, & Modules Shortcut
  const tithingCfg = resolveClientTithingConfig(bse);
  const tithingRateLabel = formatClientTithingRate(tithingCfg, currName);
  const heroTithingEl = document.getElementById('heroTithingRateText');
  if (heroTithingEl) heroTithingEl.textContent = tithingRateLabel;
  const officerTithingSummary = document.getElementById('officerTithingSummaryRate');
  if (officerTithingSummary) officerTithingSummary.textContent = tithingRateLabel;
  const modulesTithingPreview = document.getElementById('modulesTithingPreviewText');
  if (modulesTithingPreview) {
    modulesTithingPreview.textContent = `${tithingRateLabel} (k = ${formatClientTithingNumber(tithingCfg.ratio)})`;
  }

  // Navigation Module Visibility & Custom Titles (Preserve SVG icons inside .nav-tab-label)
  const cleanTitle = (raw, fallback) => {
    if (!raw) return fallback;
    return raw.replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '').trim() || fallback;
  };
  const setNavLabel = (tabEl, text) => {
    if (!tabEl) return;
    const labelSpan = tabEl.querySelector('.nav-tab-label');
    if (labelSpan) labelSpan.textContent = text;
    else tabEl.textContent = text;
  };

  if (modules.leaderboard && tabNavLeaderboard) {
    const rawLbTitle = cleanTitle(modules.leaderboard.title, 'Ledger');
    const lbTitle = (rawLbTitle === 'Leaderboard' || rawLbTitle === 'Roster Standings') ? 'Ledger' : rawLbTitle;
    setNavLabel(tabNavLeaderboard, lbTitle);
    tabNavLeaderboard.style.display = modules.leaderboard.enabled === false ? 'none' : 'flex';
  }
  if (modules.bounties && tabNavBounties) {
    setNavLabel(tabNavBounties, cleanTitle(modules.bounties.title, 'Bounty Board'));
    tabNavBounties.style.display = modules.bounties.enabled === false ? 'none' : 'flex';
  }
  // Hide Exchange Shop tab on desktop and mobile while feature is reserved for future soft-res system
  if (tabNavShop) {
    tabNavShop.style.display = 'none';
  }
  const mobileTabShop = document.getElementById('mobileTabShop');
  if (mobileTabShop) {
    mobileTabShop.style.display = 'none';
  }
  if (state.activeTab === 'shop') {
    switchTab('leaderboard');
  }
  if (modules.faq && tabNavFaq) {
    const rawFaqTitle = cleanTitle(modules.faq.title, 'How to Spend');
    const faqTitle = (rawFaqTitle === 'Rules & FAQ' || rawFaqTitle === 'FAQ') ? 'How to Spend' : rawFaqTitle;
    setNavLabel(tabNavFaq, faqTitle);
    tabNavFaq.style.display = modules.faq.enabled === false ? 'none' : 'flex';
  }
}

/**
 * Prestige Rank Progress Calculation
 */
function updatePrestigeBanner(boneScore, spendableBones) {
  const ranks = state.bseState?.ranks || [
    { tier: 0, title: 'Initiate', costBones: 0 },
    { tier: 1, title: 'Dune Scavenger', costBones: 25 },
    { tier: 2, title: 'Wasteland Raider', costBones: 75 },
    { tier: 3, title: 'Shadow Broker', costBones: 150 },
    { tier: 4, title: 'Exalted Broker', costBones: 300 }
  ];

  const currentTier = state.user?.rankTier || 0;
  const currentRank = ranks.find(r => r.tier === currentTier) || ranks[0];
  const nextRank = ranks.find(r => r.tier === currentTier + 1) || null;

  const currName = state.bseState?.branding?.currencyName || 'Bones';
  walletRankTitle.textContent = currentRank.title;

  if (!nextRank) {
    nextRankTitle.textContent = 'Max Prestige Achieved';
    rankProgressText.textContent = `${spendableBones} ${currName}`;
    rankProgressBar.style.width = '100%';
    btnPromoteRank.style.display = 'none';
  } else {
    nextRankTitle.textContent = `Next: ${nextRank.title}`;
    const required = nextRank.costBones;
    const progress = required > 0 ? Math.min(100, Math.floor((spendableBones / required) * 100)) : 100;
    rankProgressText.textContent = `${spendableBones} / ${required} ${currName}`;
    rankProgressBar.style.width = `${progress}%`;

    const canAfford = spendableBones >= required;
    btnPromoteRank.classList.toggle('btn-primary', canAfford);
    btnPromoteRank.classList.toggle('btn-secondary', !canAfford);
    btnPromoteRank.style.display = 'block';
    btnPromoteRank.textContent = `Promote to ${nextRank.title} (${required} ${currName})`;
    btnPromoteRank.onclick = () => openRankPromoteModal(nextRank);
  }
}

/**
 * Helper: Classic WoW Class Icon (Clean empty prefix)
 */
function getClassIcon(className = '') {
  return '';
}

function buildCharKeyClient(c, idx = 0) {
  if (!c || !c.name) return `char_${idx}`;
  if (c.slug) return c.slug;
  const clean = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, '');
  const n = clean(c.name);
  const s = clean(c.surname || '');
  if (n.includes('-') && !s) return n;
  return s ? `${n}-${s}` : (n || `char_${idx}`);
}

function formatProfessionsBrief(rawProfessions, maxItems = 2) {
  const items = String(rawProfessions || '')
    .split(/[,;|\n•]+|\s+\/\s+|(?<=[a-zA-Z])\s*\/\s*(?=[a-zA-Z])/)
    .map(s => s.trim())
    .filter(Boolean);
  if (!items.length) return '';
  if (items.length <= maxItems) return items.join(' · ');
  return `${items.slice(0, maxItems).join(' · ')} +${items.length - maxItems}`;
}

function resolveMemberPrimaryChar(w) {
  const chars = Array.isArray(w?.characters) ? w.characters : [];
  const primIdx = chars.findIndex(c => c.isPrimary);
  const fallbackIdx = (primIdx < 0 && w?.primaryCharacter)
    ? chars.findIndex(c => c.name === w.primaryCharacter)
    : -1;
  const resolvedIdx = primIdx >= 0 ? primIdx : (fallbackIdx >= 0 ? fallbackIdx : (chars.length ? 0 : -1));
  const primChar = resolvedIdx >= 0 ? chars[resolvedIdx] : null;
  const name = primChar ? primChar.name : (w?.primaryCharacter || null);
  const surname = primChar?.surname || '';
  const rawAvatar = String(primChar?.avatarThumbUrl || '').trim();
  const avatarThumbUrl = /^https?:\/\//i.test(rawAvatar) ? rawAvatar : '';

  return {
    name,
    surname,
    displayName: name ? (surname ? `${name} ${surname}` : name) : '',
    slug: primChar?.slug || '',
    key: primChar ? buildCharKeyClient(primChar, resolvedIdx) : (name ? buildCharKeyClient({ name }, 0) : null),
    charClass: primChar ? (primChar.class || 'Warrior') : '',
    charRole: primChar ? (primChar.role || 'DPS') : '',
    level: primChar?.level ? Number(primChar.level) : null,
    professions: primChar?.professions || '',
    armoryVerified: Boolean(primChar?.armoryVerified),
    avatarThumbUrl,
    altCount: Math.max(0, chars.length - (primChar ? 1 : 0))
  };
}

function buildLedgerCharacterHeadshotHtml(prim, sizeVariant = 'desktop') {
  if (!prim || !prim.name) return '';
  const classSlug = String(prim.charClass || 'warrior').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'warrior';
  const sizeCls = sizeVariant === 'mobile' ? ' is-mobile' : (sizeVariant === 'mini' ? ' is-mini' : '');
  const baseCls = `ledger-char-headshot${sizeCls} class-border-${classSlug}`;
  const initial = String(prim.name).trim().charAt(0).toUpperCase() || '?';
  const label = prim.displayName || prim.name;
  const tooltip = `${label}${prim.charClass ? ` (${prim.charClass})` : ''}`;

  if (prim.avatarThumbUrl) {
    return `<img src="${escapeAttr(prim.avatarThumbUrl)}" class="${baseCls}" alt="${escapeAttr(label)}" title="${escapeAttr(tooltip)}" loading="lazy" onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='inline-flex';"><span class="${baseCls} is-fallback" style="display:none;" title="${escapeAttr(tooltip)}">${escapeHtml(initial)}</span>`;
  }
  return `<span class="${baseCls} is-fallback" title="${escapeAttr(`${label} (Armory portrait pending)`)}">${escapeHtml(initial)}</span>`;
}

const attemptedHeadshotBackfillSlugs = new Set();
let headshotBackfillInFlight = false;

function backfillMissingLedgerHeadshots(displayedRows) {
  if (headshotBackfillInFlight || !Array.isArray(displayedRows) || !displayedRows.length) return;
  const slugsToFetch = [];
  for (const row of displayedRows) {
    const prim = row?.prim;
    if (!prim?.name || prim.avatarThumbUrl) continue;
    const slug = String(prim.slug || '').trim().toLowerCase();
    if (!slug || !slug.includes('-')) continue;
    if (attemptedHeadshotBackfillSlugs.has(slug)) continue;
    attemptedHeadshotBackfillSlugs.add(slug);
    slugsToFetch.push(slug);
    if (slugsToFetch.length >= 3) break;
  }
  if (!slugsToFetch.length) return;

  headshotBackfillInFlight = true;
  Promise.all(
    slugsToFetch.map(slug =>
      fetch(`/api/exchange/armory/character?slug=${encodeURIComponent(slug)}`)
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
    )
  )
    .then(results => {
      const anyAvatarFound = results.some(snap => Boolean(snap?.media?.avatar));
      if (anyAvatarFound) {
        return refreshBseState();
      }
    })
    .finally(() => {
      headshotBackfillInFlight = false;
    });
}

let ledgerRecipesBySlug = new Map();

function buildLedgerRecipeIndex() {
  const bySlug = new Map();
  const byProf = state.bseState?.craftingIndex?.byProf;

  const pushRecipe = (slug, rec) => {
    const key = String(slug || '').trim().toLowerCase();
    if (!key || !rec?.name) return;
    let list = bySlug.get(key);
    if (!list) {
      list = [];
      bySlug.set(key, list);
    }
    list.push(rec);
  };

  if (byProf && typeof byProf === 'object' && Object.keys(byProf).length > 0) {
    for (const [profession, lines] of Object.entries(byProf)) {
      for (const line of Array.isArray(lines) ? lines : []) {
        const parts = String(line || '').split('\t');
        if (parts.length < 2) continue;
        const id = Number(parts[0]) || null;
        const name = String(parts[1] || '').trim();
        if (!name) continue;
        const nameLower = name.toLowerCase();
        const slugs = parts[2] ? String(parts[2]).split(',').map(s => s.trim()).filter(Boolean) : [];
        for (const s of slugs) {
          pushRecipe(s, { id, name, nameLower, profession });
        }
      }
    }
  } else if (Array.isArray(fallbackCraftingCache?.recipes)) {
    for (const rec of fallbackCraftingCache.recipes) {
      const name = String(rec?.name || '').trim();
      if (!name) continue;
      const nameLower = name.toLowerCase();
      for (const cr of rec.crafters || []) {
        if (cr?.slug) {
          pushRecipe(cr.slug, { id: rec.id || null, name, nameLower, profession: rec.profession || '' });
        }
      }
    }
  }

  ledgerRecipesBySlug = bySlug;
}

function getClientRecipesForSlug(slug) {
  const key = String(slug || '').trim().toLowerCase();
  return key ? (ledgerRecipesBySlug.get(key) || []) : [];
}

function scoreRecipeMatchClient(nameLower, query) {
  if (nameLower === query) return 3;
  if (nameLower.startsWith(query)) return 2;
  if (nameLower.includes(` ${query}`)) return 1;
  return 0;
}

function findCharacterMatchForLedgerQuery(w, rawQuery) {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return null;
  const chars = Array.isArray(w?.characters) ? w.characters : [];
  if (!chars.length) return null;
  const prim = resolveMemberPrimaryChar(w);

  // Check primary character first so searches matching both main and alt highlight main first
  const ordered = [];
  chars.forEach((c, idx) => {
    const key = buildCharKeyClient(c, idx);
    ordered.push({ char: c, key, isPrimary: Boolean(prim.key && key === prim.key) });
  });
  ordered.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

  let metaHit = null;
  for (const item of ordered) {
    const c = item.char;
    const haystack = [
      c.name,
      c.surname,
      c.surname ? `${c.name} ${c.surname}` : '',
      c.slug,
      c.class,
      c.role,
      c.professions
    ].filter(Boolean).join(' ').toLowerCase();
    if (haystack.includes(query)) {
      metaHit = {
        char: c,
        key: item.key,
        isAlt: !item.isPrimary
      };
      break;
    }
  }

  const recipeMatches = [];
  if (query.length >= 2 && ledgerRecipesBySlug.size > 0) {
    for (const item of ordered) {
      const slugKey = String(item.char.slug || item.key || '').trim().toLowerCase();
      const charRecipes = getClientRecipesForSlug(slugKey);
      for (const r of charRecipes) {
        if (!r.nameLower.includes(query)) continue;
        recipeMatches.push({
          id: r.id,
          name: r.name,
          profession: r.profession,
          char: item.char,
          key: item.key,
          isAlt: !item.isPrimary,
          score: scoreRecipeMatchClient(r.nameLower, query)
        });
      }
    }
    recipeMatches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.isAlt !== b.isAlt) return Number(a.isAlt) - Number(b.isAlt);
      return a.name.localeCompare(b.name);
    });
  }

  if (!metaHit && recipeMatches.length === 0) return null;

  if (metaHit) {
    return {
      ...metaHit,
      metaMatch: true,
      recipeMatches
    };
  }

  const bestRec = recipeMatches[0];
  return {
    char: bestRec.char,
    key: bestRec.key,
    isAlt: bestRec.isAlt,
    metaMatch: false,
    recipeMatches
  };
}

/**
 * Setup Ledger Search, Role Pills, Class Dropdown & Pagination Controls
 */
function setupLedgerControls() {
  const clearBtn = document.getElementById('btnClearLeaderboardSearch');
  const classSelect = document.getElementById('filterLeaderboardClass');
  const roleFilters = document.getElementById('ledgerRoleFilters');
  const btnPrev = document.getElementById('btnLedgerPrev');
  const btnNext = document.getElementById('btnLedgerNext');
  const btnToggleAll = document.getElementById('btnLedgerToggleAll');
  const btnLocateMe = document.getElementById('btnLocateMe');

  if (searchLeaderboard) {
    searchLeaderboard.addEventListener('input', () => {
      state.ledgerPage = 1;
      if (clearBtn) clearBtn.style.display = searchLeaderboard.value ? 'block' : 'none';
      renderLeaderboard();
    });
  }

  if (clearBtn && searchLeaderboard) {
    clearBtn.addEventListener('click', () => {
      searchLeaderboard.value = '';
      clearBtn.style.display = 'none';
      state.ledgerPage = 1;
      renderLeaderboard();
      searchLeaderboard.focus();
    });
  }

  const recipeStripEl = document.getElementById('ledgerRecipeMatchStrip');
  recipeStripEl?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-select-recipe]');
    if (!pill || !searchLeaderboard) return;
    const picked = pill.getAttribute('data-select-recipe') || '';
    if (!picked) return;
    const isAlready = searchLeaderboard.value.trim().toLowerCase() === picked.toLowerCase();
    searchLeaderboard.value = isAlready ? '' : picked;
    if (clearBtn) clearBtn.style.display = searchLeaderboard.value ? 'block' : 'none';
    state.ledgerPage = 1;
    renderLeaderboard();
  });

  if (roleFilters) {
    roleFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-pill[data-role]');
      if (!btn) return;
      state.ledgerRoleFilter = btn.getAttribute('data-role') || 'all';
      state.ledgerPage = 1;
      roleFilters.querySelectorAll('.seg-pill').forEach(p => {
        p.classList.toggle('active', p === btn);
      });
      renderLeaderboard();
    });
  }

  if (classSelect) {
    classSelect.addEventListener('change', () => {
      state.ledgerClassFilter = classSelect.value || 'all';
      state.ledgerPage = 1;
      renderLeaderboard();
    });
  }

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      if (state.ledgerPage > 1) {
        state.ledgerPage--;
        renderLeaderboard();
      }
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      state.ledgerPage++;
      renderLeaderboard();
    });
  }

  if (btnToggleAll) {
    btnToggleAll.addEventListener('click', () => {
      state.ledgerShowAll = !state.ledgerShowAll;
      state.ledgerPage = 1;
      renderLeaderboard();
    });
  }

  if (btnLocateMe) {
    btnLocateMe.addEventListener('click', () => {
      if (!state.user?.id || !state.bseState) return;
      state.ledgerRoleFilter = 'all';
      state.ledgerClassFilter = 'all';
      if (roleFilters) {
        roleFilters.querySelectorAll('.seg-pill').forEach(p => {
          p.classList.toggle('active', p.getAttribute('data-role') === 'all');
        });
      }
      if (classSelect) classSelect.value = 'all';
      if (searchLeaderboard) searchLeaderboard.value = '';
      if (clearBtn) clearBtn.style.display = 'none';

      state.ledgerPage = Number(btnLocateMe.dataset.targetPage) || 1;
      renderLeaderboard();

      const selfRow = document.querySelector('#leaderboardTbody tr.is-self-row')
        || document.querySelector(`#mobileLeaderboardList .mobile-roster-card[data-discord-id="${state.user.id}"]`);
      if (selfRow) {
        selfRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }
}

function renderLedgerRecipeMatchStrip(filteredRows, rawQuery, lowerQuery) {
  const stripEl = document.getElementById('ledgerRecipeMatchStrip');
  if (!stripEl) return;

  if (!lowerQuery || lowerQuery.length < 2) {
    stripEl.style.display = 'none';
    stripEl.innerHTML = '';
    return;
  }

  const agg = new Map();
  let matchingCrafters = 0;

  for (const row of filteredRows) {
    const matches = row.charMatch?.recipeMatches;
    if (!Array.isArray(matches) || !matches.length) continue;
    matchingCrafters++;
    const seenForWallet = new Set();
    for (const r of matches) {
      const key = `${String(r.profession || '').toLowerCase()}::${r.name.toLowerCase()}`;
      if (seenForWallet.has(key)) continue;
      seenForWallet.add(key);
      let entry = agg.get(key);
      if (!entry) {
        entry = {
          name: r.name,
          profession: r.profession || '',
          score: r.score || 0,
          crafterCount: 0
        };
        agg.set(key, entry);
      } else if ((r.score || 0) > entry.score) {
        entry.score = r.score;
      }
      entry.crafterCount++;
    }
  }

  if (!agg.size) {
    stripEl.style.display = 'none';
    stripEl.innerHTML = '';
    return;
  }

  const sortedRecipes = Array.from(agg.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.crafterCount !== a.crafterCount) return b.crafterCount - a.crafterCount;
    return a.name.localeCompare(b.name);
  });

  const maxPills = 14;
  const shown = sortedRecipes.slice(0, maxPills);
  const extraCount = sortedRecipes.length - shown.length;

  stripEl.style.display = 'flex';
  stripEl.innerHTML = `
    <div class="ledger-recipe-strip-head">
      <span class="ledger-recipe-strip-label">Recipe Matches (${sortedRecipes.length})</span>
      <span class="ledger-recipe-strip-sub">${matchingCrafters} guildmate${matchingCrafters === 1 ? '' : 's'} learned matching recipes &bull; Click a recipe to narrow</span>
    </div>
    <div class="ledger-recipe-strip-pills">
      ${shown.map(rec => {
        const isSelected = lowerQuery === rec.name.toLowerCase();
        return `
          <button type="button" class="ledger-recipe-pill${isSelected ? ' active' : ''}" data-select-recipe="${escapeAttr(rec.name)}" title="Filter Ledger to guildmates who know ${escapeAttr(rec.name)}">
            <span class="ledger-recipe-pill-name">${escapeHtml(rec.name)}</span>
            ${rec.profession ? `<span class="ledger-recipe-pill-prof">${escapeHtml(rec.profession)}</span>` : ''}
            <span class="ledger-recipe-pill-cnt">${rec.crafterCount}</span>
          </button>
        `;
      }).join('')}
      ${extraCount > 0 ? `<span class="ledger-recipe-strip-more">+${extraCount} more recipes</span>` : ''}
    </div>
  `;
}

/**
 * Render Leaderboard with Dual Desktop Table & Mobile Roster Stream
 */
function renderLeaderboard() {
  if (!state.bseState || !leaderboardTbody) return;
  const allWallets = Object.values(state.bseState.wallets || {});
  const rawQuery = (searchLeaderboard?.value || '').trim();
  const query = rawQuery.toLowerCase();
  const clearBtn = document.getElementById('btnClearLeaderboardSearch');
  if (clearBtn) clearBtn.style.display = query ? 'block' : 'none';

  const roleFilter = (state.ledgerRoleFilter || 'all').toLowerCase();
  const classFilter = (state.ledgerClassFilter || 'all').toLowerCase();

  // Helper check: Zero-Bones member (separate from officer-hidden)
  const isZeroBones = (w) => (w.boneScore || 0) === 0 && (w.spendableBones || 0) === 0;
  const activeCount = allWallets.filter(w => !w.officerHidden && !isZeroBones(w)).length;

  const compareByName = (a, b) => {
    const nameA = (a.serverNickname || a.globalName || a.username || '').toLowerCase();
    const nameB = (b.serverNickname || b.globalName || b.username || '').toLowerCase();
    const nameDiff = nameA.localeCompare(nameB);
    if (nameDiff !== 0) return nameDiff;
    return String(a.discordId || '').localeCompare(String(b.discordId || ''));
  };

  const compareByRank = (a, b) => {
    const scoreDiff = (b.boneScore || b.spendableBones || 0) - (a.boneScore || a.spendableBones || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const spendableDiff = (b.spendableBones || 0) - (a.spendableBones || 0);
    if (spendableDiff !== 0) return spendableDiff;
    return compareByName(a, b);
  };

  // Guild Ledger is always clean Member View (Officer overrides live in Officer Hall)
  const visiblePool = allWallets.filter(w => !w.officerHidden && !isZeroBones(w));
  visiblePool.sort(compareByRank);

  // Compute tied competition ranks (1, 1, 3...) across visiblePool BEFORE filters
  let activePosition = 0;
  let currentRank = 0;
  let prevRankScore = null;
  const rankedPool = visiblePool.map(w => {
    const isHidden = Boolean(w.officerHidden);
    const isZero = isZeroBones(w);
    let rankNumber = null;
    if (!isHidden && !isZero) {
      activePosition++;
      const rankScore = w.boneScore || w.spendableBones || 0;
      if (rankScore !== prevRankScore) {
        currentRank = activePosition;
        prevRankScore = rankScore;
      }
      rankNumber = currentRank;
    }
    return { w, isHidden, isZero, rankNumber };
  });

  // Update Ledger Summary Strip (guild totals & member standing)
  const rankedCountEl = document.getElementById('ledgerRankedCount');
  const totalBonesEl = document.getElementById('ledgerTotalBones');
  const myChipEl = document.getElementById('ledgerMyStandingChip');
  const myStandingEl = document.getElementById('ledgerMyStandingText');
  const btnLocateMe = document.getElementById('btnLocateMe');

  if (rankedCountEl) rankedCountEl.textContent = activeCount.toLocaleString();
  if (totalBonesEl) {
    const totalGuildCareerBones = allWallets.reduce((sum, w) => sum + (w.boneScore || 0), 0);
    totalBonesEl.textContent = totalGuildCareerBones.toLocaleString();
  }

  // Apply Role, Class, and Search query filters (matching member identity, note, character, profession, OR learned recipe)
  const filtered = [];
  const includedDiscordIds = new Set();
  for (const item of rankedPool) {
    const { w } = item;
    const prim = resolveMemberPrimaryChar(w);
    if (roleFilter !== 'all') {
      if (!prim.name || prim.charRole.toLowerCase() !== roleFilter) continue;
    }
    if (classFilter !== 'all') {
      if (!prim.name || prim.charClass.toLowerCase() !== classFilter) continue;
    }
    const charMatch = query ? findCharacterMatchForLedgerQuery(w, query) : null;
    if (query) {
      const name = (w.serverNickname || w.globalName || w.username || '').toLowerCase();
      const handle = (w.username || '').toLowerCase();
      const primName = (prim.name || w.primaryCharacter || '').toLowerCase();
      const note = (w.guildNote || '').toLowerCase();
      const textHit = name.includes(query) || handle.includes(query) || primName.includes(query) || note.includes(query);
      if (!textHit && !charMatch) continue;
    }
    includedDiscordIds.add(w.discordId);
    filtered.push({ ...item, isZeroRecipeMatch: false, prim, charMatch });
  }

  // When actively searching by recipe (>= 2 chars), include non-hidden 0-Bones guildmates who learned matching recipes
  if (query.length >= 2 && ledgerRecipesBySlug.size > 0) {
    const extraCrafters = [];
    for (const w of allWallets) {
      if (!w || includedDiscordIds.has(w.discordId)) continue;
      if (w.officerHidden || !isZeroBones(w)) continue;
      const prim = resolveMemberPrimaryChar(w);
      if (roleFilter !== 'all') {
        if (!prim.name || prim.charRole.toLowerCase() !== roleFilter) continue;
      }
      if (classFilter !== 'all') {
        if (!prim.name || prim.charClass.toLowerCase() !== classFilter) continue;
      }
      const charMatch = findCharacterMatchForLedgerQuery(w, query);
      if (charMatch?.recipeMatches?.length > 0) {
        extraCrafters.push({
          w,
          isHidden: false,
          isZero: true,
          rankNumber: null,
          isZeroRecipeMatch: true,
          prim,
          charMatch
        });
      }
    }
    extraCrafters.sort((a, b) => {
      const scoreDiff = (b.charMatch.recipeMatches[0]?.score || 0) - (a.charMatch.recipeMatches[0]?.score || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return compareByName(a.w, b.w);
    });
    filtered.push(...extraCrafters);
  }

  renderLedgerRecipeMatchStrip(filtered, rawQuery, query);

  // Pagination slice (skip paging when typing search query or Show All toggled)
  const pageSize = state.ledgerPageSize || 20;
  const totalFiltered = filtered.length;
  const usePagination = !state.ledgerShowAll && !query && totalFiltered > pageSize;
  const totalPages = usePagination ? Math.max(1, Math.ceil(totalFiltered / pageSize)) : 1;
  if (state.ledgerPage > totalPages) state.ledgerPage = totalPages;
  if (state.ledgerPage < 1) state.ledgerPage = 1;

  const startIdx = usePagination ? (state.ledgerPage - 1) * pageSize : 0;
  const endIdx = usePagination ? Math.min(totalFiltered, startIdx + pageSize) : totalFiltered;
  const displayedRows = filtered.slice(startIdx, endIdx);

  if (myChipEl && myStandingEl) {
    if (state.user?.authenticated && state.user.id) {
      myChipEl.style.display = 'inline-flex';
      const myPoolIdx = rankedPool.findIndex(item => item.w.discordId === state.user.id);
      const myPoolEntry = myPoolIdx >= 0 ? rankedPool[myPoolIdx] : null;
      const rankLabel = myPoolEntry?.rankNumber ? `#${myPoolEntry.rankNumber}` : '0 Bones';
      myStandingEl.textContent = rankLabel;

      if (btnLocateMe) {
        const myPage = myPoolIdx >= 0 ? Math.floor(myPoolIdx / pageSize) + 1 : 1;
        const onCurrentView = displayedRows.some(r => r.w.discordId === state.user.id);
        const showLocate = myPoolIdx >= 0 && !onCurrentView;
        btnLocateMe.style.display = showLocate ? 'inline-block' : 'none';
        btnLocateMe.dataset.targetPage = String(myPage);
      }
    } else {
      myChipEl.style.display = 'none';
      if (btnLocateMe) btnLocateMe.style.display = 'none';
    }
  }

  // Pagination Bar Controls
  const paginationBar = document.getElementById('ledgerPaginationBar');
  const paginationInfo = document.getElementById('ledgerPaginationInfo');
  const btnPrev = document.getElementById('btnLedgerPrev');
  const btnNext = document.getElementById('btnLedgerNext');
  const btnToggleAll = document.getElementById('btnLedgerToggleAll');

  if (paginationBar) {
    if (totalFiltered > pageSize && !query) {
      paginationBar.style.display = 'flex';
      if (paginationInfo) {
        paginationInfo.textContent = `Showing ${startIdx + 1}–${endIdx} of ${totalFiltered} members`;
      }
      if (btnPrev) btnPrev.disabled = state.ledgerShowAll || state.ledgerPage <= 1;
      if (btnNext) btnNext.disabled = state.ledgerShowAll || state.ledgerPage >= totalPages;
      if (btnToggleAll) {
        btnToggleAll.textContent = state.ledgerShowAll ? `Show Top ${pageSize}` : `Show All (${totalFiltered})`;
      }
    } else {
      paginationBar.style.display = 'none';
    }
  }

  const colSpanCount = 8;

  if (!filtered.length) {
    let emptyMsg = 'No members match the current search or filters.';
    const hasFilter = Boolean(query) || roleFilter !== 'all' || classFilter !== 'all';
    if (!hasFilter && !activeCount) {
      emptyMsg = 'Season standings are awaiting first awards! Complete bounties or attend guild raids to claim #1 on the Ledger.';
    }
    const resetBtnHtml = hasFilter
      ? `<div style="margin-top:0.75rem;"><button type="button" class="btn-secondary btn-sm" id="btnResetLedgerFilters">Clear Search &amp; Filters</button></div>`
      : '';
    leaderboardTbody.innerHTML = `<tr><td colspan="${colSpanCount}" style="text-align: center; color: var(--gold-200); padding: 2.5rem 1.25rem; font-family: var(--font-serif);">${emptyMsg}${resetBtnHtml}</td></tr>`;
    if (mobileLeaderboardList) {
      mobileLeaderboardList.innerHTML = `<div style="text-align: center; color: var(--gold-200); padding: 2.5rem 1rem; font-family: var(--font-serif);">${emptyMsg}${resetBtnHtml}</div>`;
    }
    document.querySelectorAll('#btnResetLedgerFilters').forEach(btn => {
      btn.addEventListener('click', () => {
        state.ledgerRoleFilter = 'all';
        state.ledgerClassFilter = 'all';
        state.ledgerPage = 1;
        if (searchLeaderboard) searchLeaderboard.value = '';
        if (clearBtn) clearBtn.style.display = 'none';
        const roleFiltersEl = document.getElementById('ledgerRoleFilters');
        if (roleFiltersEl) {
          roleFiltersEl.querySelectorAll('.seg-pill').forEach(p => {
            p.classList.toggle('active', p.getAttribute('data-role') === 'all');
          });
        }
        const classSel = document.getElementById('filterLeaderboardClass');
        if (classSel) classSel.value = 'all';
        renderLeaderboard();
      });
    });
    return;
  }

  // 1. Render Desktop Table (>= 768px)
  leaderboardTbody.innerHTML = displayedRows.map(({ w, isHidden, isZero, isZeroRecipeMatch, rankNumber, prim, charMatch }) => {
    const rankDisplay = rankNumber !== null ? `#${rankNumber}` : '—';
    const rankTopCls = (rankNumber !== null && rankNumber <= 3) ? ` rank-top-${rankNumber}` : '';

    const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
    const handle = w.username ? `@${w.username}` : '';
    const avatarUrl = getDiscordAvatarUrl(w.discordId, w.avatarHash, 64);

    const rankTitle = resolveRankTitle(w.rankTier || 0);

    // Resolve character, level, professions, and target key for Character Armory modal
    const charName = prim.name;
    const charClass = prim.charClass || 'Warrior';
    const charRole = prim.charRole || 'DPS';
    const classCss = `class-${charClass.toLowerCase().replace(/\s+/g, '-')}`;
    const targetCharKey = (charMatch?.key || prim.key || '');
    const profSummary = formatProfessionsBrief(prim.professions, 2);

    const matchedAlt = (charMatch && charMatch.isAlt) ? charMatch.char : null;
    const matchedAltProf = matchedAlt ? formatProfessionsBrief(matchedAlt.professions, 2) : '';
    const recipeHits = charMatch?.recipeMatches || [];
    const topRec = recipeHits[0] || null;
    const isRecipeOnlyMatch = Boolean(topRec && !charMatch?.metaMatch);

    const lvPill = prim.level ? `<span class="ledger-char-lv">Lv ${escapeHtml(String(prim.level))}</span>` : '';
    const verifiedDot = prim.armoryVerified ? `<span class="armory-verified-dot" title="Verified on WoW: Forever Armory">&#10003;</span>` : '';
    const altPill = prim.altCount > 0 ? `<span class="ledger-alt-count" title="${prim.altCount} additional character${prim.altCount > 1 ? 's' : ''} linked">+${prim.altCount}</span>` : '';

    let charSublineHtml = '';
    if (topRec) {
      const recCharKey = topRec.key || targetCharKey;
      const recCharName = topRec.char?.name || charName;
      const extraRecCount = recipeHits.length - 1;
      const extraLabel = extraRecCount > 0 ? ` <span class="ledger-rec-more">(+${extraRecCount})</span>` : '';
      const charPrefix = topRec.isAlt ? `Alt: <strong>${escapeHtml(recCharName)}</strong> &bull; ` : '';
      charSublineHtml = `<button type="button" class="ledger-recipe-match-btn" onclick="event.stopPropagation(); inspectMemberRecipeMatch('${w.discordId}', '${escapeAttr(recCharKey)}', '${escapeAttr(rawQuery)}')" title="Open ${escapeAttr(recCharName)}'s Recipes &amp; Reps filtered to ${escapeAttr(rawQuery)}">${charPrefix}Knows: <strong>${escapeHtml(topRec.name)}</strong>${topRec.profession ? ` (${escapeHtml(topRec.profession)})` : ''}${extraLabel}</button>`;
    } else if (matchedAlt) {
      charSublineHtml = `<button type="button" class="ledger-char-match-btn" onclick="event.stopPropagation(); inspectMemberProfile('${w.discordId}', '${escapeAttr(charMatch.key)}')" title="Open ${escapeAttr(matchedAlt.name)}'s Character Armory">Alt match: <strong>${escapeHtml(matchedAlt.name)}</strong>${matchedAltProf ? ` &bull; ${escapeHtml(matchedAltProf)}` : ''}</button>`;
    } else if (profSummary) {
      charSublineHtml = `<div class="ledger-char-profs" title="${escapeAttr(prim.professions)}">${escapeHtml(profSummary)}</div>`;
    }

    const charDisplay = charName
      ? `<div class="ledger-char-cell">
           <button type="button" class="ledger-char-armory-btn" onclick="event.stopPropagation(); inspectMemberProfile('${w.discordId}', '${escapeAttr(prim.key || '')}')" title="View ${escapeAttr(charName)}'s Armory (Level, Gear &amp; Professions)">
             <span class="class-badge ${classCss}">${escapeHtml(charName)}</span>
             ${lvPill}${verifiedDot}${altPill}
           </button>
           ${charSublineHtml}
         </div>`
      : `<span class="ledger-no-char">No character</span>`;

    const roleCss = (charRole || 'dps').toLowerCase();
    const roleDisplay = charName
      ? `<span class="role-pill ${roleCss}">${escapeHtml(charRole)}</span>`
      : `<span style="color:var(--text-dim); font-size:0.8rem;">—</span>`;

    const rowActionCall = isRecipeOnlyMatch
      ? `inspectMemberRecipeMatch('${w.discordId}', '${escapeAttr(topRec.key || targetCharKey)}', '${escapeAttr(rawQuery)}')`
      : `inspectMemberProfile('${w.discordId}', '${escapeAttr(targetCharKey)}')`;

    const armoryActionBtn = charName
      ? `<button type="button" class="btn-ledger-armory" onclick="event.stopPropagation(); ${rowActionCall}" title="Open ${escapeAttr(name)}'s Character Armory">Armory &rsaquo;</button>`
      : `<button type="button" class="btn-ledger-armory is-muted" onclick="event.stopPropagation(); inspectMemberProfile('${w.discordId}')" title="Open ${escapeAttr(name)}'s Member Profile">Profile &rsaquo;</button>`;

    const statusBadge = isZeroRecipeMatch
      ? `<span class="badge-crafter-match">Crafter</span>`
      : (isZero ? `<span class="badge-zero-bones">0 Bones</span>` : '');

    const isSelf = Boolean(state.user?.id && w.discordId === state.user.id);
    const rowClassAttr = isSelf ? 'class="is-self-row"' : '';

    return `
      <tr ${rowClassAttr} onclick="${rowActionCall}" title="Click to open ${escapeAttr(name)}'s Character Armory (Level, Gear &amp; Professions)">
        <td class="table-rank-cell${rankTopCls}">${rankDisplay}</td>
        <td>
          <div class="member-cell">
            <div class="ledger-avatar-pair">
              <img src="${avatarUrl}" class="table-avatar" alt="${escapeAttr(name)}" onerror="this.onerror=null;this.src='assets/favicon.svg';">
              ${buildLedgerCharacterHeadshotHtml(prim, 'desktop')}
            </div>
            <div>
              <div style="font-weight: 700; color: var(--gold-100); display: flex; align-items: center; flex-wrap: wrap;">
                ${escapeHtml(name)} ${statusBadge}
              </div>
              <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(handle)}</div>
            </div>
          </div>
        </td>
        <td>${charDisplay}</td>
        <td>${roleDisplay}</td>
        <td><span class="card-badge economy">${escapeHtml(rankTitle)}</span></td>
        <td style="font-weight: 700; color: var(--gold-300);">${(w.spendableBones || 0).toLocaleString()}</td>
        <td style="font-weight: 700; color: var(--amber);">${(w.boneScore || 0).toLocaleString()}</td>
        <td class="col-inspect-chevron">${armoryActionBtn}</td>
      </tr>
    `;
  }).join('');

  // 2. Render Mobile Roster Stream (< 768px)
  if (mobileLeaderboardList) {
    mobileLeaderboardList.innerHTML = displayedRows.map(({ w, isZero, isZeroRecipeMatch, rankNumber, prim, charMatch }) => {
      const rankNum = rankNumber !== null ? `#${rankNumber}` : '—';
      const rankHighlightClass = rankNumber !== null && rankNumber <= 3 ? ` rank-${rankNumber}` : '';

      const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
      const avatarUrl = getDiscordAvatarUrl(w.discordId, w.avatarHash, 64);

      const charName = prim.name;
      const charClass = prim.charClass || 'Warrior';
      const charRole = prim.charRole || 'DPS';
      const classCss = `class-${charClass.toLowerCase().replace(/\s+/g, '-')}`;
      const roleCss = (charRole || 'dps').toLowerCase();
      const targetCharKey = (charMatch?.key || prim.key || '');
      const profSummary = formatProfessionsBrief(prim.professions, 2);

      const matchedAlt = (charMatch && charMatch.isAlt) ? charMatch.char : null;
      const matchedAltProf = matchedAlt ? formatProfessionsBrief(matchedAlt.professions, 2) : '';
      const recipeHits = charMatch?.recipeMatches || [];
      const topRec = recipeHits[0] || null;
      const isRecipeOnlyMatch = Boolean(topRec && !charMatch?.metaMatch);

      const mobLvPill = prim.level ? `<span class="ledger-char-lv">Lv ${escapeHtml(String(prim.level))}</span>` : '';
      const mobAltPill = prim.altCount > 0 ? `<span class="ledger-alt-count">+${prim.altCount}</span>` : '';
      let mobileProfsLine = '';
      if (topRec) {
        const recCharKey = topRec.key || targetCharKey;
        const recCharName = topRec.char?.name || charName;
        const extraRecCount = recipeHits.length - 1;
        const extraLabel = extraRecCount > 0 ? ` (+${extraRecCount})` : '';
        const charPrefix = topRec.isAlt ? `Alt: <strong>${escapeHtml(recCharName)}</strong> &bull; ` : '';
        mobileProfsLine = `<button type="button" class="mobile-recipe-match-badge" onclick="event.stopPropagation(); inspectMemberRecipeMatch('${w.discordId}', '${escapeAttr(recCharKey)}', '${escapeAttr(rawQuery)}')">${charPrefix}Knows: <strong>${escapeHtml(topRec.name)}</strong>${extraLabel}</button>`;
      } else if (matchedAlt) {
        mobileProfsLine = `<div class="mobile-roster-profs">Alt match: <strong>${escapeHtml(matchedAlt.name)}</strong>${matchedAltProf ? ` &bull; ${escapeHtml(matchedAltProf)}` : ''}</div>`;
      } else if (profSummary) {
        mobileProfsLine = `<div class="mobile-roster-profs">${escapeHtml(profSummary)}</div>`;
      }

      const statusBadge = isZeroRecipeMatch
        ? `<span class="badge-crafter-match">Crafter</span>`
        : (isZero ? `<span class="badge-zero-bones">0 Bones</span>` : '');

      const isSelf = Boolean(state.user?.id && w.discordId === state.user.id);
      const cardClass = ['mobile-roster-card', isSelf ? 'is-self-row' : ''].filter(Boolean).join(' ');

      const mobCardAction = isRecipeOnlyMatch
        ? `inspectMemberRecipeMatch('${w.discordId}', '${escapeAttr(topRec.key || targetCharKey)}', '${escapeAttr(rawQuery)}')`
        : `inspectMemberProfile('${w.discordId}', '${escapeAttr(targetCharKey)}')`;

      return `
        <div class="${cardClass}" data-discord-id="${escapeAttr(w.discordId)}" onclick="${mobCardAction}">
          <div style="display: flex; align-items: center; gap: 0.65rem;">
            <div class="mobile-roster-rank${rankHighlightClass}">${rankNum}</div>
            <div class="ledger-avatar-pair">
              <img src="${avatarUrl}" class="mobile-roster-avatar" alt="${escapeAttr(name)}" onerror="this.onerror=null;this.src='assets/favicon.svg';">
              ${buildLedgerCharacterHeadshotHtml(prim, 'mobile')}
            </div>
            <div class="mobile-roster-info">
              <div class="mobile-roster-name" style="display: flex; align-items: center; flex-wrap: wrap;">
                ${escapeHtml(name)} ${statusBadge}
              </div>
              <div class="mobile-roster-meta">
                ${charName
                  ? `<span class="class-badge ${classCss}" style="padding:0.1rem 0.35rem; font-size:0.7rem;">${escapeHtml(charName)}</span>${mobLvPill}<span class="role-pill ${roleCss}">${escapeHtml(charRole)}</span>${mobAltPill}`
                  : `<span style="color:var(--text-dim);">No character</span>`
                }
              </div>
              ${mobileProfsLine}
            </div>
            <div class="mobile-roster-score">
              <span class="score-num">${(w.boneScore || 0).toLocaleString()}</span>
              <span class="score-label">Score</span>
              <span class="mobile-armory-pill ${charName ? '' : 'is-muted'}">${charName ? 'Armory &rsaquo;' : 'View &rsaquo;'}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  backfillMissingLedgerHeadshots(displayedRows);
}

window.inspectMemberRecipeMatch = function(discordId, preferredCharKey = null, recipeQuery = '') {
  return window.inspectMemberProfile(discordId, preferredCharKey || null, {
    initialTab: 'profs',
    initialRecipeQuery: String(recipeQuery || '')
  });
};

/**
 * Inspect Member Profile & Character Armory Modal (Click from Leaderboard)
 */
window.inspectMemberProfile = function(discordId, preferredCharKey = null, armoryOptions = null) {
  const w = state.bseState?.wallets?.[discordId];
  if (!w) return;

  if (window.BSEArmory?.renderMemberProfileModal) {
    window.BSEArmory.renderMemberProfileModal(discordId, w, preferredCharKey || null, armoryOptions || null);
    return;
  }

  const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
  const handle = w.username ? `@${w.username}` : '';
  const avatarUrl = getDiscordAvatarUrl(w.discordId, w.avatarHash, 128);
  const rankTitle = resolveRankTitle(w.rankTier || 0);
  const chars = w.characters || [];

  let charactersHtml = '';
  if (!chars.length) {
    if (w.primaryCharacter) {
      charactersHtml = `
        <div class="character-card-item">
          <div>
            <span class="class-badge class-warrior">${w.primaryCharacter}</span>
            <span style="font-size:0.75rem; color:var(--text-muted); margin-left:0.5rem;">Classic Character</span>
          </div>
          <span class="char-pill" style="font-size:0.7rem;">PRIMARY</span>
        </div>
      `;
    } else {
      charactersHtml = `<p style="color:var(--text-dim); font-size:0.85rem; text-align:center; padding:1rem;">This member hasn't linked any WoW characters yet.</p>`;
    }
  } else {
    charactersHtml = chars.map(c => {
      const classCss = `class-${(c.class || 'warrior').toLowerCase().replace(/\s+/g, '-')}`;
      const roleCss = (c.role || 'dps').toLowerCase();
      const profs = (c.professions || '').split(',').map(p => p.trim()).filter(Boolean);
      const profTags = profs.map(p => `<span class="char-pill" style="font-size:0.7rem; color:var(--text-muted);">${p}</span>`).join(' ');

      return `
        <div class="character-card-item">
          <div style="display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
            <span class="class-badge ${classCss}">${c.name}</span>
            <span class="role-pill ${roleCss}">${c.role || 'DPS'}</span>
            ${c.isPrimary ? '<span class="char-pill" style="font-size:0.65rem;">PRIMARY</span>' : ''}
          </div>
          ${profTags ? `<div style="margin-top:0.35rem; width:100%; display:flex; gap:0.35rem; flex-wrap:wrap;">${profTags}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  const noteHtml = w.guildNote
    ? `<div class="guild-note-card">"${w.guildNote}"</div>`
    : `<div style="color:var(--text-dim); font-size:0.85rem; font-style:italic; margin:0.5rem 0;">No public guild note provided yet.</div>`;

  const modalBody = document.getElementById('memberProfileModalBody');
  modalBody.innerHTML = `
    <div class="member-profile-header">
      <img src="${avatarUrl}" class="member-profile-avatar" alt="${escapeAttr(name)}" onerror="this.onerror=null;this.src='assets/favicon.svg';">
      <div>
        <h3 style="color: var(--gold-100); font-size: 1.3rem; margin-bottom: 0.15rem;">${name}</h3>
        <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 0.5rem;">${handle} &bull; <span class="card-badge economy">${rankTitle}</span></div>
        <div style="display: flex; gap: 1.25rem; flex-wrap: wrap;">
          <div><span style="font-size:0.7rem; color:var(--text-muted); display:block; text-transform:uppercase;">Spendable Bones</span> <strong style="color:var(--gold-300); font-size:1.15rem;">${(w.spendableBones || 0).toLocaleString()}</strong></div>
          <div><span style="font-size:0.7rem; color:var(--text-muted); display:block; text-transform:uppercase;">Career Score</span> <strong style="color:var(--amber); font-size:1.15rem;">${(w.boneScore || 0).toLocaleString()}</strong></div>
          <div><span style="font-size:0.7rem; color:var(--text-muted); display:block; text-transform:uppercase;">Bounties Completed</span> <strong style="color:var(--blue); font-size:1.15rem;">${(w.bountiesCompleted || 0).toLocaleString()}</strong></div>
          <div><span style="font-size:0.7rem; color:var(--text-muted); display:block; text-transform:uppercase;">Posted Bounties</span> <strong style="color:var(--legendary); font-size:1.15rem;">${(w.postedBountiesCompleted || 0).toLocaleString()}</strong></div>
        </div>
      </div>
    </div>

    <div style="margin-bottom: 1.25rem;">
      <h5 style="color: var(--gold-100); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.3rem;">Public Guild Note</h5>
      ${noteHtml}
    </div>

    <div>
      <h5 style="color: var(--gold-100); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.5rem;">Linked Characters (WoW: Forever)</h5>
      ${charactersHtml}
    </div>
  `;

  state.inspectedMemberId = discordId;
  document.getElementById('modalMemberProfile').classList.add('active');
};

function resolveRankTitle(rankTier = 0) {
  const ranks = state.bseState?.ranks || [];
  const found = ranks.find(r => r.tier === rankTier);
  return found ? found.title : (ranks[0]?.title || 'Initiate');
}

function resolveClientTithingConfig(configOrState = null) {
  const raw = (configOrState && typeof configOrState === 'object')
    ? ('config' in configOrState ? configOrState.config?.tithing : configOrState)
    : state.bseState?.config?.tithing;

  const goldAmount = Number(raw?.goldAmount);
  const bonesAmount = Number(raw?.bonesAmount);
  const validGold = Number.isFinite(goldAmount) && goldAmount > 0 ? Number(goldAmount.toFixed(6)) : 1;
  const validBones = Number.isFinite(bonesAmount) && bonesAmount > 0 ? Number(bonesAmount.toFixed(6)) : 1;

  return {
    goldAmount: validGold,
    bonesAmount: validBones,
    ratio: validBones / validGold
  };
}

function formatClientTithingNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return Number(num.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function formatClientTithingRate(configOrState = null, currencyName = 'Bones') {
  const cfg = resolveClientTithingConfig(configOrState);
  const goldStr = formatClientTithingNumber(cfg.goldAmount);
  const bonesStr = formatClientTithingNumber(cfg.bonesAmount);
  const unitLabel = String(currencyName || 'Bones').toLowerCase() === 'bones'
    ? (Math.abs(cfg.bonesAmount - 1) < 1e-9 ? 'Bone' : 'Bones')
    : currencyName;
  return `${goldStr} Gold = ${bonesStr} ${unitLabel}`;
}

function calculateClientTithingBones(goldDonated, configOrState = null) {
  const cfg = resolveClientTithingConfig(configOrState);
  const gold = Number(goldDonated);
  if (!Number.isFinite(gold) || gold <= 0) return 0;
  return Math.max(0, Math.floor((gold * cfg.bonesAmount) / cfg.goldAmount + 1e-9));
}

function getClientMinimumGoldForOneBone(configOrState = null) {
  const cfg = resolveClientTithingConfig(configOrState);
  return cfg.goldAmount / cfg.bonesAmount;
}

function deriveClientTithingPairFromConstant(kValue) {
  const k = Number(kValue);
  if (!Number.isFinite(k) || k <= 0) {
    return { goldAmount: 1, bonesAmount: 1 };
  }
  if (k < 1) {
    const inv = 1 / k;
    const roundedInv = Math.round(inv);
    if (roundedInv >= 1 && Math.abs(inv - roundedInv) < 1e-6) {
      return { goldAmount: roundedInv, bonesAmount: 1 };
    }
    for (let denom = 2; denom <= 100; denom++) {
      const scaled = k * denom;
      const roundedScaled = Math.round(scaled);
      if (roundedScaled >= 1 && Math.abs(scaled - roundedScaled) < 1e-6) {
        return { goldAmount: denom, bonesAmount: roundedScaled };
      }
    }
  }
  return { goldAmount: 1, bonesAmount: Number(k.toFixed(6)) };
}

/**
 * Guest Onboarding Hero & Sidebar Guide Navigation
 */
function setupOnboardingAndGuide() {
  document.getElementById('btnDismissOnboarding')?.addEventListener('click', () => {
    state.onboardingDismissed = true;
    try {
      sessionStorage.setItem('bse_onboarding_dismissed', '1');
    } catch (_) {}
    if (guestOnboardingHero) guestOnboardingHero.style.display = 'none';
  });

  document.getElementById('btnHeroBrowseBounties')?.addEventListener('click', () => {
    switchTab('bounties');
  });

  document.getElementById('btnHeroHowToSpend')?.addEventListener('click', () => {
    switchTab('faq');
  });

  document.getElementById('btnSidebarQuickGuide')?.addEventListener('click', () => {
    switchTab('faq');
  });
}

const BASE_CONTRACT_COST = 10;
const RANK_CONTRACT_DISCOUNT = 2;

function getSortedClientRanks() {
  const rawRanks = Array.isArray(state.bseState?.ranks) && state.bseState.ranks.length > 0
    ? state.bseState.ranks
    : [
        { tier: 0, title: 'Rank 1', costBones: 0 },
        { tier: 1, title: 'Rank 2', costBones: 25 },
        { tier: 2, title: 'Rank 3', costBones: 75 },
        { tier: 3, title: 'Rank 4', costBones: 150 },
        { tier: 4, title: 'Rank 5', costBones: 300 },
        { tier: 5, title: 'Rank 6', costBones: 500 }
      ];
  return [...rawRanks].sort((a, b) => Number(a.tier ?? 0) - Number(b.tier ?? 0));
}

function getClientRankIndex(rankTier = 0) {
  const sorted = getSortedClientRanks();
  const parsed = Number(rankTier);
  const safeTier = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  const idx = sorted.findIndex(r => Number(r.tier) === safeTier);
  return idx >= 0 ? idx : safeTier;
}

function calculateClientBountyCreationCost(rankTier = 0) {
  const step = getClientRankIndex(rankTier);
  return Math.max(0, BASE_CONTRACT_COST - RANK_CONTRACT_DISCOUNT * step);
}

function getClientBountyEscrowBones(bounty) {
  if (!bounty || typeof bounty !== 'object') return 0;
  if (bounty.escrowBones !== undefined && bounty.escrowBones !== null) {
    return Math.max(0, Number(bounty.escrowBones) || 0);
  }
  if (bounty.baseRewardBones !== undefined && bounty.baseRewardBones !== null) {
    return Math.max(0, Number(bounty.baseRewardBones) || 0);
  }
  return Math.max(0, Number(bounty.rewardBones) || 0);
}

function renderFaqRankCostGrid() {
  const grid = document.getElementById('faqRankCostGrid');
  if (!grid) return;

  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const sorted = getSortedClientRanks();
  const displayCount = Math.max(sorted.length, 6);
  const userIdx = state.user?.authenticated ? getClientRankIndex(state.user.rankTier || 0) : -1;

  const tiles = [];
  for (let i = 0; i < displayCount; i++) {
    const rankObj = sorted[i];
    const label = rankObj?.title ? rankObj.title : `Rank ${i + 1}`;
    const cost = Math.max(0, BASE_CONTRACT_COST - RANK_CONTRACT_DISCOUNT * i);
    const isFree = cost === 0;
    const isCurrent = userIdx === i;
    const cls = ['rank-cost-tile', isFree ? 'is-free' : '', isCurrent ? 'is-current-rank' : ''].filter(Boolean).join(' ');
    tiles.push(`
      <div class="${cls}">
        <span class="rank-label">${escapeHtml(label)}</span>
        <span class="rank-fee">${isFree ? 'Free' : `${cost} ${escapeHtml(currName)}`}</span>
        ${isCurrent ? `<span class="rank-your-pill">Your Rank</span>` : ''}
      </div>
    `);
  }
  grid.innerHTML = tiles.join('');
}

function syncRequestBountyModalSummary() {
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const userTier = state.user?.rankTier || 0;
  const rankName = resolveRankTitle(userTier);
  const creationCost = calculateClientBountyCreationCost(userTier);
  const spendable = state.user?.spendableBones || 0;
  const contractType = document.getElementById('reqContractType')?.value === 'kill' ? 'kill' : 'help';

  const rankEl = document.getElementById('reqBountyRankName');
  if (rankEl) rankEl.textContent = rankName;

  const costEl = document.getElementById('reqBountyCreationCost');
  if (costEl) {
    costEl.textContent = creationCost === 0 ? `Free (0 ${currName})` : `${creationCost} ${currName}`;
    costEl.classList.toggle('free', creationCost === 0);
    costEl.classList.toggle('gold', creationCost > 0);
  }

  const payoutEl = document.getElementById('reqBountyPayoutSummary');
  if (payoutEl) {
    payoutEl.textContent = contractType === 'kill'
      ? `1 ${currName === 'Bones' ? 'Bone' : currName} / kill (up to 10 ${currName})`
      : `+5 ${currName} on completion`;
  }

  const balEl = document.getElementById('reqBountyUserBalance');
  if (balEl) balEl.textContent = `${spendable.toLocaleString()} ${currName}`;

  const insufficient = spendable < creationCost;
  const msgEl = document.getElementById('reqBountyInsufficientMsg');
  if (msgEl) {
    if (insufficient) {
      const shortBy = creationCost - spendable;
      msgEl.style.display = 'block';
      msgEl.textContent = `Need ${shortBy} more ${currName} to post a contract at ${rankName} (${creationCost} ${currName} fee).`;
    } else {
      msgEl.style.display = 'none';
      msgEl.textContent = '';
    }
  }

  const submitBtn = document.getElementById('btnSubmitRequestBountyExecute');
  if (submitBtn) {
    submitBtn.disabled = insufficient;
    submitBtn.textContent = creationCost > 0
      ? `Submit & Escrow ${creationCost} ${currName}`
      : 'Submit Free Contract';
  }
}

function openRequestBountyModal() {
  if (!state.user || !state.user.authenticated) {
    showToast('Please sign in with Discord to post a contract.');
    return;
  }
  const titleEl = document.getElementById('reqBountyTitle');
  if (titleEl) titleEl.value = '';
  const typeEl = document.getElementById('reqContractType');
  if (typeEl) typeEl.value = 'help';
  const descEl = document.getElementById('reqBountyDesc');
  if (descEl) descEl.value = '';
  syncRequestBountyModalSummary();
  document.getElementById('modalRequestBounty')?.classList.add('active');
}

/**
 * Update Interactive Action Footers on How to Spend Tab
 */
function updateFaqSpendActions() {
  const hintEl = document.getElementById('faqPromoteStatusHint');
  const btnPromote = document.getElementById('btnFaqPromoteRank');
  const btnBrowse = document.getElementById('btnFaqBrowseBounties');
  const btnContract = document.getElementById('btnFaqRequestContract');

  if (btnBrowse) {
    btnBrowse.onclick = () => switchTab('bounties');
  }

  if (btnContract) {
    btnContract.onclick = () => openRequestBountyModal();
  }

  if (!hintEl || !btnPromote) return;

  if (!state.user?.authenticated) {
    hintEl.textContent = 'Sign in with Discord to view your rank eligibility.';
    btnPromote.textContent = 'Sign In to Promote';
    btnPromote.disabled = false;
    btnPromote.onclick = () => {
      window.location.href = '/api/auth/discord';
    };
    return;
  }

  const ranks = state.bseState?.ranks || [
    { tier: 0, title: 'Initiate', costBones: 0 },
    { tier: 1, title: 'Dune Scavenger', costBones: 25 },
    { tier: 2, title: 'Wasteland Raider', costBones: 75 },
    { tier: 3, title: 'Shadow Broker', costBones: 150 },
    { tier: 4, title: 'Exalted Broker', costBones: 300 }
  ];
  const currentTier = state.user?.rankTier || 0;
  const currentRank = ranks.find(r => r.tier === currentTier) || ranks[0];
  const nextRank = ranks.find(r => r.tier === currentTier + 1) || null;
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const spendable = state.user?.spendableBones || 0;

  if (!nextRank) {
    hintEl.textContent = `Current Rank: ${currentRank.title} (Maximum tier reached)`;
    btnPromote.textContent = 'Max Rank Reached';
    btnPromote.disabled = true;
    btnPromote.onclick = null;
    return;
  }

  const needed = Math.max(0, (nextRank.costBones || 0) - spendable);
  hintEl.textContent = needed === 0
    ? `Ready! Next: ${nextRank.title} (${nextRank.costBones} ${currName})`
    : `Current: ${currentRank.title} · Need ${needed} more ${currName} for ${nextRank.title}`;
  btnPromote.textContent = `Promote to ${nextRank.title}`;
  btnPromote.disabled = false;
  btnPromote.onclick = () => openRankPromoteModal(nextRank);
}

/**
 * Setup Bounty Board Search & Category Chip Filters
 */
function setupBountyBoardControls() {
  const searchInput = document.getElementById('searchBounties');
  const categoryBar = document.getElementById('bountiesCategoryFilters');

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      state.bountySearchQuery = searchInput.value;
      renderBounties();
    });
  }

  if (categoryBar) {
    categoryBar.addEventListener('click', (e) => {
      const chip = e.target.closest('.category-chip[data-category]');
      if (!chip) return;
      state.bountyCategoryFilter = chip.getAttribute('data-category') || 'all';
      renderBounties();
    });
  }

  if (bountiesGrid) {
    bountiesGrid.addEventListener('click', (e) => {
      if (e.target.closest('#btnResetBountyFilters')) {
        state.bountyCategoryFilter = 'all';
        state.bountySearchQuery = '';
        if (searchInput) searchInput.value = '';
        renderBounties();
      }
    });
  }
}

/**
 * Render Bounty Board
 */
function renderBounties() {
  if (!state.bseState || !bountiesGrid) return;
  const bounties = (state.bseState.bounties || []).filter(b => (b.status || 'active') === 'active');
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const tithingCfg = resolveClientTithingConfig();
  const tithingRateStr = formatClientTithingRate(tithingCfg, currName);

  // Toggle Request a Bounty button for logged-in members
  const reqBtn = document.getElementById('btnOpenRequestBountyModal');
  if (reqBtn) {
    reqBtn.style.display = state.user?.authenticated ? 'inline-flex' : 'none';
  }

  // Dynamic Category Filter Chips
  const categoryBar = document.getElementById('bountiesCategoryFilters');
  const searchQuery = (state.bountySearchQuery || document.getElementById('searchBounties')?.value || '').trim().toLowerCase();

  const guildCount = bounties.filter(b => !b.creatorId).length;
  const contractsCount = bounties.filter(b => Boolean(b.creatorId)).length;

  const categoryCounts = new Map();
  bounties.forEach(b => {
    const cat = b.category || 'Guild';
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  });

  const preferredOrder = ['Raid', 'Dungeon', 'Economy', 'Crafting', 'PvP', 'Guild', 'General'];
  const orderedCategories = [
    ...preferredOrder.filter(cat => categoryCounts.has(cat)),
    ...Array.from(categoryCounts.keys()).filter(cat => !preferredOrder.includes(cat))
  ];

  const chips = [
    { key: 'all', label: 'All', count: bounties.length },
    { key: 'guild', label: 'Guild Bounties', count: guildCount },
    ...(contractsCount > 0 ? [{ key: 'contracts', label: 'Player Contracts', count: contractsCount }] : []),
    ...orderedCategories.map(cat => ({ key: `cat:${cat}`, label: cat, count: categoryCounts.get(cat) }))
  ];

  if (!chips.some(ch => ch.key === state.bountyCategoryFilter)) {
    state.bountyCategoryFilter = 'all';
  }

  if (categoryBar) {
    if (!bounties.length) {
      categoryBar.innerHTML = '';
    } else {
      categoryBar.innerHTML = chips.map(ch => `
        <button type="button" class="category-chip ${state.bountyCategoryFilter === ch.key ? 'active' : ''}" data-category="${escapeAttr(ch.key)}">
          <span>${escapeHtml(ch.label)}</span>
          <span class="category-chip-count">${ch.count}</span>
        </button>
      `).join('');
    }
  }

  // Filter bounties by active chip and search query
  const filteredBounties = bounties.filter(b => {
    if (state.bountyCategoryFilter === 'guild' && b.creatorId) return false;
    if (state.bountyCategoryFilter === 'contracts' && !b.creatorId) return false;
    if (state.bountyCategoryFilter.startsWith('cat:')) {
      const targetCat = state.bountyCategoryFilter.slice(4).toLowerCase();
      if ((b.category || 'Guild').toLowerCase() !== targetCat) return false;
    }

    if (!searchQuery) return true;
    const haystack = [
      b.title,
      b.description,
      b.category,
      b.creatorNickname,
      b.creatorUsername
    ].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(searchQuery);
  });

  // Pin active Guild Tithing bounty in Spotlight when it matches filters
  const spotlightTithing = filteredBounties.find(b => b.bountyType === 'tithing') || null;
  const showSpotlight = Boolean(spotlightTithing);
  const spotlightEl = document.getElementById('bountiesSpotlight');

  if (spotlightEl) {
    if (showSpotlight) {
      const spotlightBonuses = (spotlightTithing.bonuses && spotlightTithing.bonuses.length)
        ? `<div style="display: flex; flex-wrap: wrap; margin-top: 0.45rem;">${spotlightTithing.bonuses.map(bonus => `
            <span class="bounty-bonus-pill">⭐ ${escapeHtml(bonus.description)} (<strong>+${bonus.bonusBones} ${escapeHtml(currName)}</strong>)</span>
          `).join('')}</div>`
        : '';

      spotlightEl.style.display = 'block';
      spotlightEl.innerHTML = `
        <div class="bounty-spotlight-card">
          <div class="spotlight-content">
            <div class="spotlight-badges">
              <span class="spotlight-kicker">Featured · Guild Vault Exchange</span>
              <span class="card-badge ${(spotlightTithing.category || 'Economy').toLowerCase()}">${escapeHtml(spotlightTithing.category || 'Economy')}</span>
            </div>
            <h4>${escapeHtml(spotlightTithing.title || 'Guild Tithing')}</h4>
            <p>${escapeHtml(spotlightTithing.description || `Donate Gold directly to the Guild Bank Vault and automatically calculate your ${currName} payout.`)}</p>
            ${spotlightBonuses}
          </div>
          <div class="spotlight-cta-box">
            <div class="tithing-rate-badge">${escapeHtml(tithingRateStr)}</div>
            <button type="button" class="btn-primary" onclick="openClaimModal('${escapeAttr(spotlightTithing.id)}')">Donate &amp; Claim ${escapeHtml(currName)}</button>
          </div>
        </div>
      `;
    } else {
      spotlightEl.style.display = 'none';
      spotlightEl.innerHTML = '';
    }
  }

  // Exclude pinned spotlight bounty from main grid so it never duplicates
  const gridBounties = showSpotlight
    ? filteredBounties.filter(b => b.id !== spotlightTithing.id)
    : filteredBounties;

  if (!showSpotlight && !gridBounties.length) {
    const hasFilter = bounties.length > 0 && (state.bountyCategoryFilter !== 'all' || Boolean(searchQuery));
    bountiesGrid.innerHTML = hasFilter
      ? `<div class="bounty-empty-state">
           <div>No active bounties or contracts match your current filter.</div>
           <button type="button" class="btn-secondary btn-sm" id="btnResetBountyFilters" style="margin-top: 0.75rem;">Reset Filters</button>
         </div>`
      : `<div class="bounty-empty-state">No active bounties posted right now. Check back after the next raid notice or post a Player Contract!</div>`;
    return;
  }

  bountiesGrid.innerHTML = gridBounties.map(b => {
    const badgeClass = (b.category || 'General').toLowerCase();
    const isPlayerSponsored = Boolean(b.creatorId);
    const isTithing = b.bountyType === 'tithing';
    const sponsorName = b.creatorNickname || b.creatorUsername || 'Guild Member';

    const rewardBadgeHtml = isTithing
      ? `<div class="tithing-rate-badge">${escapeHtml(tithingRateStr)}</div>`
      : `<div class="card-reward">+${(b.rewardBones || 0).toLocaleString()} ${escapeHtml(currName)}</div>`;

    const tithingBoardBoxHtml = isTithing ? `
      <div class="tithing-board-box">
        <div><strong>Guild Vault Exchange Rate:</strong> ${escapeHtml(tithingRateStr)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem;">
          Donate Gold to the Guild Vault and enter the deposit amount on your claim &mdash; your ${escapeHtml(currName)} payout is calculated automatically.
        </div>
      </div>
    ` : '';

    const bonusesHtml = (b.bonuses && b.bonuses.length) ? `
      <div class="bounty-bonuses-box">
        <div style="font-size: 0.7rem; color: var(--gold-300); font-weight: 700; text-transform: uppercase;">Optional Bonus Objectives:</div>
        <div style="display: flex; flex-wrap: wrap; margin-top: 0.2rem;">
          ${b.bonuses.map(bonus => `
            <span class="bounty-bonus-pill">⭐ ${escapeHtml(bonus.description)} (<strong>+${bonus.bonusBones} ${escapeHtml(currName)}</strong>)</span>
          `).join('')}
        </div>
      </div>
    ` : '';

    const bonusCount = Array.isArray(b.bonuses) ? b.bonuses.length : 0;
    const footerHint = isPlayerSponsored
      ? 'Escrow Protected Contract'
      : (bonusCount > 0 ? `${bonusCount} Bonus Objective${bonusCount > 1 ? 's' : ''}` : 'Guild Bounty');

    return `
      <div class="exchange-card${isPlayerSponsored ? ' is-contract' : ''}">
        <div>
          ${isPlayerSponsored ? `<div class="bounty-sponsor-tag">Sponsored by: <strong>${escapeHtml(sponsorName)}</strong></div>` : ''}
          <div class="card-top">
            <span class="card-badge ${badgeClass}">${escapeHtml(b.category || 'Guild')}</span>
            ${rewardBadgeHtml}
          </div>
          <div class="card-title">${escapeHtml(b.title)}</div>
          <div class="card-desc">${escapeHtml(b.description || '')}</div>
          ${tithingBoardBoxHtml}
          ${bonusesHtml}
        </div>
        <div class="card-footer">
          <span class="bounty-meta-hint" title="Ref ID: ${escapeAttr(b.id)}">${escapeHtml(footerHint)}</span>
          <button type="button" class="btn-primary" onclick="openClaimModal('${escapeAttr(b.id)}')">Claim Bounty</button>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * Render Exchange Shop
 */
function renderShop() {
  if (!state.bseState) return;
  const items = (state.bseState.shop || []).filter(i => i.enabled !== false);
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  if (!items.length) {
    shopGrid.innerHTML = `<div style="grid-column: 1 / -1; text-align: center; color: var(--text-dim); padding: 3rem;">The Exchange Shop is currently restocking.</div>`;
    return;
  }

  shopGrid.innerHTML = items.map(item => {
    const stockText = item.unlimitedStock
      ? 'Unlimited'
      : (item.stock > 0 ? `${item.stock} in stock` : '<strong style="color:var(--danger)">Sold Out</strong>');
    const isSoldOut = !item.unlimitedStock && item.stock <= 0;

    return `
      <div class="exchange-card">
        <div>
          <div class="card-top">
            <span class="card-badge perk">${item.category || 'Perk'}</span>
            <div class="card-reward">${(item.costBones || 0).toLocaleString()} ${currName}</div>
          </div>
          <div class="card-title">${item.title}</div>
          <div class="card-desc">${item.description || ''}</div>
        </div>
        <div class="card-footer">
          <span class="stock-indicator">${stockText}</span>
          <button class="btn-primary" ${isSoldOut ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''} onclick="openBuyModal('${item.id}')">
            ${isSoldOut ? 'Sold Out' : 'Purchase'}
          </button>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * Render Optional Additional Guild Q&A Accordion below How to Spend
 */
const LEGACY_DEFAULT_FAQ_QUESTIONS = new Set([
  'What are Bones?',
  'How does Bone Score work?',
  'How do I claim a bounty?',
  'How do shop deliveries work?'
]);

function renderFaq() {
  if (!faqAccordionContainer) return;
  const rawItems = state.bseState?.siteModules?.faq?.items || [];
  const customItems = rawItems.filter(item => {
    const q = String(item?.q || '').trim();
    return q.length > 0 && !LEGACY_DEFAULT_FAQ_QUESTIONS.has(q);
  });

  const additionalSection = document.getElementById('additionalFaqSection');
  if (!customItems.length) {
    if (additionalSection) additionalSection.style.display = 'none';
    faqAccordionContainer.innerHTML = '';
    return;
  }

  if (additionalSection) additionalSection.style.display = 'block';
  faqAccordionContainer.innerHTML = customItems.map((item, idx) => `
    <div class="faq-item ${idx === 0 ? 'active' : ''}">
      <div class="faq-question" onclick="toggleFaqAccordion(this)">
        <span>${escapeHtml(item.q)}</span>
        <span class="faq-arrow">▼</span>
      </div>
      <div class="faq-answer">
        ${escapeHtml(item.a)}
      </div>
    </div>
  `).join('');
}

window.toggleFaqAccordion = function(element) {
  const parent = element.parentElement;
  parent.classList.toggle('active');
};

/**
 * Personal Transaction History for Signed-In Member
 */
function setupHistory() {
  // Personal history listeners if needed
}

function formatAuditBadge(action) {
  if (action === 'AWARD') return { cls: 'award', text: 'Award' };
  if (action === 'DEDUCT') return { cls: 'deduct', text: 'Deduct' };
  if (action === 'BOUNTY_REWARD') return { cls: 'bounty', text: 'Bounty' };
  if (action === 'SHOP_PURCHASE') return { cls: 'purchase', text: 'Purchase' };
  if (action === 'SHOP_REFUND') return { cls: 'award', text: 'Refund' };
  if (action === 'RANK_PROMOTE' || action === 'PRESTIGE_PROMOTION') return { cls: 'purchase', text: 'Promote' };
  if (action === 'BOUNTY_REQUEST_ESCROW') return { cls: 'deduct', text: 'Escrow' };
  if (action === 'BOUNTY_REQUEST_APPROVED') return { cls: 'bounty', text: 'Sponsored' };
  if (action === 'BOUNTY_REQUEST_REFUND' || action === 'BOUNTY_ESCROW_REFUND') return { cls: 'award', text: 'Escrow Refund' };
  if (action === 'SPENDABLE_BONES_OVERRIDE') return { cls: 'adjust', text: 'Spendable Override' };
  if (action === 'LIFETIME_BONES_ADJUST') return { cls: 'adjust', text: 'Career Override' };
  if (action === 'BOUNTY_STATS_ADJUST') return { cls: 'adjust', text: 'Bounty Override' };
  if (action === 'LEDGER_CORRECTION') return { cls: 'adjust', text: 'Correction' };
  if (action === 'AUDIT_UNDO') return { cls: 'adjust', text: 'Undone Action' };
  if (action === 'BATCH_AWARD') return { cls: 'award', text: 'Raid Award' };
  if (action === 'MEMBER_HIDE') return { cls: 'deduct', text: 'Hidden' };
  if (action === 'MEMBER_UNHIDE') return { cls: 'award', text: 'Unhidden' };
  if (action === 'ROSTER_DISCORD_SYNC' || action === 'ROSTER_AUTO_SYNC') return { cls: 'adjust', text: 'Roster Sync' };
  if (action === 'OFFICER_CHARACTER_LINK') return { cls: 'adjust', text: 'Character Link' };
  if (action === 'DATA_BACKUP_RESTORED') return { cls: 'adjust', text: 'Backup Restored' };
  if (action === 'DATA_BACKUP_CREATED') return { cls: 'award', text: 'Snapshot Saved' };
  if (action === 'MEMBER_DELETE') return { cls: 'purge', text: 'Purged' };
  return { cls: 'adjust', text: action || 'Event' };
}

function renderMemberHistory() {
  if (!memberHistoryTbody) return;
  const countBadge = document.getElementById('historyCountBadge');

  if (!state.user) {
    if (countBadge) countBadge.style.display = 'none';
    memberHistoryTbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-dim); padding: 2rem;">Please sign in with Discord to view your transaction history.</td></tr>`;
    if (mobileHistoryList) {
      mobileHistoryList.innerHTML = `<div style="text-align: center; color: var(--text-dim); padding: 2rem;">Please sign in with Discord to view your transaction history.</div>`;
    }
    return;
  }

  const allLogs = state.bseState?.auditLog || [];
  const myLogs = allLogs.filter(e => e.targetId === state.user.id).slice().reverse();

  if (countBadge) {
    if (myLogs.length > 0) {
      countBadge.textContent = `${myLogs.length} ${myLogs.length === 1 ? 'Entry' : 'Entries'}`;
      countBadge.style.display = 'inline-block';
    } else {
      countBadge.style.display = 'none';
    }
  }

  if (!myLogs.length) {
    memberHistoryTbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-dim); padding: 2rem;">No transactions recorded yet. Complete guild bounties or attend events to see activity here.</td></tr>`;
    if (mobileHistoryList) {
      mobileHistoryList.innerHTML = `<div style="text-align: center; color: var(--text-dim); padding: 2rem;">No transactions recorded yet. Complete guild bounties or attend events to see activity here.</div>`;
    }
    return;
  }

  // 1. Desktop Table
  memberHistoryTbody.innerHTML = myLogs.map(e => {
    const timeStr = new Date(e.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' +
                    new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const { cls: badgeClass, text: badgeText } = formatAuditBadge(e.action);

    let amountHtml = '—';
    if (e.amount > 0) {
      amountHtml = `<span class="history-amount-positive">+${e.amount}</span>`;
    } else if (e.amount < 0) {
      amountHtml = `<span class="history-amount-negative">${e.amount}</span>`;
    } else if (e.amount === 0) {
      amountHtml = `<span class="history-amount-neutral">0</span>`;
    }

    const balAfter = e.spendableBones !== null && e.spendableBones !== undefined ? `${e.spendableBones} Bones` : '—';
    const undoneTag = e.undoneAt ? ` <span class="audit-undone-pill" style="margin-left:0.25rem;">Undone</span>` : '';

    return `
      <tr class="${e.undoneAt ? 'audit-row-undone' : ''}">
        <td style="font-size: 0.8rem; color: var(--text-dim); white-space: nowrap;">${timeStr}</td>
        <td><span class="history-tx-badge ${badgeClass}">${badgeText}</span>${undoneTag}</td>
        <td style="font-size: 0.95rem;">${amountHtml}</td>
        <td style="font-size: 0.85rem; color: var(--gold-300);">${balAfter}</td>
        <td style="font-size: 0.85rem; color: var(--text-main);">${escapeHtml(e.reason || '—')}</td>
        <td style="font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(e.officerName || 'System')}</td>
      </tr>
    `;
  }).join('');

  // 2. Mobile Card Stream
  if (mobileHistoryList) {
    mobileHistoryList.innerHTML = myLogs.map(e => {
      const timeStr = new Date(e.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' +
                      new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const { cls: badgeClass, text: badgeText } = formatAuditBadge(e.action);

      let amountHtml = '—';
      if (e.amount > 0) {
        amountHtml = `<span class="history-amount-positive">+${e.amount}</span>`;
      } else if (e.amount < 0) {
        amountHtml = `<span class="history-amount-negative">${e.amount}</span>`;
      } else if (e.amount === 0) {
        amountHtml = `<span class="history-amount-neutral">0</span>`;
      }

      const balAfter = e.spendableBones !== null && e.spendableBones !== undefined ? `${e.spendableBones} Bones` : '—';
      const undoneTag = e.undoneAt ? ` <span class="audit-undone-pill" style="margin-left:0.25rem;">Undone</span>` : '';

      return `
        <div class="mobile-history-card ${e.undoneAt ? 'audit-row-undone' : ''}">
          <div class="history-card-header">
            <div><span class="history-tx-badge ${badgeClass}">${badgeText}</span>${undoneTag}</div>
            <span style="font-size: 0.75rem; color: var(--text-dim);">${timeStr}</span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin: 0.2rem 0;">
            <div style="font-size: 1.1rem;">${amountHtml}</div>
            <div style="font-size: 0.78rem; color: var(--gold-300);">Balance: <strong>${balAfter}</strong></div>
          </div>
          <div style="font-size: 0.82rem; color: var(--text-muted);">${escapeHtml(e.reason || '—')}</div>
          <div style="font-size: 0.72rem; color: var(--text-dim); text-align: right;">By: ${escapeHtml(e.officerName || 'System')}</div>
        </div>
      `;
    }).join('');
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return String(str || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

// WoW Stone Modal Adjust Controller
window.openBonesAdjustModal = function(userId, memberName, initialMode = 'award') {
  const wallet = state.bseState?.wallets?.[userId] || {};
  state.activeBonesAdjust = {
    userId,
    memberName,
    mode: initialMode,
    spendable: wallet.spendableBones || 0,
    score: wallet.boneScore || 0
  };

  const modal = document.getElementById('modalBonesAdjust');
  if (!modal) return;

  // Header profile card
  const avatarEl = document.getElementById('bonesAdjustAvatar');
  if (avatarEl) {
    avatarEl.src = getDiscordAvatarUrl(userId, wallet.avatarHash, 128);
    avatarEl.onerror = () => { avatarEl.src = 'assets/favicon.svg'; };
  }
  const nameEl = document.getElementById('bonesAdjustName');
  if (nameEl) nameEl.textContent = memberName;

  const chars = wallet.characters || [];
  const primChar = chars.find(c => c.isPrimary) || (wallet.primaryCharacter ? chars.find(c => c.name === wallet.primaryCharacter) : chars[0]);
  const mainPart = primChar ? `Main: ${primChar.name} (${primChar.class})` : 'No character linked';
  const metaEl = document.getElementById('bonesAdjustMeta');
  if (metaEl) metaEl.textContent = `@${wallet.username || 'member'} • ${mainPart}`;

  const balEl = document.getElementById('bonesAdjustCurrentBalance');
  if (balEl) balEl.textContent = `${(wallet.spendableBones || 0).toLocaleString()} Bones`;

  // Defaults from Leaderboard Defaults Config
  const lbDefaults = state.bseState?.config?.leaderboardDefaults || {};
  const defaultAward = lbDefaults.defaultAwardBones || 25;
  const defaultDeduct = lbDefaults.defaultDeductBones || 10;
  const defaultAwardReason = lbDefaults.defaultAwardReason || 'Guild event contribution';
  const defaultDeductReason = lbDefaults.defaultDeductReason || 'Ledger correction';

  const defaultAmt = initialMode === 'award' ? defaultAward : defaultDeduct;
  const defaultRsn = initialMode === 'award' ? defaultAwardReason : defaultDeductReason;

  const amountInput = document.getElementById('bonesAdjustAmountInput');
  if (amountInput) amountInput.value = String(defaultAmt);
  const reasonInput = document.getElementById('bonesAdjustReasonInput');
  if (reasonInput) reasonInput.value = defaultRsn;

  // Highlight matching quick chip if present
  document.querySelectorAll('#bonesQuickChips .quick-chip').forEach(c => {
    if (parseInt(c.getAttribute('data-amt'), 10) === defaultAmt) {
      c.classList.add('active');
    } else {
      c.classList.remove('active');
    }
  });

  setBonesAdjustMode(initialMode);
  modal.classList.add('active');
};

window.setBonesAdjustMode = function(mode) {
  if (!state.activeBonesAdjust) return;
  const prevMode = state.activeBonesAdjust.mode;
  state.activeBonesAdjust.mode = mode;
  const isAward = mode === 'award';

  const lbDefaults = state.bseState?.config?.leaderboardDefaults || {};
  const defaultAward = lbDefaults.defaultAwardBones || 25;
  const defaultDeduct = lbDefaults.defaultDeductBones || 10;
  const defaultAwardReason = lbDefaults.defaultAwardReason || 'Guild event contribution';
  const defaultDeductReason = lbDefaults.defaultDeductReason || 'Ledger correction';

  const amountInput = document.getElementById('bonesAdjustAmountInput');
  const reasonInput = document.getElementById('bonesAdjustReasonInput');
  if (amountInput && prevMode && prevMode !== mode) {
    const prevDefault = prevMode === 'award' ? defaultAward : defaultDeduct;
    if (parseInt(amountInput.value, 10) === prevDefault || !amountInput.value) {
      const newAmt = isAward ? defaultAward : defaultDeduct;
      amountInput.value = String(newAmt);
      document.querySelectorAll('#bonesQuickChips .quick-chip').forEach(c => {
        if (parseInt(c.getAttribute('data-amt'), 10) === newAmt) {
          c.classList.add('active');
        } else {
          c.classList.remove('active');
        }
      });
    }
  }
  if (reasonInput && prevMode && prevMode !== mode) {
    const prevReason = prevMode === 'award' ? defaultAwardReason : defaultDeductReason;
    if (reasonInput.value === prevReason || !reasonInput.value) {
      reasonInput.value = isAward ? defaultAwardReason : defaultDeductReason;
    }
  }

  const btnAward = document.getElementById('btnModeAward');
  const btnDeduct = document.getElementById('btnModeDeduct');
  if (btnAward) btnAward.className = `bones-mode-btn ${isAward ? 'active award' : ''}`;
  if (btnDeduct) btnDeduct.className = `bones-mode-btn ${!isAward ? 'active deduct' : ''}`;

  const titleEl = document.getElementById('bonesAdjustTitle');
  if (titleEl) titleEl.textContent = isAward ? 'Award Member Bones' : 'Deduct Member Bones';

  const labelAmount = document.getElementById('labelAdjustAmount');
  if (labelAmount) labelAmount.textContent = isAward ? 'Bones Amount to Award' : 'Bones Amount to Deduct';

  updateBonesAdjustConfirmBtn();
};

window.updateBonesAdjustConfirmBtn = function() {
  const btn = document.getElementById('btnConfirmBonesAdjustExecute');
  if (!btn || !state.activeBonesAdjust) return;
  const isAward = state.activeBonesAdjust.mode === 'award';
  const amount = parseInt(document.getElementById('bonesAdjustAmountInput')?.value, 10) || 0;
  btn.className = isAward ? 'btn-success' : 'btn-danger';
  btn.textContent = isAward
    ? `Confirm Award (+${amount} Bones)`
    : `Confirm Deduct (-${amount} Bones)`;
};

// Forward legacy callers to the stone modal
window.quickAwardMember = function(userId, memberName) {
  openBonesAdjustModal(userId, memberName, 'award');
};

window.quickDeductMember = function(userId, memberName) {
  openBonesAdjustModal(userId, memberName, 'deduct');
};

window.quickDeleteMember = async function(userId, memberName, spendableBones, boneScore) {
  const decision = await openOfficerDecisionModal({
    title: `Purge Member: ${memberName}`,
    lead: `Permanently remove "${memberName}" from the guild roster (${spendableBones} Spendable Bones · ${boneScore} Career Score). This purges their balance and standings record.`,
    submitLabel: 'Purge Member',
    submitVariant: 'danger',
    fields: [
      {
        name: 'confirmWord',
        label: 'Type DELETE to Confirm Permanent Purge',
        type: 'text',
        value: '',
        placeholder: 'DELETE',
        hint: 'Must match DELETE exactly before purge can execute.'
      },
      {
        name: 'reason',
        label: 'Audit Log Reason',
        type: 'text',
        value: 'Left guild / Inactive purge',
        placeholder: 'Reason logged in audit trail...'
      }
    ]
  });
  if (!decision) return;
  if (!decision.confirmWord || decision.confirmWord.trim().toUpperCase() !== 'DELETE') {
    showToast('Purge cancelled (DELETE was not entered).');
    return;
  }

  const reason = (decision.reason || '').trim();

  try {
    const res = await fetch('/api/exchange/member/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: userId, reason })
    });
    if (res.ok) {
      showToast(`Purged ${memberName} from roster (${spendableBones} Bones logged).`);
      document.getElementById('modalMemberProfile')?.classList.remove('active');
      await refreshBseState();
    } else {
      const data = await res.json();
      showToast(`Failed to delete member: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.quickAdjustSpendable = async function(userId, memberName, currentSpendable = 0) {
  const wallet = state.bseState?.wallets?.[userId] || {};
  const wkStatus = resolveClientMemberWeeklyStatus(wallet, state.bseState);
  const careerScore = wallet.boneScore || 0;

  const decision = await openOfficerDecisionModal({
    title: `Override Spendable Bones: ${memberName}`,
    lead: `Current Spendable: ${(currentSpendable || 0).toLocaleString()} Bones • Career Score: ${careerScore.toLocaleString()} Pts • Weekly Cap: ${wkStatus.label}`,
    submitLabel: 'Update Spendable Bones',
    submitVariant: 'primary',
    fields: [
      {
        name: 'spendableBones',
        label: 'New Spendable Bones Balance',
        type: 'number',
        value: String(currentSpendable ?? 0),
        min: 0,
        hint: 'Sets Spendable Bones directly — separate from Career Score and does not count toward or get blocked by the Weekly Earn Cap.'
      },
      {
        name: 'reason',
        label: 'Audit Log Justification',
        type: 'text',
        value: 'Officer spendable balance override',
        placeholder: 'Reason for overriding spendable bones...'
      }
    ]
  });
  if (!decision) return;

  const newSpendable = parseInt(String(decision.spendableBones ?? '').trim(), 10);
  if (isNaN(newSpendable) || newSpendable < 0) {
    showToast('Invalid spendable bones amount (must be 0 or higher).');
    return;
  }

  const reason = (decision.reason || '').trim() || 'Officer spendable balance override';

  try {
    const res = await fetch('/api/exchange/member/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: userId,
        spendableBones: newSpendable,
        reason
      })
    });
    if (res.ok) {
      showToast(`Overrode ${memberName}'s spendable bones to ${newSpendable.toLocaleString()} (separate from weekly cap).`);
      await refreshBseState();
      if (state.inspectedMemberId === userId) {
        if (document.getElementById('modalMemberProfile')?.classList.contains('active')) {
          inspectMemberProfile(userId);
        }
        if (document.getElementById('memberInspectorForm')?.style.display === 'block') {
          loadMemberIntoInspector(userId);
        }
      }
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.quickAdjustLifetime = async function(userId, memberName, currentScore = 0) {
  const wallet = state.bseState?.wallets?.[userId] || {};
  const wkStatus = resolveClientMemberWeeklyStatus(wallet, state.bseState);
  const spendable = wallet.spendableBones || 0;

  const decision = await openOfficerDecisionModal({
    title: `Adjust Lifetime Score: ${memberName}`,
    lead: `Current Career Score: ${(currentScore || 0).toLocaleString()} Pts • Spendable: ${spendable.toLocaleString()} Bones • Weekly Cap: ${wkStatus.label}`,
    submitLabel: 'Update Lifetime Score',
    submitVariant: 'primary',
    fields: [
      {
        name: 'boneScore',
        label: 'New Lifetime Bones (Career Score)',
        type: 'number',
        value: String(currentScore ?? 0),
        min: 0,
        hint: 'Sets Career Score directly — separate from Spendable Bones and the Weekly Earn Cap.'
      },
      {
        name: 'reason',
        label: 'Audit Log Justification',
        type: 'text',
        value: 'Officer score calibration',
        placeholder: 'Reason for adjusting lifetime bones...'
      }
    ]
  });
  if (!decision) return;

  const newScore = parseInt(String(decision.boneScore ?? '').trim(), 10);
  if (isNaN(newScore) || newScore < 0) {
    showToast('Invalid lifetime score amount.');
    return;
  }

  const reason = (decision.reason || '').trim() || 'Officer lifetime score calibration';

  try {
    const res = await fetch('/api/exchange/member/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: userId,
        boneScore: newScore,
        reason
      })
    });
    if (res.ok) {
      showToast(`Adjusted ${memberName}'s lifetime bones to ${newScore.toLocaleString()}.`);
      await refreshBseState();
      if (state.inspectedMemberId === userId) {
        if (document.getElementById('modalMemberProfile')?.classList.contains('active')) {
          inspectMemberProfile(userId);
        }
        if (document.getElementById('memberInspectorForm')?.style.display === 'block') {
          loadMemberIntoInspector(userId);
        }
      }
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.quickAdjustBountyStats = async function(userId, memberName, curCompleted = 0, curPosted = 0) {
  const decision = await openOfficerDecisionModal({
    title: `Override Bounty Stats: ${memberName}`,
    lead: `Current totals: ${curCompleted} completed · ${curPosted} posted contracts`,
    submitLabel: 'Save Bounty Stats',
    submitVariant: 'primary',
    fields: [
      {
        name: 'bountiesCompleted',
        label: 'Bounties Completed',
        type: 'number',
        value: String(curCompleted ?? 0),
        min: 0
      },
      {
        name: 'postedBountiesCompleted',
        label: 'Posted Contracts Completed',
        type: 'number',
        value: String(curPosted ?? 0),
        min: 0
      },
      {
        name: 'reason',
        label: 'Audit Log Justification',
        type: 'text',
        value: 'Officer bounty stats calibration',
        placeholder: 'Reason for overriding bounty stats...'
      }
    ]
  });
  if (!decision) return;

  const newCompleted = parseInt(String(decision.bountiesCompleted ?? '').trim(), 10);
  if (isNaN(newCompleted) || newCompleted < 0) {
    showToast('Invalid completed count entered.');
    return;
  }

  const newPosted = parseInt(String(decision.postedBountiesCompleted ?? '').trim(), 10);
  if (isNaN(newPosted) || newPosted < 0) {
    showToast('Invalid posted count entered.');
    return;
  }

  const reason = (decision.reason || '').trim() || 'Officer bounty stats calibration';

  try {
    const res = await fetch('/api/exchange/member/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: userId,
        bountiesCompleted: newCompleted,
        postedBountiesCompleted: newPosted,
        reason
      })
    });
    if (res.ok) {
      showToast(`Updated ${memberName}'s bounty stats (Completed: ${newCompleted}, Posted: ${newPosted}).`);
      await refreshBseState();
      if (state.inspectedMemberId === userId) {
        inspectMemberProfile(userId);
      }
    } else {
      const data = await res.json();
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.quickToggleHideMember = async function(userId, memberName, isCurrentlyHidden) {
  const confirmMsg = isCurrentlyHidden
    ? `Unhide ${memberName}? They will be restored to the public ledger (if they have > 0 bones).`
    : `Hide ${memberName} from the public ledger? They will be removed from public view and placed at the bottom for officers.`;
  const confirmed = await openConfirmModal({
    title: isCurrentlyHidden ? `Unhide ${memberName}` : `Hide ${memberName} from Ledger`,
    message: confirmMsg,
    confirmLabel: isCurrentlyHidden ? 'Unhide Member' : 'Hide Member',
    variant: isCurrentlyHidden ? 'primary' : 'danger'
  });
  if (!confirmed) return;

  try {
    const res = await fetch('/api/exchange/member/toggle-hide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: userId })
    });
    if (res.ok) {
      const data = await res.json();
      showToast(data.officerHidden ? `Hid ${memberName} from public leaderboard.` : `Restored ${memberName} to public leaderboard.`);
      await refreshBseState();
      if (state.inspectedMemberId === userId) {
        inspectMemberProfile(userId);
      }
    } else {
      const data = await res.json();
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

/**
 * Elaborate Officer Queues & Subtabs
 */
function renderOfficerQueues() {
  if (!state.bseState) return;
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  // Snapshot any in-progress bonus objective checkbox toggles before re-rendering
  if (pendingClaimsList) {
    pendingClaimsList.querySelectorAll('input[type="checkbox"][id^="officer_claim_bonus_"]').forEach(chk => {
      state.claimBonusOverrides[chk.id] = chk.checked;
    });
  }

  // 1. Pending Claims
  const claims = Object.values(state.bseState.claims || {}).filter(c => c.status === 'pending');
  const pendingClaimPrefixes = new Set(claims.map(c => `officer_claim_bonus_${c.id}_`));
  for (const key of Object.keys(state.claimBonusOverrides)) {
    const stillPending = Array.from(pendingClaimPrefixes).some(prefix => key.startsWith(prefix));
    if (!stillPending) delete state.claimBonusOverrides[key];
  }

  subtabClaimCount.textContent = claims.length;

  if (!claims.length) {
    pendingClaimsList.innerHTML = `<p style="color: var(--text-dim); font-size: 0.85rem; padding: 1.5rem; text-align: center;">No pending claims awaiting review. All caught up!</p>`;
  } else {
    pendingClaimsList.innerHTML = claims.map(c => {
      const isImg = c.proofUrl && /\.(png|jpe?g|webp|gif)$/i.test(c.proofUrl.split('?')[0]);
      const charPart = c.characterName
        ? `<span class="char-pill" style="font-size:0.75rem;">Character: <strong>${c.characterName}</strong></span>`
        : `<span style="color:var(--text-dim); font-size:0.75rem;">No character linked</span>`;

      // Check if bounty has bonus objectives
      const bounty = (state.bseState.bounties || []).find(b => b.id === c.bountyId);
      let bonusesOfficerHtml = '';
      if (bounty && bounty.bonuses && bounty.bonuses.length) {
        bonusesOfficerHtml = `
          <div style="margin: 0.5rem 0; padding: 0.6rem; background: rgba(0,0,0,0.3); border-radius: var(--radius-sm); border: 1px solid var(--border-gold);">
            <div style="font-size: 0.75rem; color: var(--gold-300); font-weight: 700; margin-bottom: 0.35rem; text-transform: uppercase;">Verify Optional Bonus Objectives:</div>
            ${bounty.bonuses.map(bn => {
              const chkId = `officer_claim_bonus_${c.id}_${bn.id}`;
              const wasClaimed = Object.prototype.hasOwnProperty.call(state.claimBonusOverrides, chkId)
                ? state.claimBonusOverrides[chkId]
                : (c.achievedBonusIds || []).includes(bn.id);
              return `
                <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; color: var(--text-main); margin-bottom: 0.25rem; cursor: pointer;">
                  <input type="checkbox" id="${chkId}" ${wasClaimed ? 'checked' : ''}>
                  <span>⭐ ${escapeHtml(bn.description)} (+${bn.bonusBones} Bones)</span>
                </label>
              `;
            }).join('')}
          </div>
        `;
      }

      const tithingHtml = Number(c.goldDonated) > 0
        ? `<div style="margin-bottom: 0.45rem; padding: 0.45rem 0.65rem; background: rgba(229, 169, 59, 0.08); border: 1px solid rgba(255, 209, 0, 0.25); border-radius: var(--radius-sm); font-size: 0.82rem; color: var(--gold-200);">
             🪙 <strong>Gold Donated to Vault:</strong> ${escapeHtml(formatClientTithingNumber(c.goldDonated))}g &bull; Rate: <strong>${escapeHtml(formatClientTithingRate(c.tithingRate || null, currName))}</strong> &rarr; <strong>+${c.rewardBones} ${currName}</strong>
           </div>`
        : '';

      return `
        <div class="officer-review-card">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.5rem;">
            <div>
              <strong style="color: var(--gold-100); font-size: 1.05rem;">${escapeHtml(c.bountyTitle)}</strong>
              <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
                Submitted by: <strong>${escapeHtml(c.serverNickname || c.discordUsername)}</strong> (@${c.discordUsername || ''}) &bull; ${charPart}
              </div>
            </div>
            <div style="text-align: right;">
              <span style="color: var(--gold-300); font-weight: 800; font-size: 1.1rem;">+${c.rewardBones} ${currName}</span>
              <div style="font-size: 0.7rem; color: var(--text-dim);">Claim ID: <code>${c.id}</code></div>
            </div>
          </div>

          <div style="display: flex; gap: 1rem; align-items: center; margin: 0.75rem 0; background: var(--bg-inner); padding: 0.75rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); flex-wrap: wrap;">
            ${isImg ? `<img src="${c.proofUrl}" class="proof-thumbnail" alt="Proof" onclick="zoomImage('${c.proofUrl}')">` : ''}
            <div style="flex: 1; min-width: 200px;">
              ${tithingHtml}
              ${c.proofUrl ? `<div style="font-size: 0.85rem; margin-bottom: 0.25rem;"><a href="${c.proofUrl}" target="_blank" rel="noopener" style="color: var(--blue); font-weight: 600;">Open Proof Link</a></div>` : '<div style="color: var(--text-dim); font-size: 0.8rem;">No proof link provided (optional)</div>'}
              ${c.notes ? `<div style="font-size: 0.85rem; color: var(--text-main); font-style: italic;">"${escapeHtml(c.notes)}"</div>` : '<div style="color: var(--text-dim); font-size: 0.8rem;">No notes provided</div>'}
            </div>
          </div>

          ${bonusesOfficerHtml}

          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            <button class="btn-success" onclick="approveClaim('${c.id}')" style="flex: 1; min-width: 140px;">Approve (+${c.rewardBones} ${currName})</button>
            <button class="btn-secondary" onclick="approveClaimCustom('${c.id}', ${c.rewardBones})" style="min-width: 140px;">Custom Amount</button>
            <button class="btn-danger" onclick="denyClaim('${c.id}')" style="min-width: 100px;">Deny</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // 2. Pending Deliveries
  const deliveries = Object.values(state.bseState.deliveries || {}).filter(d => d.status === 'pending');
  subtabDeliveryCount.textContent = deliveries.length;

  if (!deliveries.length) {
    pendingDeliveriesList.innerHTML = `<p style="color: var(--text-dim); font-size: 0.85rem; padding: 1.5rem; text-align: center;">No shop orders pending delivery. All fulfilled!</p>`;
  } else {
    pendingDeliveriesList.innerHTML = deliveries.map(d => {
      const charPart = d.characterName
        ? `<strong style="color: var(--gold-300);">${escapeHtml(d.characterName)}</strong>`
        : `<em style="color: var(--danger);">Unspecified character — check with member</em>`;

      return `
        <div class="officer-review-card">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.5rem;">
            <div>
              <strong style="color: var(--gold-100); font-size: 1.05rem;">${escapeHtml(d.itemTitle)}</strong>
              <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
                Buyer: <strong>${escapeHtml(d.serverNickname || d.discordUsername)}</strong> &bull; Order: <code>${d.id}</code>
              </div>
            </div>
            <div style="text-align: right;">
              <span style="color: var(--amber); font-weight: 700;">${d.costBones} ${currName} Paid</span>
              <div style="font-size: 0.7rem; color: var(--text-dim);">${new Date(d.createdAt).toLocaleDateString()}</div>
            </div>
          </div>

          <div style="background: var(--bg-inner); padding: 0.75rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); margin: 0.5rem 0; font-size: 0.85rem;">
            <div><strong>Send Delivery To:</strong> ${charPart}</div>
          </div>

          <div style="display: flex; gap: 0.5rem;">
            <button class="btn-success" onclick="fulfillDelivery('${d.id}')" style="flex: 2;">Mark Delivered</button>
            <button class="btn-danger" onclick="refundDelivery('${d.id}')" style="flex: 1;">Refund ${currName}</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // 3. Member Bounty Requests Queue (Bounty Manager)
  const memberRequests = (state.bseState.bounties || []).filter(b => b.status === 'pending_review');
  const cntRequestsEl = document.getElementById('cntMemberBountyRequests');
  if (cntRequestsEl) cntRequestsEl.textContent = memberRequests.length;
  if (subtabBountyReqCount) {
    subtabBountyReqCount.textContent = memberRequests.length;
    subtabBountyReqCount.style.display = memberRequests.length > 0 ? 'inline-block' : 'none';
  }
  const requestsPanelEl = document.getElementById('memberRequestsPanel');
  if (requestsPanelEl) {
    requestsPanelEl.classList.toggle('has-pending', memberRequests.length > 0);
  }
  const requestsListEl = document.getElementById('memberBountyRequestsList');
  if (requestsListEl) {
    if (!memberRequests.length) {
      requestsListEl.innerHTML = `<div style="color: var(--text-dim); font-size: 0.82rem; padding: 0.35rem 0;">No member contract requests awaiting review right now.</div>`;
    } else {
      requestsListEl.innerHTML = memberRequests.map(b => {
        const sponsorName = b.creatorNickname || b.creatorUsername || 'Guild Member';
        const escrowPaid = getClientBountyEscrowBones(b);
        const contractBadgeLabel = b.contractType === 'kill' ? 'Kill Contract (1/kill, max 10)' : 'Help Contract';
        const bonusesText = (b.bonuses && b.bonuses.length)
          ? b.bonuses.map(bn => `⭐ ${escapeHtml(bn.description)} (+${bn.bonusBones} Bones)`).join(', ')
          : '';

        return `
          <div class="officer-review-card">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.5rem;">
              <div>
                <strong style="color: var(--gold-100); font-size: 1.05rem;">${escapeHtml(b.title)}</strong>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
                  Requested by: <strong>${escapeHtml(sponsorName)}</strong> &bull; <span class="card-badge ${(b.category || 'Guild').toLowerCase()}">${escapeHtml(b.category || 'Guild')}</span> &bull; <span style="color: var(--gold-200);">${escapeHtml(contractBadgeLabel)}</span>
                </div>
              </div>
              <div style="text-align: right;">
                <span style="color: var(--gold-300); font-weight: 800; font-size: 1.05rem;">Payout: +${b.rewardBones} ${currName}</span>
                <div style="font-size: 0.75rem; color: var(--amber); font-weight: 600;">Rank Fee Escrowed: ${escrowPaid === 0 ? 'Free (0)' : `${escrowPaid} ${currName}`}</div>
                <div style="font-size: 0.7rem; color: var(--text-dim);">Bounty ID: <code>${b.id}</code></div>
              </div>
            </div>

            <div style="background: var(--bg-inner); padding: 0.75rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); margin: 0.5rem 0; font-size: 0.85rem;">
              <div style="color: var(--text-main);">${escapeHtml(b.description || 'No description')}</div>
              ${bonusesText ? `<div style="margin-top: 0.4rem; font-size: 0.75rem; color: var(--gold-200);">Bonus Objective: ${bonusesText}</div>` : ''}
            </div>

            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button class="btn-success" onclick="approveMemberBountyRequest('${b.id}')" style="flex: 2; min-width: 140px;">Approve &amp; Post Bounty</button>
              <button class="btn-danger" onclick="rejectMemberBountyRequest('${b.id}')" style="flex: 1; min-width: 100px;">Reject &amp; Refund Escrow</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  updateOfficerBadge();
}

function updateOfficerBadge() {
  const pendingClaims = Object.values(state.bseState?.claims || {}).filter(c => c.status === 'pending').length;
  const pendingBounties = (state.bseState?.bounties || []).filter(b => b.status === 'pending_review').length;
  const total = pendingClaims + pendingBounties;

  const breakdownParts = [];
  if (pendingClaims > 0) {
    breakdownParts.push(`${pendingClaims} bounty claim${pendingClaims === 1 ? '' : 's'} to confirm`);
  }
  if (pendingBounties > 0) {
    breakdownParts.push(`${pendingBounties} contract request${pendingBounties === 1 ? '' : 's'} to approve`);
  }
  const summaryTitle = total > 0
    ? breakdownParts.join(' · ')
    : 'Switch between Member View and Officer Hall';

  if (officerModeToggle) {
    officerModeToggle.classList.toggle('has-pending', total > 0);
    officerModeToggle.title = summaryTitle;
  }
  if (officerToggleBadge) {
    if (total > 0) {
      officerToggleBadge.textContent = String(total);
      officerToggleBadge.style.display = 'inline-flex';
      officerToggleBadge.title = summaryTitle;
    } else {
      officerToggleBadge.style.display = 'none';
    }
  }
}

/**
 * Populate Officer Settings Forms from State
 */
function populateAnnouncementAndModulesSection() {
  const branding = state.bseState?.branding || {};
  const modules = state.bseState?.siteModules || {};

  if (dataEditorAnnounceEnabled) {
    dataEditorAnnounceEnabled.checked = branding.announcement?.enabled !== false;
  }
  if (dataEditorAnnounceText) {
    dataEditorAnnounceText.value = branding.announcement?.text || '';
  }
  if (dataEditorAnnounceType) {
    dataEditorAnnounceType.value = branding.announcement?.type || 'gold';
  }

  const modLead = document.getElementById('modToggleLeaderboard');
  if (modLead) modLead.checked = modules.leaderboard?.enabled !== false;
  const modBounties = document.getElementById('modToggleBounties');
  if (modBounties) modBounties.checked = modules.bounties?.enabled !== false;
  const modShop = document.getElementById('modToggleShop');
  if (modShop) modShop.checked = false;
  const modFaq = document.getElementById('modToggleFaq');
  if (modFaq) modFaq.checked = modules.faq?.enabled !== false;
}

function populateRanksSection() {
  const ranks = state.bseState?.ranks || [];
  state.draftRanks = ranks.map(r => ({ ...r }));
  renderRanksBuilder();
}

function populateFaqSection() {
  const modules = state.bseState?.siteModules || {};
  state.draftFaq = (modules.faq?.items || [])
    .filter(item => {
      const q = String(item?.q || '').trim();
      return q.length > 0 && !LEGACY_DEFAULT_FAQ_QUESTIONS.has(q);
    })
    .map(item => ({ ...item }));
  renderFaqBuilder();
}

function populateLeaderboardDefaultsSection() {
  const lbDefaults = state.bseState?.config?.leaderboardDefaults || {};
  const editAward = document.getElementById('editorDefaultAwardBones');
  if (editAward) editAward.value = lbDefaults.defaultAwardBones || 25;
  const editDeduct = document.getElementById('editorDefaultDeductBones');
  if (editDeduct) editDeduct.value = lbDefaults.defaultDeductBones || 10;
  const editAwardRsn = document.getElementById('editorDefaultAwardReason');
  if (editAwardRsn) editAwardRsn.value = lbDefaults.defaultAwardReason || 'Guild event contribution';
  const editDeductRsn = document.getElementById('editorDefaultDeductReason');
  if (editDeductRsn) editDeductRsn.value = lbDefaults.defaultDeductReason || 'Ledger correction';
}

function populateWeeklyCapSection() {
  const weeklyCapCfg = state.bseState?.config?.weeklyCap || {};
  const editCapEnabled = document.getElementById('editorWeeklyCapEnabled');
  if (editCapEnabled) editCapEnabled.checked = weeklyCapCfg.enabled !== false;
  const editCapAmount = document.getElementById('editorWeeklyCapAmount');
  if (editCapAmount) editCapAmount.value = parseInt(weeklyCapCfg.cap, 10) || 50;
  const editResetDay = document.getElementById('editorWeeklyResetDay');
  if (editResetDay) editResetDay.value = String(Number.isInteger(parseInt(weeklyCapCfg.resetDay, 10)) ? parseInt(weeklyCapCfg.resetDay, 10) : 2);
}

function discardSettingsSection(section) {
  if (!section) return;
  if (section === 'armoryConfig') {
    window.BSEArmory?.discardOfficerArmoryForm?.();
    return;
  }
  setSettingsDirty(section, false);
  switch (section) {
    case 'announcementModules':
      populateAnnouncementAndModulesSection();
      showToast('Discarded unsaved Announcement & Module changes.');
      break;
    case 'weeklyCap':
      populateWeeklyCapSection();
      showToast('Discarded unsaved Weekly Cap changes.');
      break;
    case 'leaderboardDefaults':
      populateLeaderboardDefaultsSection();
      showToast('Discarded unsaved Ledger Default changes.');
      break;
    case 'ranks':
      populateRanksSection();
      showToast('Discarded unsaved Prestige Tier changes.');
      break;
    case 'faq':
      populateFaqSection();
      showToast('Discarded unsaved Q&A changes.');
      break;
    case 'tithing': {
      const tithingCfg = resolveClientTithingConfig();
      syncTithingEditorDisplays(tithingCfg.goldAmount, tithingCfg.bonesAmount);
      showToast('Discarded unsaved Tithing Ratio changes.');
      break;
    }
    case 'discordChannels':
      renderDiscordChannelControls(false, { forceReset: true });
      showToast('Discarded unsaved Discord Channel changes.');
      break;
    default:
      break;
  }
}

function populateOfficerSettingsForms() {
  const branding = state.bseState?.branding || {};
  const weeklyCapCfg = state.bseState?.config?.weeklyCap || {};

  if (!isSettingsDirty('announcementModules')) {
    populateAnnouncementAndModulesSection();
  }
  if (!isSettingsDirty('ranks')) {
    populateRanksSection();
  }
  if (!isSettingsDirty('faq')) {
    populateFaqSection();
  }
  if (!isSettingsDirty('leaderboardDefaults')) {
    populateLeaderboardDefaultsSection();
  }
  if (!isSettingsDirty('weeklyCap')) {
    populateWeeklyCapSection();
  }

  const economyBadge = document.getElementById('accordionEconomyBadge');
  if (economyBadge) {
    const capVal = parseInt(weeklyCapCfg.cap, 10) || 50;
    economyBadge.textContent = weeklyCapCfg.enabled !== false ? `Cap: ${capVal}/wk` : 'Cap: Off';
  }

  // Guild Tithing Status & Ratio Inputs
  const tithingCfg = resolveClientTithingConfig();
  const currName = branding.currencyName || 'Bones';
  const rateText = formatClientTithingRate(tithingCfg, currName);
  const newRateInfoEl = document.getElementById('newBountyTithingRateInfo');
  if (newRateInfoEl) newRateInfoEl.textContent = `Uses global rate: ${rateText} (k = ${formatClientTithingNumber(tithingCfg.ratio)})`;
  const editRateInfoEl = document.getElementById('editBountyTithingRateInfo');
  if (editRateInfoEl) editRateInfoEl.textContent = `Uses global rate: ${rateText} (k = ${formatClientTithingNumber(tithingCfg.ratio)})`;

  const allTithingBounties = (state.bseState?.bounties || []).filter(b => b.bountyType === 'tithing');
  const activeTithing = allTithingBounties.find(b => (b.status || 'active') === 'active');
  const pausedTithing = allTithingBounties.find(b => (b.status || 'active') !== 'active');
  const statusBadgeEl = document.getElementById('tithingBountyStatusBadge');
  const ensureBtn = document.getElementById('btnEnsureTithingBounty');

  if (statusBadgeEl) {
    if (activeTithing) {
      statusBadgeEl.textContent = `Live: ${activeTithing.title}`;
      statusBadgeEl.className = 'tithing-status-pill is-live';
      if (ensureBtn) ensureBtn.style.display = 'none';
    } else if (pausedTithing) {
      statusBadgeEl.textContent = `Paused: ${pausedTithing.title}`;
      statusBadgeEl.className = 'tithing-status-pill is-inactive';
      if (ensureBtn) {
        ensureBtn.textContent = 'Activate Guild Tithing Bounty';
        ensureBtn.style.display = 'inline-flex';
      }
    } else {
      statusBadgeEl.textContent = 'Not Posted Yet';
      statusBadgeEl.className = 'tithing-status-pill is-inactive';
      if (ensureBtn) {
        ensureBtn.textContent = 'Create Guild Tithing Bounty';
        ensureBtn.style.display = 'inline-flex';
      }
    }
  }

  const activeEl = document.activeElement;
  const isEditingTithingInput = Boolean(
    activeEl && (
      activeEl.classList.contains('tithing-input-gold')
      || activeEl.classList.contains('tithing-input-bones')
      || activeEl.classList.contains('tithing-input-k')
    )
  );
  if (!isSettingsDirty('tithing') && !isEditingTithingInput) {
    syncTithingEditorDisplays(tithingCfg.goldAmount, tithingCfg.bonesAmount);
  }

  window.BSEArmory?.syncOfficerArmoryForm?.();
}

/**
 * Render Prestige Ranks Builder
 */
function renderRanksBuilder() {
  const ranksBadge = document.getElementById('accordionRanksBadge');
  if (ranksBadge) {
    ranksBadge.textContent = `${state.draftRanks.length} ${state.draftRanks.length === 1 ? 'Tier' : 'Tiers'}`;
  }
  ranksBuilderContainer.innerHTML = state.draftRanks.map((r, idx) => `
    <div class="officer-review-card" style="display: grid; grid-template-columns: 60px 1fr 100px 140px auto; gap: 0.5rem; align-items: center;">
      <input type="text" class="form-control" value="${escapeAttr(r.icon || '')}" placeholder="Icon" oninput="updateDraftRank(${idx}, 'icon', this.value)" style="text-align: center; font-size: 0.85rem;">
      <input type="text" class="form-control" value="${escapeAttr(r.title || '')}" placeholder="Rank Title" oninput="updateDraftRank(${idx}, 'title', this.value)">
      <input type="number" class="form-control" value="${r.costBones ?? 0}" placeholder="Cost" min="0" oninput="updateDraftRank(${idx}, 'costBones', this.value)">
      <input type="text" class="form-control" value="${escapeAttr(r.roleId || '')}" placeholder="Discord Role ID" oninput="updateDraftRank(${idx}, 'roleId', this.value)">
      <button type="button" class="btn-danger" onclick="removeDraftRank(${idx})" style="padding: 0.35rem 0.6rem;">✕</button>
    </div>
  `).join('');
}

window.updateDraftRank = function(idx, field, val) {
  if (!state.draftRanks[idx]) return;
  if (field === 'costBones') val = parseInt(val, 10) || 0;
  state.draftRanks[idx][field] = val;
  setSettingsDirty('ranks', true);
};

window.removeDraftRank = function(idx) {
  state.draftRanks.splice(idx, 1);
  setSettingsDirty('ranks', true);
  renderRanksBuilder();
};

document.getElementById('btnAddRankTier').addEventListener('click', () => {
  const newTier = state.draftRanks.length;
  state.draftRanks.push({
    tier: newTier,
    title: `Rank ${newTier + 1}`,
    costBones: (newTier + 1) * 50,
    icon: '',
    roleId: ''
  });
  setSettingsDirty('ranks', true);
  renderRanksBuilder();
});

/**
 * Render FAQ Builder
 */
function renderFaqBuilder() {
  const faqBadge = document.getElementById('accordionFaqBadge');
  if (faqBadge) {
    faqBadge.textContent = `${state.draftFaq.length} ${state.draftFaq.length === 1 ? 'Item' : 'Items'}`;
  }
  if (!faqBuilderContainer) return;
  if (!state.draftFaq.length) {
    faqBuilderContainer.innerHTML = `<div style="font-size: 0.82rem; color: var(--text-dim); padding: 0.85rem; text-align: center;">No additional Q&amp;A items added. The How to Spend guide is shown on the tab automatically.</div>`;
    return;
  }
  faqBuilderContainer.innerHTML = state.draftFaq.map((item, idx) => `
    <div class="officer-review-card">
      <div style="display: flex; justify-content: space-between; margin-bottom: 0.4rem;">
        <strong style="color: var(--gold-100);">Item #${idx + 1}</strong>
        <button type="button" class="btn-danger" onclick="removeDraftFaq(${idx})" style="padding: 0.2rem 0.5rem; font-size: 0.75rem;">✕ Remove</button>
      </div>
      <div class="form-group">
        <label>Question</label>
        <input type="text" class="form-control" value="${escapeAttr(item.q || '')}" oninput="updateDraftFaq(${idx}, 'q', this.value)">
      </div>
      <div class="form-group">
        <label>Answer / Description</label>
        <textarea class="form-control" rows="2" oninput="updateDraftFaq(${idx}, 'a', this.value)">${escapeHtml(item.a || '')}</textarea>
      </div>
    </div>
  `).join('');
}

window.updateDraftFaq = function(idx, field, val) {
  if (!state.draftFaq[idx]) return;
  state.draftFaq[idx][field] = val;
  setSettingsDirty('faq', true);
};

window.removeDraftFaq = function(idx) {
  state.draftFaq.splice(idx, 1);
  setSettingsDirty('faq', true);
  renderFaqBuilder();
};

document.getElementById('btnAddFaqItem').addEventListener('click', () => {
  state.draftFaq.push({ q: 'New Question', a: 'Answer description...' });
  setSettingsDirty('faq', true);
  renderFaqBuilder();
});

/**
 * Setup Master Data & JSON Power Editor
 */
function setupDataEditor() {
  // Wire dirty-tracking listeners for Announcement & Modules
  dataEditorAnnounceText?.addEventListener('input', () => setSettingsDirty('announcementModules', true));
  [
    dataEditorAnnounceEnabled,
    dataEditorAnnounceType,
    document.getElementById('modToggleLeaderboard'),
    document.getElementById('modToggleBounties'),
    document.getElementById('modToggleFaq')
  ].forEach(el => {
    el?.addEventListener('change', () => setSettingsDirty('announcementModules', true));
  });

  // Wire dirty-tracking listeners for Weekly Cap
  document.getElementById('editorWeeklyCapAmount')?.addEventListener('input', () => setSettingsDirty('weeklyCap', true));
  document.getElementById('editorWeeklyCapEnabled')?.addEventListener('change', () => setSettingsDirty('weeklyCap', true));
  document.getElementById('editorWeeklyResetDay')?.addEventListener('change', () => setSettingsDirty('weeklyCap', true));

  // Wire dirty-tracking listeners for Leaderboard Defaults
  [
    'editorDefaultAwardBones',
    'editorDefaultDeductBones',
    'editorDefaultAwardReason',
    'editorDefaultDeductReason'
  ].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => setSettingsDirty('leaderboardDefaults', true));
  });

  // Unified Discard button handler for Officer settings cards (except armoryConfig which binds its own handler)
  document.addEventListener('click', (e) => {
    const discardBtn = e.target.closest('[data-discard-section]');
    if (!discardBtn) return;
    const section = discardBtn.getAttribute('data-discard-section');
    if (!section || section === 'armoryConfig') return;
    discardSettingsSection(section);
  });

  // 1. Save Announcement & Modules
  const btnSaveAnnounce = document.getElementById('btnSaveAnnouncementAndModules');
  if (btnSaveAnnounce) {
    btnSaveAnnounce.addEventListener('click', async () => {
      const announcement = {
        enabled: dataEditorAnnounceEnabled ? dataEditorAnnounceEnabled.checked : true,
        text: dataEditorAnnounceText ? dataEditorAnnounceText.value.trim() : '',
        type: dataEditorAnnounceType ? dataEditorAnnounceType.value : 'gold'
      };

      const prevFaqItems = state.bseState?.siteModules?.faq?.items || state.draftFaq || [];
      const siteModules = {
        leaderboard: {
          enabled: document.getElementById('modToggleLeaderboard')?.checked !== false,
          title: 'Ledger',
          order: 1
        },
        bounties: {
          enabled: document.getElementById('modToggleBounties')?.checked !== false,
          title: 'Bounty Board',
          order: 2
        },
        shop: {
          enabled: false,
          title: 'Exchange Shop',
          order: 3
        },
        faq: {
          enabled: document.getElementById('modToggleFaq')?.checked !== false,
          title: 'How to Spend',
          order: 4,
          items: prevFaqItems
        }
      };

      try {
        const res = await fetch('/api/exchange/settings/officer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branding: { announcement },
            siteModules
          })
        });
        const data = await res.json();
        if (res.ok) {
          setSettingsDirty('announcementModules', false);
          showToast('Announcement and modules updated.');
          await refreshBseState();
        } else {
          showToast(`Failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    });
  }

  // 2. Save Prestige Ranks
  const btnSaveRanks = document.getElementById('btnSaveRanksHierarchy');
  if (btnSaveRanks) {
    btnSaveRanks.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/exchange/settings/officer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ranks: state.draftRanks
          })
        });
        const data = await res.json();
        if (res.ok) {
          setSettingsDirty('ranks', false);
          showToast('Prestige ranks updated.');
          await refreshBseState();
        } else {
          showToast(`Failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    });
  }

  // 3. Save Additional Q&A Content
  const btnSaveFaq = document.getElementById('btnSaveFaqItems');
  if (btnSaveFaq) {
    btnSaveFaq.addEventListener('click', async () => {
      try {
        const currentModules = state.bseState?.siteModules || {};
        const prevFaq = currentModules.faq || { enabled: true, title: 'How to Spend', order: 4 };
        const normalizedTitle = (!prevFaq.title || prevFaq.title === 'Rules & FAQ' || prevFaq.title === 'FAQ')
          ? 'How to Spend'
          : prevFaq.title;
        const updatedModules = {
          ...currentModules,
          faq: {
            ...prevFaq,
            title: normalizedTitle,
            items: state.draftFaq
          }
        };

        const res = await fetch('/api/exchange/settings/officer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteModules: updatedModules
          })
        });
        const data = await res.json();
        if (res.ok) {
          setSettingsDirty('faq', false);
          showToast('How to Spend Q&A updated.');
          await refreshBseState();
        } else {
          showToast(`Failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    });
  }

  // 4. Save Leaderboard Default Bones Settings
  const btnSaveLbSettings = document.getElementById('btnSaveLeaderboardBonesSettingsEditor');
  if (btnSaveLbSettings) {
    btnSaveLbSettings.addEventListener('click', async () => {
      const award = document.getElementById('editorDefaultAwardBones')?.value;
      const deduct = document.getElementById('editorDefaultDeductBones')?.value;
      const awardRsn = document.getElementById('editorDefaultAwardReason')?.value;
      const deductRsn = document.getElementById('editorDefaultDeductReason')?.value;
      await saveLeaderboardBonesSettings(award, deduct, awardRsn, deductRsn);
    });
  }

  // 5. Save Weekly Bone Cap & Reset Day Settings
  const btnSaveWeeklyCap = document.getElementById('btnSaveWeeklyCapSettings');
  if (btnSaveWeeklyCap) {
    btnSaveWeeklyCap.addEventListener('click', async () => {
      const enabled = Boolean(document.getElementById('editorWeeklyCapEnabled')?.checked);
      const cap = parseInt(document.getElementById('editorWeeklyCapAmount')?.value, 10);
      const resetDay = parseInt(document.getElementById('editorWeeklyResetDay')?.value, 10);
      if (enabled && (isNaN(cap) || cap < 1)) {
        return showToast('Weekly Bone cap must be at least 1.');
      }
      try {
        const res = await fetch('/api/exchange/settings/weekly-cap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled, cap: isNaN(cap) ? 50 : cap, resetDay })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          setSettingsDirty('weeklyCap', false);
          const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
          showToast(data.weeklyCap.enabled
            ? `Weekly cap saved: ${data.weeklyCap.cap} Bones/week (resets ${dayNames[data.weeklyCap.resetDay]}).`
            : 'Weekly Bone cap disabled.');
          await refreshBseState();
        } else {
          showToast(`Failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    });
  }

}

function updateTithingPreviewAndPresets(goldAmount, bonesAmount) {
  const validGold = Number(goldAmount);
  const validBones = Number(bonesAmount);
  const isValid = Number.isFinite(validGold) && validGold > 0 && Number.isFinite(validBones) && validBones > 0;
  const k = isValid ? validBones / validGold : 1;
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  document.querySelectorAll('.tithing-preview-target').forEach(el => {
    if (!isValid) {
      el.innerHTML = `<span style="color: #fca5a5;">Enter positive numbers for Gold (Y), Bones (X), or Constant (k).</span>`;
      return;
    }
    const rateLabel = formatClientTithingRate({ goldAmount: validGold, bonesAmount: validBones }, currName);
    el.innerHTML = `Members see: <strong>${escapeHtml(rateLabel)}</strong> &bull; Constant <code>k = ${escapeHtml(formatClientTithingNumber(k))}</code>`;
  });

  document.querySelectorAll('.tithing-preset-chip').forEach(chip => {
    const cg = Number(chip.getAttribute('data-gold'));
    const cb = Number(chip.getAttribute('data-bones'));
    const matches = isValid && Math.abs((cb / cg) - k) < 1e-6;
    chip.classList.toggle('active', matches);
  });
}

function syncTithingEditorDisplays(goldAmount, bonesAmount, options = {}) {
  const { skipInput = null, rawK = null } = options;
  const validGold = Number(goldAmount);
  const validBones = Number(bonesAmount);
  const isValid = Number.isFinite(validGold) && validGold > 0 && Number.isFinite(validBones) && validBones > 0;
  const computedK = isValid ? Number((validBones / validGold).toFixed(6)) : '';

  document.querySelectorAll('.tithing-input-gold').forEach(input => {
    if (input !== skipInput) input.value = isValid ? validGold : '';
  });
  document.querySelectorAll('.tithing-input-bones').forEach(input => {
    if (input !== skipInput) input.value = isValid ? validBones : '';
  });
  document.querySelectorAll('.tithing-input-k').forEach(input => {
    if (input !== skipInput) input.value = rawK !== null ? rawK : computedK;
  });

  updateTithingPreviewAndPresets(goldAmount, bonesAmount);
}

function setupTithingSettingsControls() {
  document.querySelectorAll('.tithing-input-gold, .tithing-input-bones').forEach(input => {
    input.addEventListener('input', () => {
      setSettingsDirty('tithing', true);
      const card = input.closest('.officer-box');
      const g = Number(card?.querySelector('.tithing-input-gold')?.value);
      const b = Number(card?.querySelector('.tithing-input-bones')?.value);
      syncTithingEditorDisplays(g, b, { skipInput: input });
    });
  });

  document.querySelectorAll('.tithing-input-k').forEach(input => {
    input.addEventListener('input', () => {
      setSettingsDirty('tithing', true);
      const kVal = Number(input.value);
      if (Number.isFinite(kVal) && kVal > 0) {
        const pair = deriveClientTithingPairFromConstant(kVal);
        syncTithingEditorDisplays(pair.goldAmount, pair.bonesAmount, {
          skipInput: input,
          rawK: input.value
        });
      } else {
        updateTithingPreviewAndPresets(NaN, NaN);
      }
    });
  });

  document.querySelectorAll('.tithing-preset-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const g = Number(chip.getAttribute('data-gold'));
      const b = Number(chip.getAttribute('data-bones'));
      setSettingsDirty('tithing', true);
      syncTithingEditorDisplays(g, b);
    });
  });

  document.querySelectorAll('.tithing-save-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('.officer-box');
      const g = Number(card?.querySelector('.tithing-input-gold')?.value);
      const b = Number(card?.querySelector('.tithing-input-bones')?.value);
      const k = Number(card?.querySelector('.tithing-input-k')?.value);

      if (!Number.isFinite(g) || g <= 0 || !Number.isFinite(b) || b <= 0) {
        if (Number.isFinite(k) && k > 0) {
          const derived = deriveClientTithingPairFromConstant(k);
          syncTithingEditorDisplays(derived.goldAmount, derived.bonesAmount);
        } else {
          showToast('Please enter positive numbers for Gold (Y) and Bones (X).');
          return;
        }
      }

      const finalGold = Number(card?.querySelector('.tithing-input-gold')?.value);
      const finalBones = Number(card?.querySelector('.tithing-input-bones')?.value);

      const originalLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        const res = await fetch('/api/exchange/settings/tithing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goldAmount: finalGold,
            bonesAmount: finalBones
          })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          setSettingsDirty('tithing', false);
          showToast(`Guild Tithing rate updated: ${data.rateText}`);
          await refreshBseState();
        } else {
          showToast(`Failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Error: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
    });
  });

  const btnEnsureTithing = document.getElementById('btnEnsureTithingBounty');
  if (btnEnsureTithing) {
    btnEnsureTithing.addEventListener('click', async () => {
      const existing = (state.bseState?.bounties || []).find(b => b.bountyType === 'tithing');
      btnEnsureTithing.disabled = true;
      try {
        if (existing) {
          await toggleBountyStatus(existing.id, 'active');
        } else {
          const res = await fetch('/api/exchange/bounty/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: 'Guild Tithing',
              bountyType: 'tithing',
              rewardBones: resolveClientTithingConfig().bonesAmount,
              category: 'Economy',
              description: 'Donate Gold directly to the Guild Bank Vault to support consumables, repairs, and guild operations. Claim Bones based on the current guild exchange rate.',
              bonuses: []
            })
          });
          if (res.ok) {
            showToast('Guild Tithing bounty posted to the Bounty Board!');
            await refreshBseState();
          } else {
            const err = await res.json().catch(() => ({}));
            showToast(`Failed: ${err.error || 'Server error'}`);
          }
        }
      } finally {
        btnEnsureTithing.disabled = false;
      }
    });
  }
}

function addCreateBonusRow(desc = '', amt = '') {
  const container = document.getElementById('createBountyBonusesList');
  if (!container) return;
  document.getElementById('noCreateBonusesMsg')?.remove();
  const row = document.createElement('div');
  row.className = 'create-bonus-row';
  row.innerHTML = `
    <input type="text" class="form-control create-bonus-desc" placeholder="e.g. Complete in under 30 minutes / zero deaths" value="${escapeHtml(desc)}">
    <input type="number" class="form-control create-bonus-amount" min="1" placeholder="+ Extra Bones (e.g. 15)" value="${amt !== '' && amt !== null && amt !== undefined ? escapeHtml(String(amt)) : ''}">
    <button type="button" class="btn-danger" style="padding: 0.35rem 0.55rem; font-size: 0.75rem;" onclick="removeCreateBonusRow(this)" title="Remove bonus">✕</button>
  `;
  container.appendChild(row);
}

window.removeCreateBonusRow = function(btn) {
  const container = document.getElementById('createBountyBonusesList');
  btn?.closest('.create-bonus-row')?.remove();
  if (container && !container.querySelector('.create-bonus-row')) {
    container.innerHTML = `<div id="noCreateBonusesMsg" style="font-size: 0.75rem; color: var(--text-dim);">No optional bonus objectives. Click "+ Add Bonus" to add one.</div>`;
  }
};

function resetCreateBountyBonusRows() {
  const container = document.getElementById('createBountyBonusesList');
  if (!container) return;
  container.innerHTML = '';
  addCreateBonusRow();
}

function syncCreateBountyTypeFields() {
  const typeSelect = document.getElementById('newBountyType');
  const rewardGroup = document.getElementById('newBountyRewardGroup');
  const tithingInfo = document.getElementById('newBountyTithingInfo');
  const rateInfoEl = document.getElementById('newBountyTithingRateInfo');
  const catSelect = document.getElementById('newBountyCategory');
  const titleInput = document.getElementById('newBountyTitle');
  if (!typeSelect) return;

  const isTithing = typeSelect.value === 'tithing';
  if (rewardGroup) rewardGroup.style.display = isTithing ? 'none' : 'block';
  if (tithingInfo) tithingInfo.style.display = isTithing ? 'block' : 'none';

  if (isTithing) {
    const tithingCfg = resolveClientTithingConfig();
    const currName = state.bseState?.branding?.currencyName || 'Bones';
    if (rateInfoEl) {
      rateInfoEl.textContent = `Uses global rate: ${formatClientTithingRate(tithingCfg, currName)} (k = ${formatClientTithingNumber(tithingCfg.ratio)})`;
    }
    if (catSelect && catSelect.value === 'Raid') {
      catSelect.value = 'Economy';
    }
    if (titleInput && !titleInput.value.trim()) {
      titleInput.placeholder = 'e.g. Guild Tithing';
    }
  } else if (titleInput) {
    titleInput.placeholder = 'e.g. Molten Core Full Clear';
  }
}

function setupCreateBountyFormControls() {
  resetCreateBountyBonusRows();
  syncCreateBountyTypeFields();

  document.getElementById('btnAddCreateBonus')?.addEventListener('click', () => {
    addCreateBonusRow();
  });

  document.getElementById('newBountyType')?.addEventListener('change', () => {
    syncCreateBountyTypeFields();
  });
}

/**
 * Render Officer Bounties Control
 */
function renderOfficerBountiesList() {
  const bounties = state.bseState?.bounties || [];
  if (!officerBountiesList) return;
  if (!bounties.length) {
    officerBountiesList.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-muted); padding: 1rem; text-align: center;">No bounties created yet.</div>`;
    return;
  }
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const tithingCfg = resolveClientTithingConfig();
  const tithingRateStr = formatClientTithingRate(tithingCfg, currName);

  officerBountiesList.innerHTML = bounties.map(b => {
    const bonusCount = Array.isArray(b.bonuses) ? b.bonuses.length : 0;
    const bonusLabel = bonusCount > 0 ? ` &bull; <span style="color:var(--gold-200);">${bonusCount} Bonus${bonusCount > 1 ? 'es' : ''}</span>` : '';
    const eventBadge = b.discordEventId ? ` &bull; <a href="${b.discordEventUrl || '#'}" target="_blank" style="color:var(--gold-300); text-decoration: underline;">Discord Event</a>` : '';
    const statusVal = b.status || 'active';
    const statusColor = statusVal === 'active'
      ? 'var(--success)'
      : (statusVal === 'paused' || statusVal === 'pending_review'
        ? 'var(--amber)'
        : (statusVal === 'completed' ? 'var(--gold-300)' : 'var(--danger)'));
    const sponsorName = b.creatorNickname || b.creatorUsername || 'Guild Member';
    const sponsorBadge = b.creatorId
      ? `<span style="font-size: 0.68rem; padding: 0.1rem 0.45rem; border-radius: 3px; background: rgba(74, 222, 128, 0.12); border: 1px solid rgba(74, 222, 128, 0.35); color: #86efac;">Sponsored by ${escapeHtml(sponsorName)}</span>`
      : '';
    const isTithing = b.bountyType === 'tithing';
    const tithingTypeBadge = isTithing
      ? `<span style="font-size: 0.68rem; padding: 0.1rem 0.45rem; border-radius: 3px; background: rgba(255, 209, 0, 0.12); border: 1px solid rgba(255, 209, 0, 0.35); color: var(--gold-300);">Guild Tithing</span>`
      : '';
    const rewardDisplay = isTithing
      ? `<span style="color: var(--gold-300); font-weight: 700; font-size: 0.92rem; margin-right: 0.5rem;">${escapeHtml(tithingRateStr)}</span>`
      : `<span style="color: var(--gold-300); font-weight: 700; font-size: 1rem; margin-right: 0.5rem;">+${b.rewardBones} ${currName}</span>`;

    return `
    <div class="officer-review-card" style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
      <div style="flex: 1; min-width: 220px;">
        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
          <strong style="color: var(--gold-100); font-size: 0.95rem;">${escapeHtml(b.title)}</strong>
          <span style="font-size: 0.7rem; padding: 0.1rem 0.4rem; border-radius: 3px; background: rgba(198, 155, 109, 0.15); border: 1px solid rgba(198, 155, 109, 0.3); color: var(--gold-300);">${escapeHtml(b.category || 'General')}</span>
          ${tithingTypeBadge}
          ${sponsorBadge}
        </div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.25rem;">
          ID: <code>${b.id}</code> &bull; Status: <strong style="color:${statusColor};">${statusVal}</strong>${bonusLabel}${eventBadge}
        </div>
        ${b.description ? `<div style="font-size: 0.8rem; color: var(--text-dim); margin-top: 0.35rem; line-height: 1.3;">${escapeHtml(b.description)}</div>` : ''}
      </div>
      <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
        ${rewardDisplay}
        <button class="btn-primary" style="padding: 0.35rem 0.75rem; font-size: 0.75rem;" onclick="openEditBountyModal('${b.id}')">Edit</button>
        ${statusVal === 'pending_review'
          ? `<button class="btn-success" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;" onclick="approveMemberBountyRequest('${b.id}')">Approve Request</button>`
          : `<button class="btn-secondary" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;" onclick="toggleBountyStatus('${b.id}', '${statusVal === 'active' ? 'paused' : 'active'}')">${statusVal === 'active' ? 'Pause' : 'Activate'}</button>`}
        <button class="btn-danger" style="padding: 0.35rem 0.65rem; font-size: 0.75rem;" onclick="deleteBounty('${b.id}')">Delete</button>
      </div>
    </div>
    `;
  }).join('');
}

/**
 * Render Officer Shop Items Control
 */
function renderOfficerShopList() {
  const items = state.bseState?.shop || [];
  officerShopList.innerHTML = items.map(i => `
    <div class="officer-review-card" style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
      <div>
        <strong style="color: var(--gold-100);">${i.title}</strong>
        <div style="font-size: 0.75rem; color: var(--text-muted);">
          ID: <code>${i.id}</code> &bull; ${i.unlimitedStock ? '∞ Unlimited' : `${i.stock} Stock`} &bull; Category: ${i.category || 'General'}
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 0.75rem;">
        <span style="color: var(--gold-300); font-weight: 700;">${i.costBones} Bones</span>
        <button class="btn-secondary" onclick="adjustShopStock('${i.id}', 10)">+10 Stock</button>
        <button class="btn-danger" onclick="deleteShopItem('${i.id}')">Delete</button>
      </div>
    </div>
  `).join('');
}

/**
 * Mirror backend reversibility rules so the Audit Trail Undo button accurately reflects live state
 */
function evaluateAuditEntryUndo(entry, bseState) {
  if (!entry || !entry.id) return { status: 'disabled', reason: 'Invalid audit entry' };
  if (entry.undoneAt) {
    const when = new Date(entry.undoneAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return { status: 'undone', reason: `Undone by ${entry.undoneBy || 'an Officer'} on ${when}` };
  }
  if (entry.action === 'AUDIT_UNDO') {
    return { status: 'disabled', reason: 'Reversal log entries cannot be undone directly' };
  }

  const wallets = bseState?.wallets || {};
  const bounties = bseState?.bounties || [];
  const claims = bseState?.claims || {};
  const deliveries = bseState?.deliveries || {};
  const meta = entry.undoMeta || null;

  switch (entry.action) {
    case 'AWARD':
    case 'DEDUCT':
    case 'PRESTIGE_PROMOTION':
    case 'MEMBER_HIDE':
    case 'MEMBER_UNHIDE':
    case 'BOUNTY_REWARD': {
      const tid = meta?.targetId || entry.targetId;
      if (!tid || !wallets[tid]) return { status: 'disabled', reason: 'Member wallet no longer in ledger' };
      return { status: 'allowed', reason: '' };
    }
    case 'SPENDABLE_BONES_OVERRIDE':
    case 'LIFETIME_BONES_ADJUST':
    case 'BOUNTY_STATS_ADJUST':
    case 'LEDGER_CORRECTION': {
      const tid = meta?.targetId || entry.targetId;
      if (!tid || !wallets[tid]) return { status: 'disabled', reason: 'Member wallet no longer in ledger' };
      if (meta?.kind === 'member_adjust') {
        return Array.isArray(meta.changedFields) && meta.changedFields.length > 0
          ? { status: 'allowed', reason: '' }
          : { status: 'disabled', reason: 'No changed fields recorded' };
      }
      if (entry.action === 'SPENDABLE_BONES_OVERRIDE' && entry.spendableBones !== null && entry.spendableBones !== undefined) {
        return { status: 'allowed', reason: '' };
      }
      if (entry.action === 'LEDGER_CORRECTION' && entry.spendableBones !== null && entry.spendableBones !== undefined && entry.amount) {
        return { status: 'allowed', reason: '' };
      }
      if (entry.action === 'LIFETIME_BONES_ADJUST' && /(\d+)\s*->\s*(\d+)/.test(String(entry.reason || ''))) {
        return { status: 'allowed', reason: '' };
      }
      return { status: 'disabled', reason: 'Legacy adjustment lacks previous values — adjust via Ledger Overrides' };
    }
    case 'BOUNTY_REQUEST_ESCROW': {
      const m = String(entry.reason || '').match(/"([^"]+)"/);
      const bounty = meta?.bountyId
        ? bounties.find(b => b.id === meta.bountyId)
        : bounties.find(b => b.creatorId === entry.targetId && m && b.title === m[1]);
      if (!bounty) return { status: 'disabled', reason: 'Bounty no longer exists or escrow already resolved' };
      if (bounty.status === 'rejected') return { status: 'disabled', reason: 'Escrow already refunded when rejected' };
      if (Object.values(claims).some(c => c.bountyId === bounty.id && c.status === 'approved')) {
        return { status: 'disabled', reason: 'Claim already approved for this bounty' };
      }
      return { status: 'allowed', reason: '' };
    }
    case 'BOUNTY_REQUEST_APPROVED': {
      const m = String(entry.reason || '').match(/"([^"]+)"/);
      const bounty = meta?.bountyId
        ? bounties.find(b => b.id === meta.bountyId)
        : bounties.find(b => b.creatorId === entry.targetId && m && b.title === m[1] && b.status === 'active');
      if (!bounty) return { status: 'disabled', reason: 'Bounty no longer exists' };
      if (bounty.status === 'rejected') return { status: 'disabled', reason: 'Bounty already rejected' };
      if (Object.values(claims).some(c => c.bountyId === bounty.id && c.status === 'approved')) {
        return { status: 'disabled', reason: 'Claim already approved for this bounty' };
      }
      return { status: 'allowed', reason: '' };
    }
    case 'BOUNTY_ESCROW_REFUND': {
      if (meta?.kind === 'bounty_escrow_refund' && meta.mode === 'bounty_delete' && meta.bountySnapshot) {
        return bounties.some(b => b.id === meta.bountySnapshot.id)
          ? { status: 'disabled', reason: 'Cancelled bounty already exists' }
          : { status: 'allowed', reason: '' };
      }
      const m = String(entry.reason || '').match(/"([^"]+)"/);
      const rejectedBounty = meta?.bountyId
        ? bounties.find(b => b.id === meta.bountyId && b.status === 'rejected')
        : bounties.find(b => b.creatorId === entry.targetId && m && b.title === m[1] && b.status === 'rejected');
      return rejectedBounty
        ? { status: 'allowed', reason: '' }
        : { status: 'disabled', reason: 'Legacy deleted bounty lacks snapshot — recreate manually' };
    }
    case 'SHOP_PURCHASE': {
      const m = String(entry.reason || '').match(/(order_[a-zA-Z0-9_]+)/);
      const orderId = meta?.orderId || (m ? m[1] : null);
      const delivery = orderId ? deliveries[orderId] : null;
      if (!delivery) return { status: 'disabled', reason: 'Order record no longer exists' };
      if (delivery.status === 'refunded') return { status: 'disabled', reason: 'Order already refunded' };
      if (!wallets[meta?.targetId || entry.targetId]) return { status: 'disabled', reason: 'Buyer wallet not found' };
      return { status: 'allowed', reason: '' };
    }
    case 'SHOP_REFUND': {
      const m = String(entry.reason || '').match(/(order_[a-zA-Z0-9_]+)/);
      const orderId = meta?.orderId || (m ? m[1] : null);
      const delivery = orderId ? deliveries[orderId] : null;
      return delivery && delivery.status === 'refunded'
        ? { status: 'allowed', reason: '' }
        : { status: 'disabled', reason: 'Refunded order no longer exists' };
    }
    case 'BATCH_AWARD': {
      if (meta?.kind === 'batch_award' && Array.isArray(meta.targetIds) && meta.targetIds.length > 0) {
        return { status: 'allowed', reason: '' };
      }
      const raw = String(entry.targetId || '');
      return raw && !raw.includes('more')
        ? { status: 'allowed', reason: '' }
        : { status: 'disabled', reason: 'Legacy batch list truncated — adjust members individually' };
    }
    case 'MEMBER_DELETE': {
      const tid = meta?.targetId || entry.targetId;
      if (!tid) return { status: 'disabled', reason: 'Missing deleted member ID' };
      return wallets[tid]
        ? { status: 'disabled', reason: 'Member wallet already exists in ledger' }
        : { status: 'allowed', reason: '' };
    }
    case 'ROSTER_DISCORD_SYNC':
    case 'ROSTER_AUTO_SYNC': {
      if (meta?.kind === 'roster_sync' && ((meta.joinedIds?.length || 0) > 0 || (meta.removedWallets?.length || 0) > 0)) {
        return { status: 'allowed', reason: '' };
      }
      return { status: 'disabled', reason: 'No member additions or removals in this sync to revert' };
    }
    default:
      return { status: 'disabled', reason: `Undo not supported for ${entry.action || 'this event'}` };
  }
}

window.undoAuditEntry = async function(entryId) {
  const entry = (state.bseState?.auditLog || []).find(e => e && e.id === entryId);
  if (!entry) {
    showToast('Audit entry not found.');
    return;
  }

  const check = evaluateAuditEntryUndo(entry, state.bseState);
  if (check.status !== 'allowed') {
    showToast(check.reason || 'Cannot undo this entry.');
    return;
  }

  const { text: badgeText } = formatAuditBadge(entry.action);
  const deltaText = entry.amount > 0 ? `+${entry.amount} Bones` : (entry.amount < 0 ? `${entry.amount} Bones` : 'No balance delta');

  const decision = await openOfficerDecisionModal({
    title: `Undo: ${badgeText}`,
    lead: `Target: ${entry.targetName || 'Member'} • Change: ${deltaText} — Confirm reverting this action and recording an Undone Action log.`,
    submitLabel: 'Confirm Undo',
    submitVariant: 'danger',
    fields: [
      {
        name: 'reason',
        label: 'Undo Reason (Optional)',
        type: 'text',
        value: '',
        placeholder: 'Why is this action being reverted?'
      }
    ]
  });
  if (!decision) return;

  try {
    const res = await fetch('/api/exchange/audit/undo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entryId,
        reason: (decision.reason || '').trim()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(data.undoEntry?.reason || `Undid ${badgeText} entry.`);
      await refreshBseState();
    } else {
      showToast(`Undo failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Undo error: ${err.message}`);
  }
};

/**
 * Render Live Audit Trail
 */
function renderAuditTrail() {
  if (!auditTrailTbody) return;
  const auditEntries = (state.bseState?.auditLog || []).slice(-100).reverse();
  if (!auditEntries.length) {
    auditTrailTbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-dim); padding: 1.5rem;">Audit events will appear as actions occur.</td></tr>`;
    return;
  }

  const query = (state.auditSearchQuery || document.getElementById('searchAuditTrail')?.value || '').trim().toLowerCase();
  const filteredEntries = query
    ? auditEntries.filter(e => {
        const { text: badgeText } = formatAuditBadge(e.action);
        const hay = [
          e.officerName,
          e.targetName,
          e.action,
          badgeText,
          e.reason
        ].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(query);
      })
    : auditEntries;

  if (!filteredEntries.length) {
    auditTrailTbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-dim); padding: 1.5rem;">No audit events match "${escapeHtml(query)}".</td></tr>`;
    return;
  }

  auditTrailTbody.innerHTML = filteredEntries.map(e => {
    const timeStr = new Date(e.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' +
                    new Date(e.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const { cls: badgeClass, text: badgeText } = formatAuditBadge(e.action);

    let amountHtml = '—';
    if (e.amount > 0) {
      amountHtml = `<span class="history-amount-positive">+${e.amount}</span>`;
    } else if (e.amount < 0) {
      amountHtml = `<span class="history-amount-negative">${e.amount}</span>`;
    } else if (e.amount === 0) {
      amountHtml = `<span class="history-amount-neutral">0</span>`;
    }

    const balAfter = e.spendableBones !== null && e.spendableBones !== undefined ? `${e.spendableBones} Bones` : '—';
    const undoState = evaluateAuditEntryUndo(e, state.bseState);

    let undoCellHtml = '';
    if (undoState.status === 'undone') {
      undoCellHtml = `<span class="audit-undone-pill" title="${escapeHtml(undoState.reason)}">Undone</span>`;
    } else if (undoState.status === 'allowed') {
      undoCellHtml = `<button type="button" class="btn-audit-undo" data-audit-undo-id="${escapeHtml(e.id)}" title="Revert this audit item">Undo</button>`;
    } else {
      undoCellHtml = `<button type="button" class="btn-audit-undo" disabled title="${escapeHtml(undoState.reason)}">Undo</button>`;
    }

    return `
      <tr class="${undoState.status === 'undone' ? 'audit-row-undone' : ''}">
        <td style="font-size: 0.75rem; color: var(--text-dim); white-space: nowrap;">${timeStr}</td>
        <td><span class="history-tx-badge ${badgeClass}">${badgeText}</span></td>
        <td style="font-weight: 600; font-size: 0.85rem;">${escapeHtml(e.officerName || 'System')}</td>
        <td style="font-size: 0.85rem; color: var(--gold-100);">${escapeHtml(e.targetName || '—')}</td>
        <td style="font-size: 0.9rem;">${amountHtml}</td>
        <td style="font-size: 0.85rem; color: var(--gold-300);">${balAfter}</td>
        <td style="font-size: 0.8rem; color: var(--text-muted);">${escapeHtml(e.reason || '—')}</td>
        <td style="text-align: right;">${undoCellHtml}</td>
      </tr>
    `;
  }).join('');
}

/**
 * Character Management Modal Logic
 */
let forceAddDraftCharacterFn = null;

function setupCharacterManagement() {
  btnOpenCharModal?.addEventListener('click', () => {
    openCharacterModal();
  });

  const clearDraftInputs = () => {
    const nEl = document.getElementById('newCharName');
    const rEl = document.getElementById('newCharRole');
    if (nEl) nEl.value = '';
    if (rEl) rEl.value = 'auto';
  };

  const inferCharacterRole = (verifiedMeta, selectedRole = 'auto') => {
    if (selectedRole && selectedRole !== 'auto') return selectedRole;
    const spec = String(verifiedMeta?.activeSpec || '').toLowerCase();
    if (spec.includes('protection') || spec.includes('feral') || spec.includes('bear')) return 'Tank';
    if (spec.includes('holy') || spec.includes('restoration') || spec.includes('discipline')) return 'Healer';
    return 'DPS';
  };

  const parseFallbackCharacterName = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return { name: '', surname: '', slug: '' };
    let first = clean;
    let last = '';
    if (clean.includes('-')) {
      const parts = clean.split('-').map(s => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        first = parts[0];
        last = parts.slice(1).join('-');
      }
    } else if (clean.includes(' ')) {
      const parts = clean.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        first = parts[0];
        last = parts.slice(1).join(' ');
      }
    }
    const cleanWord = w => w.toLowerCase().replace(/\s+/g, '');
    const slug = last ? `${cleanWord(first)}-${cleanWord(last)}` : cleanWord(first);
    return { name: first, surname: last, slug };
  };

  const addDraftCharacterToRoster = async ({ quietIfEmpty = false, allowUnverified = false } = {}) => {
    const rawName = (document.getElementById('newCharName')?.value || '').trim();
    const selectedRole = document.getElementById('newCharRole')?.value || 'auto';

    if (!rawName) {
      if (!quietIfEmpty) showToast('Please enter your character name.');
      return { ok: quietIfEmpty, added: false };
    }

    let verifiedMeta = null;
    if (!allowUnverified && window.BSEArmory?.verifyCharacterInput) {
      const verifyRes = await window.BSEArmory.verifyCharacterInput(rawName, {
        allowAutoPreview: false,
        forceRefresh: true
      });
      if (!verifyRes?.found) {
        if (!verifyRes?.ambiguous) {
          showToast(verifyRes?.message || 'Character not found on WoW Armory yet — check name or click Add Unverified Anyway.');
        } else {
          showToast('Multiple guildmates share that name — pick yours below.');
        }
        return { ok: false, added: false };
      }
      verifiedMeta = window.BSEArmory?.consumePendingVerifiedCharacter?.() || verifyRes.verifiedMeta || null;
    } else {
      verifiedMeta = window.BSEArmory?.consumePendingVerifiedCharacter?.() || null;
    }

    const parsedFallback = parseFallbackCharacterName(rawName);
    const name = verifiedMeta?.name || parsedFallback.name;
    const surname = verifiedMeta?.surname !== undefined ? verifiedMeta.surname : parsedFallback.surname;
    const slug = verifiedMeta?.slug || parsedFallback.slug;

    const existingIdx = slug
      ? state.userCharacters.findIndex(c => {
          const cSlug = c.slug || buildCharKeyClient(c);
          return cSlug === slug;
        })
      : -1;
    const existingEntry = existingIdx >= 0 ? state.userCharacters[existingIdx] : null;
    const isFirst = state.userCharacters.length === 0;

    const entry = {
      name,
      surname,
      slug,
      class: verifiedMeta?.className || existingEntry?.class || 'Warrior',
      role: inferCharacterRole(verifiedMeta, selectedRole),
      professions: verifiedMeta?.professions || existingEntry?.professions || '',
      isPrimary: existingEntry ? Boolean(existingEntry.isPrimary) : isFirst
    };

    const resolvedLevel = verifiedMeta?.level || existingEntry?.level || null;
    if (resolvedLevel) entry.level = resolvedLevel;

    const resolvedRuleset = verifiedMeta?.ruleset || existingEntry?.ruleset || '';
    if (resolvedRuleset) entry.ruleset = resolvedRuleset;

    if (verifiedMeta) {
      if (verifiedMeta.race) entry.race = verifiedMeta.race;
      if (verifiedMeta.avgItemLevel) entry.avgItemLevel = verifiedMeta.avgItemLevel;
      if (verifiedMeta.guildName) entry.guildName = verifiedMeta.guildName;
      if (verifiedMeta.avatarThumbUrl) entry.avatarThumbUrl = verifiedMeta.avatarThumbUrl;
      entry.armoryVerified = true;
      entry.lastArmorySyncAt = verifiedMeta.lastArmorySyncAt;
    } else if (existingEntry) {
      if (existingEntry.race) entry.race = existingEntry.race;
      if (existingEntry.avgItemLevel) entry.avgItemLevel = existingEntry.avgItemLevel;
      if (existingEntry.guildName) entry.guildName = existingEntry.guildName;
      if (existingEntry.avatarThumbUrl) entry.avatarThumbUrl = existingEntry.avatarThumbUrl;
      if (existingEntry.armoryVerified) entry.armoryVerified = true;
      if (existingEntry.lastArmorySyncAt) entry.lastArmorySyncAt = existingEntry.lastArmorySyncAt;
    }

    if (existingIdx >= 0) {
      state.userCharacters[existingIdx] = entry;
    } else {
      state.userCharacters.push(entry);
    }

    clearDraftInputs();
    renderCharacterModalList();
    return { ok: true, added: true, entry };
  };

  forceAddDraftCharacterFn = async () => {
    const res = await addDraftCharacterToRoster({ quietIfEmpty: false, allowUnverified: true });
    if (res.ok && res.added && res.entry) {
      const displayFull = res.entry.surname ? `${res.entry.name} ${res.entry.surname}` : res.entry.name;
      showToast(`Added ${displayFull} (Unverified). Click "Save Changes" to store.`);
    }
  };

  const addBtn = document.getElementById('btnAddCharacter');
  addBtn?.addEventListener('click', async () => {
    addBtn.disabled = true;
    const prevLabel = addBtn.textContent;
    addBtn.textContent = 'Verifying Armory...';
    try {
      const res = await addDraftCharacterToRoster({ quietIfEmpty: false });
      if (res.ok && res.added && res.entry) {
        const displayFull = res.entry.surname ? `${res.entry.name} ${res.entry.surname}` : res.entry.name;
        const lvBit = res.entry.level ? `Lv ${res.entry.level} ` : '';
        showToast(`Verified & added ${displayFull} (${lvBit}${res.entry.class}). Click "Save Changes" to store.`);
      }
    } finally {
      addBtn.disabled = false;
      addBtn.textContent = prevLabel || 'Verify & Add to Roster';
    }
  });

  document.getElementById('newCharName')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addBtn?.click();
    }
  });

  const saveBtn = document.getElementById('btnSaveCharacters');
  saveBtn?.addEventListener('click', async () => {
    saveBtn.disabled = true;
    const prevLabel = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';

    try {
      const hasDraft = Boolean((document.getElementById('newCharName')?.value || '').trim());
      if (hasDraft) {
        saveBtn.textContent = 'Verifying & Saving...';
        const draftRes = await addDraftCharacterToRoster({ quietIfEmpty: true });
        if (!draftRes.ok) return;
        saveBtn.textContent = 'Saving...';
      }

      const primary = state.userCharacters.find(c => c.isPrimary)?.name || state.userCharacters[0]?.name || null;
      const guildNote = (document.getElementById('modalGuildNoteInput')?.value || document.getElementById('memberGuildNoteInput')?.value || '').trim();

      const res = await fetch('/api/exchange/characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          characters: state.userCharacters,
          primaryCharacter: primary,
          guildNote
        })
      });
      const data = await res.json();
      if (res.ok) {
        const savedChars = (data.characters || []).map(c => ({ ...c }));
        bseFetchSeq++;
        if (state.user) {
          state.user.characters = savedChars.map(c => ({ ...c }));
          state.user.primaryCharacter = data.primaryCharacter || null;
          state.user.guildNote = data.guildNote || '';
        }
        state.userCharacters = savedChars.map(c => ({ ...c }));
        if (state.user?.id && state.bseState?.wallets) {
          const curWallet = state.bseState.wallets[state.user.id] || {
            discordId: state.user.id,
            username: state.user.username,
            globalName: state.user.globalName,
            serverNickname: state.user.serverNickname,
            spendableBones: state.user.spendableBones || 0,
            boneScore: state.user.boneScore || 0
          };
          curWallet.characters = savedChars.map(c => ({ ...c }));
          curWallet.primaryCharacter = data.primaryCharacter || null;
          curWallet.guildNote = data.guildNote || '';
          state.bseState.wallets[state.user.id] = curWallet;
        }
        if (walletPrimaryCharName) {
          walletPrimaryCharName.textContent = data.primaryCharacter || 'None';
        }
        if (document.getElementById('modalGuildNoteInput')) {
          document.getElementById('modalGuildNoteInput').value = data.guildNote || '';
        }
        document.getElementById('modalCharacters')?.classList.remove('active');
        showToast('Characters & Public Guild Note saved.');
        await refreshBseState();
      } else {
        showToast(data.error || 'Failed to save characters');
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = prevLabel || 'Save Changes';
    }
  });
}

function openCharacterModal() {
  const walletChars = (state.user?.id && state.bseState?.wallets?.[state.user.id]?.characters) || state.user?.characters || [];
  state.userCharacters = walletChars.map(c => ({ ...c }));
  window.BSEArmory?.consumePendingVerifiedCharacter?.();
  const nEl = document.getElementById('newCharName');
  const rEl = document.getElementById('newCharRole');
  if (nEl) nEl.value = '';
  if (rEl) rEl.value = 'auto';
  const savedNote = (state.user?.id && typeof state.bseState?.wallets?.[state.user.id]?.guildNote === 'string')
    ? state.bseState.wallets[state.user.id].guildNote
    : (state.user?.guildNote || '');
  if (document.getElementById('modalGuildNoteInput')) {
    document.getElementById('modalGuildNoteInput').value = savedNote;
  }
  renderCharacterModalList();
  document.getElementById('modalCharacters').classList.add('active');
}

function renderCharacterModalList() {
  const container = document.getElementById('characterListContainer');
  if (!state.userCharacters.length) {
    container.innerHTML = `<p style="color: var(--text-dim); font-size: 0.85rem; text-align: center; padding: 1rem;">No characters added yet. Enter your character name below to verify &amp; link!</p>`;
    return;
  }

  container.innerHTML = state.userCharacters.map((c, idx) => {
    const classCss = `class-${(c.class || 'warrior').toLowerCase().replace(/\s+/g, '-')}`;
    const roleCss = (c.role || 'dps').toLowerCase();
    const displayName = c.surname ? `${c.name} ${c.surname}` : c.name;
    const lvTag = c.level ? `<span class="ledger-char-lv">Lv ${escapeHtml(String(c.level))}</span>` : '';
    const rulesetTag = c.ruleset ? `<span class="char-pill" style="font-size:0.65rem;">${escapeHtml(c.ruleset)}</span>` : '';
    const verifiedBadge = c.armoryVerified
      ? `<span class="armory-verified-badge">Verified</span>`
      : '';
    const profs = c.professions ? `<span style="font-size:0.7rem; color:var(--text-muted);">(${escapeHtml(c.professions)})</span>` : '';

    return `
      <div style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-inner); padding: 0.6rem 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); margin-bottom: 0.4rem; gap: 0.65rem;">
        <div style="display: flex; align-items: center; gap: 0.6rem; flex: 1; min-width: 0;">
          <input type="radio" name="primaryCharRadio" ${c.isPrimary ? 'checked' : ''} onchange="setPrimaryCharacter(${idx})" title="Set as primary character" style="flex-shrink: 0;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; min-width: 0;">
            <span class="class-badge ${classCss}">${escapeHtml(displayName)}</span>
            ${lvTag}
            <span class="role-pill ${roleCss}">${escapeHtml(c.role || 'DPS')}</span>
            ${rulesetTag}
            ${verifiedBadge}
            ${profs}
            ${c.isPrimary ? '<span class="char-pill" style="font-size: 0.65rem;">PRIMARY</span>' : ''}
          </div>
        </div>
        <button type="button" class="btn-danger" style="padding: 0.25rem 0.55rem; font-size: 0.72rem; flex-shrink: 0;" onclick="removeCharacter(${idx})">✕</button>
      </div>
    `;
  }).join('');
}

window.setPrimaryCharacter = function(index) {
  state.userCharacters.forEach((c, idx) => {
    c.isPrimary = idx === index;
  });
  renderCharacterModalList();
};

window.removeCharacter = function(index) {
  state.userCharacters.splice(index, 1);
  if (state.userCharacters.length > 0 && !state.userCharacters.some(c => c.isPrimary)) {
    state.userCharacters[0].isPrimary = true;
  }
  renderCharacterModalList();
};

/**
 * Modals & Actions
 */
let activeConfirmResolver = null;
let activeDecisionResolver = null;

function resolveActiveConfirm(val) {
  const modal = document.getElementById('modalConfirmAction');
  if (modal) modal.classList.remove('active');
  if (activeConfirmResolver) {
    const fn = activeConfirmResolver;
    activeConfirmResolver = null;
    fn(Boolean(val));
  }
}

function resolveActiveDecision(val) {
  const modal = document.getElementById('modalOfficerDecision');
  if (modal) modal.classList.remove('active');
  if (activeDecisionResolver) {
    const fn = activeDecisionResolver;
    activeDecisionResolver = null;
    fn(val);
  }
}

function closeModalById(modalId) {
  if (modalId === 'modalConfirmAction') {
    resolveActiveConfirm(false);
    return;
  }
  if (modalId === 'modalOfficerDecision') {
    resolveActiveDecision(null);
    return;
  }
  document.getElementById(modalId)?.classList.remove('active');
}

function openConfirmModal({ title = 'Confirm Action', message = '', confirmLabel = 'Confirm', variant = 'primary' } = {}) {
  if (activeConfirmResolver) resolveActiveConfirm(false);
  const modal = document.getElementById('modalConfirmAction');
  const titleEl = document.getElementById('confirmActionTitle');
  const bodyEl = document.getElementById('confirmActionBody');
  const cancelBtn = document.getElementById('btnConfirmActionCancel');
  const submitBtn = document.getElementById('btnConfirmActionSubmit');

  if (!modal || !submitBtn) {
    return Promise.resolve(false);
  }

  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.textContent = message;
  submitBtn.textContent = confirmLabel;
  submitBtn.className = variant === 'danger'
    ? 'btn-danger'
    : (variant === 'success' ? 'btn-success' : 'btn-primary');

  modal.classList.add('active');
  setTimeout(() => {
    (variant === 'danger' ? cancelBtn : submitBtn)?.focus();
  }, 20);

  return new Promise(resolve => {
    activeConfirmResolver = resolve;
  });
}

function openOfficerDecisionModal({
  title = 'Officer Action',
  lead = '',
  submitLabel = 'Confirm',
  submitVariant = 'primary',
  fields = []
} = {}) {
  if (activeDecisionResolver) resolveActiveDecision(null);
  const modal = document.getElementById('modalOfficerDecision');
  const titleEl = document.getElementById('officerDecisionTitle');
  const leadEl = document.getElementById('officerDecisionLead');
  const fieldsEl = document.getElementById('officerDecisionFields');
  const submitBtn = document.getElementById('btnOfficerDecisionSubmit');

  if (!modal || !fieldsEl || !submitBtn) {
    return Promise.resolve(null);
  }

  if (titleEl) titleEl.textContent = title;
  if (leadEl) {
    leadEl.textContent = lead;
    leadEl.style.display = lead ? 'block' : 'none';
  }

  fieldsEl.innerHTML = fields.map((f, idx) => {
    const fieldId = `officerDecisionField_${idx}`;
    const minAttr = f.min !== undefined ? ` min="${escapeAttr(String(f.min))}"` : '';
    const maxAttr = f.max !== undefined ? ` max="${escapeAttr(String(f.max))}"` : '';
    const stepAttr = f.step !== undefined ? ` step="${escapeAttr(String(f.step))}"` : '';
    return `
      <div class="form-group">
        <label for="${fieldId}">${escapeHtml(f.label || f.name)}</label>
        <input
          type="${escapeAttr(f.type || 'text')}"
          class="form-control"
          id="${fieldId}"
          data-field-name="${escapeAttr(f.name)}"
          value="${escapeAttr(f.value !== undefined && f.value !== null ? String(f.value) : '')}"
          placeholder="${escapeAttr(f.placeholder || '')}"${minAttr}${maxAttr}${stepAttr}>
        ${f.hint ? `<small style="display: block; margin-top: 0.28rem; font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(f.hint)}</small>` : ''}
      </div>
    `;
  }).join('');

  submitBtn.textContent = submitLabel;
  submitBtn.className = submitVariant === 'danger'
    ? 'btn-danger'
    : (submitVariant === 'success' ? 'btn-success' : 'btn-primary');

  modal.classList.add('active');
  setTimeout(() => {
    fieldsEl.querySelector('input')?.focus();
  }, 20);

  return new Promise(resolve => {
    activeDecisionResolver = resolve;
  });
}

function setupModals() {
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      closeModalById(btn.getAttribute('data-close-modal'));
    });
  });

  document.querySelectorAll('.modal-overlay').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModalById(modal.id);
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const activeModals = Array.from(document.querySelectorAll('.modal-overlay.active'));
      if (activeModals.length) {
        closeModalById(activeModals[activeModals.length - 1].id);
      }
    }
  });

  document.getElementById('btnConfirmActionCancel')?.addEventListener('click', () => {
    resolveActiveConfirm(false);
  });

  document.getElementById('btnConfirmActionSubmit')?.addEventListener('click', () => {
    resolveActiveConfirm(true);
  });

  document.getElementById('btnOfficerDecisionCancel')?.addEventListener('click', () => {
    resolveActiveDecision(null);
  });

  document.getElementById('btnOfficerDecisionSubmit')?.addEventListener('click', () => {
    const result = {};
    document.querySelectorAll('#officerDecisionFields [data-field-name]').forEach(input => {
      const name = input.getAttribute('data-field-name');
      if (name) result[name] = input.value;
    });
    resolveActiveDecision(result);
  });

  document.getElementById('officerDecisionFields')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('btnOfficerDecisionSubmit')?.click();
    }
  });

  // Bones Adjust Stone Modal Handlers
  document.getElementById('btnModeAward')?.addEventListener('click', () => setBonesAdjustMode('award'));
  document.getElementById('btnModeDeduct')?.addEventListener('click', () => setBonesAdjustMode('deduct'));

  document.querySelectorAll('#bonesQuickChips .quick-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#bonesQuickChips .quick-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      const amt = chip.getAttribute('data-amt');
      const input = document.getElementById('bonesAdjustAmountInput');
      if (input && amt) {
        input.value = amt;
        updateBonesAdjustConfirmBtn();
      }
    });
  });

  document.getElementById('bonesAdjustAmountInput')?.addEventListener('input', () => {
    updateBonesAdjustConfirmBtn();
  });

  document.querySelectorAll('#bonesReasonChips .reason-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const reason = chip.getAttribute('data-reason');
      const input = document.getElementById('bonesAdjustReasonInput');
      if (input && reason) input.value = reason;
    });
  });

  document.getElementById('btnConfirmBonesAdjustExecute')?.addEventListener('click', async () => {
    if (!state.activeBonesAdjust) return;
    const { userId, memberName, mode } = state.activeBonesAdjust;
    const amount = parseInt(document.getElementById('bonesAdjustAmountInput').value, 10);
    const reason = (document.getElementById('bonesAdjustReasonInput').value || '').trim();

    if (isNaN(amount) || amount < 1) {
      showToast('Please enter a valid Bones amount (minimum 1).');
      return;
    }

    const endpoint = mode === 'award' ? '/api/exchange/award' : '/api/exchange/deduct';
    const defaultReason = mode === 'award' ? 'Guild contribution' : 'Ledger correction';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: userId, amount, reason: reason || defaultReason })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`${mode === 'award' ? 'Awarded +' : 'Deducted -'}${amount} Bones for ${memberName}.`);
        document.getElementById('modalBonesAdjust')?.classList.remove('active');
        await refreshBseState();
        if (state.inspectedMemberId === userId) {
          inspectMemberProfile(userId);
        }
      } else {
        showToast(`Failed: ${data.error || 'Server error'}`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });

  // Member Request Bounty Modal Handlers (Rank-Based Escrow)
  document.getElementById('btnOpenRequestBountyModal')?.addEventListener('click', openRequestBountyModal);
  document.getElementById('reqContractType')?.addEventListener('change', syncRequestBountyModalSummary);

  document.getElementById('btnSubmitRequestBountyExecute')?.addEventListener('click', async () => {
    const title = document.getElementById('reqBountyTitle')?.value.trim() || '';
    const contractType = document.getElementById('reqContractType')?.value === 'kill' ? 'kill' : 'help';
    const category = document.getElementById('reqBountyCategory')?.value || 'Guild';
    const description = document.getElementById('reqBountyDesc')?.value.trim() || '';
    const currName = state.bseState?.branding?.currencyName || 'Bones';
    const creationCost = calculateClientBountyCreationCost(state.user?.rankTier || 0);

    if (!title) {
      showToast('Please enter a contract title.');
      return;
    }
    const userSpendable = state.user?.spendableBones || 0;
    if (creationCost > userSpendable) {
      showToast(`Insufficient ${currName}. Posting costs ${creationCost} ${currName} at your rank (you have ${userSpendable}).`);
      return;
    }
    if (!description) {
      showToast('Please provide contract objective and requirements.');
      return;
    }

    try {
      const res = await fetch('/api/exchange/bounty/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          contractType,
          category,
          description
        })
      });
      const data = await res.json();
      if (res.ok) {
        const escrowed = Number(data.escrowBones ?? creationCost);
        showToast(escrowed > 0
          ? `Contract submitted! ${escrowed} ${currName} placed in escrow awaiting officer approval.`
          : 'Free rank contract submitted awaiting officer approval!');
        document.getElementById('modalRequestBounty')?.classList.remove('active');
        await refreshBseState();
      } else {
        showToast(`Failed: ${data.error || 'Server error'}`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });

  document.getElementById('btnSubmitGeneralClaim').addEventListener('click', () => {
    openClaimModal();
  });

  document.getElementById('claimGoldAmount')?.addEventListener('input', () => {
    updateClaimTithingPreview();
  });

  // Submit Claim Execute (Proof URL is optional)
  document.getElementById('btnSubmitClaimExecute').addEventListener('click', async () => {
    const bountyId = document.getElementById('claimBountySelect').value;
    const selectedBounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
    const isTithing = selectedBounty?.bountyType === 'tithing';
    const characterName = document.getElementById('claimCharacterSelect').value;
    const proofUrl = document.getElementById('claimProofUrl').value.trim();
    const notes = document.getElementById('claimNotes').value.trim();

    let goldDonated;
    if (isTithing) {
      goldDonated = Number(document.getElementById('claimGoldAmount')?.value);
      if (!Number.isFinite(goldDonated) || goldDonated <= 0) {
        showToast('Please enter the positive Gold amount donated to the guild vault.');
        return;
      }
      const earnedBones = calculateClientTithingBones(goldDonated);
      if (earnedBones < 1) {
        const currName = state.bseState?.branding?.currencyName || 'Bones';
        const minGold = formatClientTithingNumber(getClientMinimumGoldForOneBone());
        const rateStr = formatClientTithingRate(null, currName);
        showToast(`At the current rate (${rateStr}), at least ${minGold} Gold is required to claim 1 Bone.`);
        return;
      }
    }

    // Collect checked bonus checkboxes
    const achievedBonusIds = [];
    document.querySelectorAll('.chk-claim-bonus:checked').forEach(chk => {
      const bId = chk.getAttribute('data-bonus-id');
      if (bId) achievedBonusIds.push(bId);
    });

    try {
      const payload = {
        bountyId,
        characterName,
        proofUrl,
        notes,
        achievedBonusIds,
        discordId: state.user?.id,
        discordUsername: state.user?.username
      };
      if (isTithing) {
        payload.goldDonated = goldDonated;
      }

      const res = await fetch('/api/exchange/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Claim submitted. Dispatched to Discord Officers for review.');
        document.getElementById('modalClaim').classList.remove('active');
        await refreshBseState();
      } else {
        showToast(`Error: ${data.error || 'Failed to submit'}`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  });

  // Buy Execute
  document.getElementById('btnConfirmBuyExecute').addEventListener('click', async () => {
    if (!state.selectedItemForBuy) return;
    const characterName = document.getElementById('buyRecipientCharSelect').value;

    try {
      const res = await fetch('/api/exchange/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: state.selectedItemForBuy.id,
          discordId: state.user?.id,
          characterName
        })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Purchased ${state.selectedItemForBuy.title}. Delivery ticket dispatched to Officers.`);
        document.getElementById('modalBuy').classList.remove('active');
        await refreshBseState();
      } else {
        showToast(data.error || 'Purchase failed');
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  // Edit Bounty Modal Handlers
  document.getElementById('btnAddEditBonus')?.addEventListener('click', addEditBonusRow);
  document.getElementById('editBountyType')?.addEventListener('change', syncEditBountyTypeFields);

  document.getElementById('btnSaveEditedBounty')?.addEventListener('click', async () => {
    const bountyId = document.getElementById('editBountyId').value;
    const title = document.getElementById('editBountyTitle').value.trim();
    const bountyType = document.getElementById('editBountyType')?.value === 'tithing' ? 'tithing' : 'fixed';
    const rawReward = parseInt(document.getElementById('editBountyReward').value, 10);
    const category = document.getElementById('editBountyCategory').value;
    const status = document.getElementById('editBountyStatus').value;
    const description = document.getElementById('editBountyDesc').value.trim();

    if (!title || (bountyType !== 'tithing' && (isNaN(rawReward) || rawReward < 0))) {
      showToast('Please enter a title and valid reward amount (0 or higher).');
      return;
    }

    const rewardBones = bountyType === 'tithing'
      ? (Number.isNaN(rawReward) ? resolveClientTithingConfig().bonesAmount : Math.max(0, rawReward))
      : rawReward;

    const bonusRows = document.querySelectorAll('#editBountyBonusesList .edit-bonus-row');
    const bonuses = [];
    const baseTs = Date.now();
    bonusRows.forEach((row, idx) => {
      const desc = row.querySelector('.edit-bonus-desc')?.value.trim() || '';
      const amt = parseInt(row.querySelector('.edit-bonus-amount')?.value, 10) || 0;
      if (desc && amt > 0) {
        bonuses.push({
          id: row.dataset.bonusId || `bonus_${baseTs}_${idx}`,
          description: desc,
          bonusBones: amt
        });
      }
    });

    const btnSave = document.getElementById('btnSaveEditedBounty');
    btnSave.disabled = true;
    btnSave.textContent = 'Saving...';

    try {
      const res = await fetch('/api/exchange/bounty/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bountyId,
          title,
          bountyType,
          rewardBones,
          category,
          status,
          description,
          bonuses
        })
      });

      if (res.ok) {
        showToast('Bounty updated successfully!');
        document.getElementById('modalEditBounty')?.classList.remove('active');
        await refreshBseState();
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(`Failed: ${err.error || 'Server error'}`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Save Bounty Changes';
    }
  });

  // Leaderboard Default Bones Settings Handlers
  document.getElementById('btnOpenLeaderboardBonesSettings')?.addEventListener('click', () => {
    openLeaderboardBonesSettingsModal();
  });

  document.getElementById('btnSaveLeaderboardBonesSettingsModal')?.addEventListener('click', async () => {
    const award = document.getElementById('modalSettingDefaultAwardBones')?.value;
    const deduct = document.getElementById('modalSettingDefaultDeductBones')?.value;
    const awardRsn = document.getElementById('modalSettingDefaultAwardReason')?.value;
    const deductRsn = document.getElementById('modalSettingDefaultDeductReason')?.value;
    await saveLeaderboardBonesSettings(award, deduct, awardRsn, deductRsn);
  });
}

function renderClaimBonusesForBounty(bountyId) {
  const container = document.getElementById('claimBonusesContainer');
  if (!container) return;
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  if (bounty && bounty.bonuses && bounty.bonuses.length) {
    container.style.display = 'block';
    container.innerHTML = `
      <label style="font-size: 0.8rem; color: var(--gold-300); font-weight: 700; margin-bottom: 0.35rem; display: block; text-transform: uppercase;">Optional Bonus Objectives Achieved:</label>
      <div style="background: var(--bg-inner); padding: 0.6rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle);">
        ${bounty.bonuses.map(bn => `
          <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.82rem; color: var(--text-main); margin-bottom: 0.3rem; cursor: pointer;">
            <input type="checkbox" class="chk-claim-bonus" data-bonus-id="${escapeHtml(bn.id)}">
            <span>⭐ ${escapeHtml(bn.description)} (<strong>+${bn.bonusBones} Bones</strong>)</span>
          </label>
        `).join('')}
      </div>
    `;
  } else {
    container.style.display = 'none';
    container.innerHTML = '';
  }
}

function updateClaimTithingPreview() {
  const input = document.getElementById('claimGoldAmount');
  const preview = document.getElementById('claimTithingPreview');
  if (!preview) return;

  const tithingCfg = resolveClientTithingConfig();
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const rateText = formatClientTithingRate(tithingCfg, currName);
  const raw = (input?.value || '').trim();

  preview.classList.remove('is-valid', 'is-warning');
  if (!raw) {
    preview.innerHTML = `Enter Gold donated to calculate your ${escapeHtml(currName)} payout. (Rate: <strong>${escapeHtml(rateText)}</strong>)`;
    return;
  }

  const goldVal = Number(raw);
  if (!Number.isFinite(goldVal) || goldVal <= 0) {
    preview.classList.add('is-warning');
    preview.textContent = 'Please enter a positive Gold amount greater than 0.';
    return;
  }

  const earnedBones = calculateClientTithingBones(goldVal, tithingCfg);
  if (earnedBones < 1) {
    const minGoldStr = formatClientTithingNumber(getClientMinimumGoldForOneBone(tithingCfg));
    preview.classList.add('is-warning');
    preview.innerHTML = `At <strong>${escapeHtml(rateText)}</strong>, at least <strong>${escapeHtml(minGoldStr)} Gold</strong> is needed to earn 1 ${escapeHtml(currName.toLowerCase() === 'bones' ? 'Bone' : currName)}.`;
    return;
  }

  const earnedUnit = currName.toLowerCase() === 'bones'
    ? (earnedBones === 1 ? 'Bone' : 'Bones')
    : currName;
  preview.classList.add('is-valid');
  preview.innerHTML = `Donating <strong>${escapeHtml(formatClientTithingNumber(goldVal))} Gold</strong> at <strong>${escapeHtml(rateText)}</strong> earns <strong style="color: #86efac;">+${earnedBones.toLocaleString()} ${escapeHtml(earnedUnit)}</strong>.`;
}

function updateClaimModalForBounty(bountyId) {
  renderClaimBonusesForBounty(bountyId);
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  const isTithing = bounty?.bountyType === 'tithing';
  const tithingSection = document.getElementById('claimTithingSection');
  const rateTextEl = document.getElementById('claimTithingRateText');
  const notesInput = document.getElementById('claimNotes');

  if (tithingSection) {
    tithingSection.style.display = isTithing ? 'block' : 'none';
  }
  if (isTithing) {
    const tithingCfg = resolveClientTithingConfig();
    const currName = state.bseState?.branding?.currencyName || 'Bones';
    if (rateTextEl) {
      rateTextEl.textContent = formatClientTithingRate(tithingCfg, currName);
    }
    if (notesInput) {
      notesInput.placeholder = 'Optional: vault deposit time, guild bank tab, or notes...';
    }
    updateClaimTithingPreview();
  } else if (notesInput) {
    notesInput.placeholder = 'Describe kill, participants, or details...';
  }
}

window.openClaimModal = function(bountyId) {
  const select = document.getElementById('claimBountySelect');
  const bounties = (state.bseState?.bounties || []).filter(b => (b.status || 'active') === 'active');
  if (!bounties.length) {
    showToast('There are no active bounties to claim right now.');
    return;
  }
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const tithingCfg = resolveClientTithingConfig();

  select.innerHTML = bounties.map(b => {
    const rateLabel = b.bountyType === 'tithing'
      ? formatClientTithingRate(tithingCfg, currName)
      : `+${b.rewardBones} ${currName}`;
    return `
      <option value="${b.id}" ${b.id === bountyId ? 'selected' : ''}>
        ${escapeHtml(b.title)} (${escapeHtml(rateLabel)})
      </option>
    `;
  }).join('');

  select.onchange = () => {
    updateClaimModalForBounty(select.value);
  };

  // Completing Character Select
  const charSelect = document.getElementById('claimCharacterSelect');
  const chars = state.user?.characters || [];
  const defaultChar = state.user?.preferences?.defaultCharacter || state.user?.primaryCharacter;

  if (chars.length) {
    charSelect.innerHTML = chars.map(c => `
      <option value="${c.name}" ${c.name === defaultChar ? 'selected' : ''}>
        ${c.name} (${c.class || 'Character'})
      </option>
    `).join('');
  } else {
    charSelect.innerHTML = `<option value="">Unlinked (Add characters in your wallet)</option>`;
  }

  const goldInput = document.getElementById('claimGoldAmount');
  if (goldInput) goldInput.value = '';
  document.getElementById('claimProofUrl').value = '';
  document.getElementById('claimNotes').value = '';

  const activeBountyId = bountyId || select.value;
  updateClaimModalForBounty(activeBountyId);

  document.getElementById('modalClaim').classList.add('active');
};

window.openBuyModal = function(itemId) {
  const item = (state.bseState?.shop || []).find(i => i.id === itemId);
  if (!item) return;
  state.selectedItemForBuy = item;

  const currentBones = state.user?.spendableBones || 0;
  const canAfford = currentBones >= item.costBones;
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  document.getElementById('buyModalBody').innerHTML = `
    <div style="font-size: 1.1rem; font-weight: 700; color: var(--gold-100); margin-bottom: 0.5rem;">${item.title}</div>
    <div style="color: var(--text-muted); margin-bottom: 1rem;">${item.description || ''}</div>
    <div style="background: var(--bg-inner); padding: 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: flex; justify-content: space-between;">
      <span>Item Cost:</span>
      <strong style="color: var(--gold-300);">${item.costBones} ${currName}</strong>
    </div>
    <div style="margin-top: 0.5rem; display: flex; justify-content: space-between; font-size: 0.85rem;">
      <span>Your Spendable ${currName}:</span>
      <strong>${currentBones} ${currName}</strong>
    </div>
    ${!canAfford ? `<div style="color: var(--danger); font-size: 0.85rem; margin-top: 0.5rem;">You need ${item.costBones - currentBones} more ${currName} for this item.</div>` : ''}
  `;

  // Populate recipient character dropdown
  const charSelect = document.getElementById('buyRecipientCharSelect');
  const chars = state.user?.characters || [];
  const defaultChar = state.user?.preferences?.defaultCharacter || state.user?.primaryCharacter;

  if (chars.length) {
    charSelect.innerHTML = chars.map(c => `
      <option value="${c.name}" ${c.name === defaultChar ? 'selected' : ''}>
        ${c.name} (${c.class || 'Character'})
      </option>
    `).join('');
  } else {
    charSelect.innerHTML = `<option value="">Primary Discord Handle (@${state.user?.username || 'Member'})</option>`;
  }

  document.getElementById('btnConfirmBuyExecute').disabled = !canAfford;
  document.getElementById('modalBuy').classList.add('active');
};

function openRankPromoteModal(nextRank) {
  const currentBones = state.user?.spendableBones || 0;
  const canAfford = currentBones >= nextRank.costBones;
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  document.getElementById('rankPromoteModalBody').innerHTML = `
    <p>Promote your Discord standing to <strong>${nextRank.title}</strong>!</p>
    <div style="background: var(--bg-inner); padding: 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); margin: 1rem 0;">
      <div style="display: flex; justify-content: space-between; margin-bottom: 0.3rem;">
        <span>Promotion Cost:</span>
        <strong style="color: var(--gold-300);">${nextRank.costBones} ${currName}</strong>
      </div>
      <div style="display: flex; justify-content: space-between; font-size: 0.85rem;">
        <span>Your Spendable ${currName}:</span>
        <strong>${currentBones} ${currName}</strong>
      </div>
    </div>
    <p style="font-size: 0.8rem; color: var(--text-muted);">
      Upon purchase, your Discord server role will be updated automatically.
    </p>
  `;

  document.getElementById('btnConfirmRankPromoteExecute').disabled = !canAfford;
  document.getElementById('btnConfirmRankPromoteExecute').onclick = async () => {
    try {
      const res = await fetch('/api/exchange/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetRankTier: nextRank.tier
        })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Promoted to ${nextRank.title}!`);
        document.getElementById('modalRankPromote').classList.remove('active');
        await refreshBseState();
      } else {
        showToast(`Promotion failed: ${data.error || 'Server error'}`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  document.getElementById('modalRankPromote').classList.add('active');
}

window.zoomImage = function(url) {
  document.getElementById('zoomImageTarget').src = url;
  document.getElementById('modalImageZoom').classList.add('active');
};

/**
 * Officer Panel Actions (Strictly verified)
 */
function setupOfficerTools() {
  // Member Autocomplete Search
  const awardTargetInput = document.getElementById('awardTargetInput');
  const awardTargetId = document.getElementById('awardTargetId');
  const searchResultsDiv = document.getElementById('memberSearchResults');

  awardTargetInput.addEventListener('input', async () => {
    const q = awardTargetInput.value.trim();
    if (q.length < 2) {
      searchResultsDiv.innerHTML = '';
      return;
    }
    const res = await fetch(`/api/exchange/members/search?q=${encodeURIComponent(q)}`);
    const members = await res.json();
    if (!members.length) {
      searchResultsDiv.innerHTML = `<div style="font-size: 0.75rem; color: var(--text-dim); padding: 0.2rem;">No members found.</div>`;
      return;
    }
    searchResultsDiv.innerHTML = members.map(m => `
      <div class="autocomplete-item" onclick="selectAwardTarget('${m.discordId}', '${m.serverNickname || m.username}')">
        <div>
          <strong>${m.serverNickname || m.username}</strong> (@${m.username})
        </div>
        <span style="font-size:0.7rem; color:var(--text-dim);">${m.discordId}</span>
      </div>
    `).join('');
  });

  window.selectAwardTarget = function(id, name) {
    awardTargetInput.value = name;
    awardTargetId.value = id;
    searchResultsDiv.innerHTML = '';
    loadMemberIntoInspector(id);
  };

  // Award Currency
  document.getElementById('btnExecuteAward').addEventListener('click', async () => {
    const targetId = awardTargetId.value || awardTargetInput.value.trim();
    const amount = parseInt(document.getElementById('awardAmountInput').value, 10);
    const reason = document.getElementById('awardReasonInput').value.trim();

    if (!targetId || !amount || amount < 1) {
      showToast('Please specify target member and valid amount.');
      return;
    }

    const res = await fetch('/api/exchange/award', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId, amount, reason })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const granted = data.grantedAmount ?? amount;
      const capSuffix = data.capped ? ` (capped at weekly limit ${data.weeklyEarned}/${data.weeklyCap})` : '';
      showToast(`Awarded +${granted}${capSuffix}.`);
      document.getElementById('awardAmountInput').value = '';
      document.getElementById('awardReasonInput').value = '';
      await refreshBseState();
      loadMemberIntoInspector(targetId);
    } else {
      showToast(data.error || 'Award failed.');
    }
  });

  // Deduct Currency
  document.getElementById('btnExecuteDeduct').addEventListener('click', async () => {
    const targetId = awardTargetId.value || awardTargetInput.value.trim();
    const amount = parseInt(document.getElementById('awardAmountInput').value, 10);
    const reason = document.getElementById('awardReasonInput').value.trim();

    if (!targetId || !amount || amount < 1) {
      showToast('Please specify target member and valid amount.');
      return;
    }

    const res = await fetch('/api/exchange/deduct', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId, amount, reason })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(`Deducted -${amount}.`);
      await refreshBseState();
      loadMemberIntoInspector(targetId);
    } else {
      showToast(data.error || 'Deduct failed.');
    }
  });

  // Save Member Ledger Correction
  document.getElementById('btnSaveMemberAdjust')?.addEventListener('click', async () => {
    if (!state.inspectedMemberId) return;
    const rawSpendable = document.getElementById('inspectorSpendable')?.value.trim() ?? '';
    const rawScore = document.getElementById('inspectorScore')?.value.trim() ?? '';
    const rawCompleted = document.getElementById('inspectorBountiesCompleted')?.value.trim() ?? '';
    const rawPosted = document.getElementById('inspectorPostedBounties')?.value.trim() ?? '';
    const reasonEl = document.getElementById('inspectorReason');
    const reason = reasonEl?.value.trim() || '';
    const officerHidden = inspectorOfficerHidden ? inspectorOfficerHidden.checked : false;

    const payload = {
      targetId: state.inspectedMemberId,
      officerHidden,
      reason
    };

    if (rawSpendable !== '') {
      const spendable = parseInt(rawSpendable, 10);
      if (isNaN(spendable) || spendable < 0) {
        showToast('Invalid Spendable Balance override (must be 0 or higher).');
        return;
      }
      payload.spendableBones = spendable;
    }
    if (rawScore !== '') {
      const score = parseInt(rawScore, 10);
      if (isNaN(score) || score < 0) {
        showToast('Invalid Career Score override (must be 0 or higher).');
        return;
      }
      payload.boneScore = score;
    }
    if (rawCompleted !== '') {
      const completed = parseInt(rawCompleted, 10);
      if (isNaN(completed) || completed < 0) {
        showToast('Invalid Bounties Completed override (must be 0 or higher).');
        return;
      }
      payload.bountiesCompleted = completed;
    }
    if (rawPosted !== '') {
      const posted = parseInt(rawPosted, 10);
      if (isNaN(posted) || posted < 0) {
        showToast('Invalid Posted Bounties override (must be 0 or higher).');
        return;
      }
      payload.postedBountiesCompleted = posted;
    }

    const res = await fetch('/api/exchange/member/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const toastMsg = data.action === 'SPENDABLE_BONES_OVERRIDE'
        ? `Overrode Spendable Bones to ${(data.wallet?.spendableBones ?? 0).toLocaleString()} (separate from weekly cap).`
        : 'Member ledger corrected successfully.';
      showToast(toastMsg);
      if (reasonEl) reasonEl.value = '';
      await refreshBseState();
      loadMemberIntoInspector(state.inspectedMemberId);
    } else {
      showToast(data.error || 'Failed to update ledger.');
    }
  });

  document.getElementById('btnPurgeInspectedMember')?.addEventListener('click', () => {
    if (!state.inspectedMemberId) return;
    const w = state.bseState?.wallets?.[state.inspectedMemberId];
    if (!w) return;
    const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
    window.quickDeleteMember?.(state.inspectedMemberId, name, w.spendableBones || 0, w.boneScore || 0);
  });

  // Officer Connect Member Main Character (Inspector)
  const inspectorCharInput = document.getElementById('inspectorCharNameInput');
  const inspectorCharSuggestions = document.getElementById('inspectorCharSuggestions');
  document.getElementById('btnOfficerLinkMainChar')?.addEventListener('click', () => {
    window.officerSubmitMemberCharLink?.();
  });
  inspectorCharInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (inspectorCharSuggestions) inspectorCharSuggestions.style.display = 'none';
      window.officerSubmitMemberCharLink?.();
    } else if (e.key === 'Escape') {
      if (inspectorCharSuggestions) inspectorCharSuggestions.style.display = 'none';
    }
  });
  inspectorCharInput?.addEventListener('input', () => {
    renderInspectorCharSuggestions(inspectorCharInput.value);
  });
  inspectorCharInput?.addEventListener('focus', () => {
    if (inspectorCharInput.value.trim().length >= 2) {
      renderInspectorCharSuggestions(inspectorCharInput.value);
    } else {
      // Warm up cached guild roster silently for fast autocomplete
      fetchOfficerGuildRosterForAutocomplete().catch(() => {});
    }
  });
  document.addEventListener('click', (e) => {
    if (!inspectorCharSuggestions || inspectorCharSuggestions.style.display === 'none') return;
    if (!e.target.closest('.inspector-char-input-wrap')) {
      inspectorCharSuggestions.style.display = 'none';
    }
  });

  // Open Create Guild Bounty Modal
  document.getElementById('btnOpenCreateBountyModal')?.addEventListener('click', () => {
    const titleEl = document.getElementById('newBountyTitle');
    const rewardEl = document.getElementById('newBountyReward');
    const descEl = document.getElementById('newBountyDesc');
    const typeEl = document.getElementById('newBountyType');
    if (titleEl) titleEl.value = '';
    if (rewardEl) rewardEl.value = '';
    if (descEl) descEl.value = '';
    if (typeEl) typeEl.value = 'fixed';

    syncCreateBountyTypeFields();
    resetCreateBountyBonusRows();

    const announceChk = document.getElementById('bountyAnnounceToggle');
    const announceFieldsBox = document.getElementById('bountyAnnounceFields');
    if (announceChk) announceChk.checked = false;
    if (announceFieldsBox) announceFieldsBox.style.display = 'none';

    const selBountyFormAnnounce = document.getElementById('bountyAnnounceChannel');
    if (selBountyFormAnnounce && cachedGuildChannels.length === 0) {
      fetchGuildChannels().then(channels => {
        const announceCh = state.bseState?.config?.channels?.announcementsChannelId;
        populateChannelSelect(selBountyFormAnnounce, channels, announceCh, 'Default Announcements Channel');
      });
    }

    document.getElementById('modalCreateBounty')?.classList.add('active');
  });

  // Toggle Collapsible Global Guild Tithing Exchange Rate Panel
  const tithingSettingsCard = document.getElementById('tithingSettingsCard');
  const btnToggleTithingEditor = document.getElementById('btnToggleTithingEditor');
  const btnCloseTithingEditor = document.getElementById('btnCloseTithingEditor');

  btnToggleTithingEditor?.addEventListener('click', () => {
    if (!tithingSettingsCard) return;
    const isHidden = tithingSettingsCard.style.display === 'none' || !tithingSettingsCard.style.display;
    tithingSettingsCard.style.display = isHidden ? 'block' : 'none';
    btnToggleTithingEditor.textContent = isHidden ? 'Close Rate Editor' : 'Adjust Rate';
  });

  btnCloseTithingEditor?.addEventListener('click', () => {
    if (tithingSettingsCard) tithingSettingsCard.style.display = 'none';
    if (btnToggleTithingEditor) btnToggleTithingEditor.textContent = 'Adjust Rate';
  });

  // Audit Trail Search Filter & Undo Actions
  const searchAuditTrailInput = document.getElementById('searchAuditTrail');
  searchAuditTrailInput?.addEventListener('input', () => {
    state.auditSearchQuery = searchAuditTrailInput.value;
    renderAuditTrail();
  });

  auditTrailTbody?.addEventListener('click', (evt) => {
    const undoBtn = evt.target.closest('button[data-audit-undo-id]');
    if (!undoBtn || undoBtn.disabled) return;
    const entryId = undoBtn.getAttribute('data-audit-undo-id');
    if (entryId) window.undoAuditEntry(entryId);
  });

  // Toggle Announcement & Discord Event Options
  const bountyAnnounceToggle = document.getElementById('bountyAnnounceToggle');
  const bountyAnnounceFields = document.getElementById('bountyAnnounceFields');
  if (bountyAnnounceToggle && bountyAnnounceFields) {
    bountyAnnounceToggle.addEventListener('change', () => {
      bountyAnnounceFields.style.display = bountyAnnounceToggle.checked ? 'block' : 'none';
      if (bountyAnnounceToggle.checked && !document.getElementById('bountyEventStart').value) {
        const d = new Date(Date.now() + 5 * 60000);
        const pad = n => String(n).padStart(2, '0');
        document.getElementById('bountyEventStart').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

        const dEnd = new Date(Date.now() + 7 * 86400000);
        document.getElementById('bountyEventEnd').value = `${dEnd.getFullYear()}-${pad(dEnd.getMonth() + 1)}-${pad(dEnd.getDate())}T${pad(dEnd.getHours())}:${pad(dEnd.getMinutes())}`;
      }
    });
  }

  // Create Bounty
  document.getElementById('btnCreateBounty')?.addEventListener('click', async () => {
    const bountyType = document.getElementById('newBountyType')?.value === 'tithing' ? 'tithing' : 'fixed';
    const title = document.getElementById('newBountyTitle').value.trim();
    const rawRewardBones = document.getElementById('newBountyReward').value;
    const parsedRewardBones = parseInt(rawRewardBones, 10);
    const category = document.getElementById('newBountyCategory').value;
    const description = document.getElementById('newBountyDesc').value.trim();

    const announce = Boolean(document.getElementById('bountyAnnounceToggle')?.checked);
    const announceChannelId = document.getElementById('bountyAnnounceChannel')?.value || null;
    const mentionType = document.getElementById('bountyAnnounceMention')?.value || 'everyone';
    const eventStartTime = document.getElementById('bountyEventStart')?.value || null;
    const eventEndTime = document.getElementById('bountyEventEnd')?.value || null;
    const eventLocation = document.getElementById('bountyEventLocation')?.value?.trim() || null;

    if (!title || (bountyType !== 'tithing' && (!rawRewardBones || isNaN(parsedRewardBones) || parsedRewardBones < 1))) {
      showToast(bountyType === 'tithing'
        ? 'Please enter a bounty title.'
        : 'Please enter a bounty title and valid reward.');
      return;
    }

    const rewardBones = bountyType === 'tithing'
      ? resolveClientTithingConfig().bonesAmount
      : parsedRewardBones;

    const bonuses = [];
    const bonusRows = document.querySelectorAll('#createBountyBonusesList .create-bonus-row');
    const baseTs = Date.now();
    for (let idx = 0; idx < bonusRows.length; idx++) {
      const row = bonusRows[idx];
      const bonusDesc = row.querySelector('.create-bonus-desc')?.value.trim() || '';
      const rawBonusAmt = row.querySelector('.create-bonus-amount')?.value.trim() || '';
      const bonusAmount = parseInt(rawBonusAmt, 10) || 0;

      if (!bonusDesc && !rawBonusAmt) continue;
      if (!bonusDesc || bonusAmount < 1) {
        showToast('Each bonus objective needs both a description and at least +1 Bone (or remove unused rows).');
        return;
      }

      bonuses.push({
        id: `bonus_${baseTs}_${idx}`,
        description: bonusDesc,
        bonusBones: bonusAmount
      });
    }

    const res = await fetch('/api/exchange/bounty/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        bountyType,
        rewardBones,
        category,
        description,
        bonuses,
        announce,
        announceChannelId,
        mentionType,
        eventStartTime,
        eventEndTime,
        eventLocation
      })
    });
    if (res.ok) {
      showToast(announce ? 'Bounty created, Discord event scheduled & announced!' : 'Bounty created successfully.');
      document.getElementById('newBountyTitle').value = '';
      document.getElementById('newBountyReward').value = '';
      document.getElementById('newBountyDesc').value = '';
      if (document.getElementById('newBountyType')) {
        document.getElementById('newBountyType').value = 'fixed';
      }
      syncCreateBountyTypeFields();
      resetCreateBountyBonusRows();
      if (document.getElementById('bountyAnnounceToggle')) {
        document.getElementById('bountyAnnounceToggle').checked = false;
        document.getElementById('bountyAnnounceFields').style.display = 'none';
      }
      document.getElementById('modalCreateBounty')?.classList.remove('active');
      await refreshBseState();
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(`Failed to create bounty: ${err.error || 'Server error'}`);
    }
  });

  // Create Shop Item
  document.getElementById('btnCreateShopItem')?.addEventListener('click', async () => {
    const title = document.getElementById('newItemTitle').value.trim();
    const costBones = document.getElementById('newItemCost').value;
    const category = document.getElementById('newItemCategory').value;
    const stock = document.getElementById('newItemStock').value;
    const unlimitedStock = document.getElementById('newItemUnlimited').checked;
    const fulfillmentNotes = document.getElementById('newItemFulfillment').value.trim();

    if (!title || !costBones) {
      showToast('Please enter item title and cost.');
      return;
    }

    const res = await fetch('/api/exchange/shop/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, costBones, category, stock, unlimitedStock, fulfillmentNotes })
    });
    if (res.ok) {
      showToast('Shop item added.');
      document.getElementById('newItemTitle').value = '';
      document.getElementById('newItemCost').value = '';
      await refreshBseState();
    }
  });

  // Push Standings to Discord
  if (btnSyncDiscordStandings) {
    btnSyncDiscordStandings.addEventListener('click', async () => {
      const orig = btnSyncDiscordStandings.textContent;
      btnSyncDiscordStandings.textContent = 'Pushing...';
      btnSyncDiscordStandings.disabled = true;
      try {
        const res = await fetch('/api/exchange/push-discord-standings', { method: 'POST' });
        const data = await res.json();
        if (res.ok) {
          showToast('Standings embeds successfully updated in Discord.');
        } else {
          showToast(`Push failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast('Network error pushing standings to Discord.');
      } finally {
        btnSyncDiscordStandings.textContent = orig;
        btnSyncDiscordStandings.disabled = false;
      }
    });
  }

  // Sync Guild Roster from Discord
  if (btnSyncDiscordRoster) {
    btnSyncDiscordRoster.addEventListener('click', async () => {
      const confirmed = await openConfirmModal({
        title: 'Sync Discord Guild Roster',
        message: 'Synchronize the guild roster from the Discord server?\nThis will import newly joined members, remove members who left, and refresh nicknames/avatars.',
        confirmLabel: 'Sync Roster',
        variant: 'primary'
      });
      if (!confirmed) return;

      const orig = btnSyncDiscordRoster.textContent;
      btnSyncDiscordRoster.textContent = 'Syncing...';
      btnSyncDiscordRoster.disabled = true;
      try {
        const res = await fetch('/api/exchange/sync-discord-roster', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Synced ${data.totalMembers} Discord members (${data.importedCount} joined, ${data.removedCount || 0} removed, ${data.updatedCount} refreshed).`);
          await refreshBseState();
        } else {
          showToast(`Sync failed: ${data.error || 'Server error'}`);
        }
      } catch (err) {
        showToast('Network error syncing Discord roster.');
      } finally {
        btnSyncDiscordRoster.textContent = orig;
        btnSyncDiscordRoster.disabled = false;
      }
    });
  }

  // Export Guild Ledger to CSV
  if (btnExportLedgerCsv) {
    btnExportLedgerCsv.addEventListener('click', () => {
      if (!state.bseState?.wallets) {
        showToast('No roster data to export.');
        return;
      }
      const wallets = Object.values(state.bseState.wallets);
      wallets.sort((a, b) => (b.boneScore || 0) - (a.boneScore || 0));

      const rows = [
        ['Rank', 'Discord ID', 'Username', 'Server Nickname', 'Primary Character', 'Class', 'Role', 'Spendable Bones', 'Lifetime Bones', 'Status', 'Guild Note']
      ];

      wallets.forEach((w, idx) => {
        const chars = w.characters || [];
        const prim = chars.find(c => c.isPrimary) || (w.primaryCharacter ? chars.find(c => c.name === w.primaryCharacter) : chars[0]);
        const charName = prim ? prim.name : (w.primaryCharacter || '');
        const charClass = prim ? prim.class : '';
        const charRole = prim ? prim.role : '';
        const status = w.officerHidden ? 'Officer Hidden' : ((w.boneScore || 0) === 0 && (w.spendableBones || 0) === 0 ? '0 Bones' : 'Active');

        rows.push([
          idx + 1,
          `"${w.discordId}"`,
          `"${(w.username || '').replace(/"/g, '""')}"`,
          `"${(w.serverNickname || w.globalName || '').replace(/"/g, '""')}"`,
          `"${charName.replace(/"/g, '""')}"`,
          `"${charClass.replace(/"/g, '""')}"`,
          `"${charRole.replace(/"/g, '""')}"`,
          w.spendableBones || 0,
          w.boneScore || 0,
          `"${status}"`,
          `"${(w.guildNote || '').replace(/"/g, '""')}"`
        ]);
      });

      const csvContent = rows.map(r => r.join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Black_Sands_Exchange_Ledger_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(`Exported ${wallets.length} members to CSV.`);
    });
  }
}

let cachedOfficerRosterMembers = null;
let cachedOfficerRosterFetchedAt = 0;

async function fetchOfficerGuildRosterForAutocomplete(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && Array.isArray(cachedOfficerRosterMembers) && (now - cachedOfficerRosterFetchedAt) < 120000) {
    return cachedOfficerRosterMembers;
  }
  const res = await fetch(`/api/exchange/armory/guild-roster${forceRefresh ? '?refresh=1' : ''}`);
  if (!res.ok) return cachedOfficerRosterMembers || [];
  const data = await res.json().catch(() => ({}));
  cachedOfficerRosterMembers = Array.isArray(data.members) ? data.members : [];
  cachedOfficerRosterFetchedAt = now;
  return cachedOfficerRosterMembers;
}

window.invalidateOfficerRosterCache = function(nextMembers = null) {
  if (Array.isArray(nextMembers)) {
    cachedOfficerRosterMembers = nextMembers;
    cachedOfficerRosterFetchedAt = Date.now();
  } else {
    cachedOfficerRosterMembers = null;
    cachedOfficerRosterFetchedAt = 0;
  }
};

async function renderInspectorCharSuggestions(rawQuery) {
  const box = document.getElementById('inspectorCharSuggestions');
  if (!box) return;
  const q = String(rawQuery || '').trim().toLowerCase();
  if (q.length < 2) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const members = await fetchOfficerGuildRosterForAutocomplete().catch(() => []);
  if (document.getElementById('inspectorCharNameInput')?.value.trim().toLowerCase() !== q) return;
  if (!Array.isArray(members) || !members.length) {
    box.style.display = 'none';
    return;
  }

  const matches = members
    .filter(m => {
      const disp = String(m.displayName || `${m.name || ''} ${m.surname || ''}`).toLowerCase();
      const slug = String(m.slug || '').toLowerCase();
      return disp.includes(q) || slug.includes(q);
    })
    .sort((a, b) => {
      const aUnlinked = a.matchType === 'unlinked' ? 0 : 1;
      const bUnlinked = b.matchType === 'unlinked' ? 0 : 1;
      if (aUnlinked !== bUnlinked) return aUnlinked - bUnlinked;
      return (Number(b.level) || 0) - (Number(a.level) || 0);
    })
    .slice(0, 8);

  if (!matches.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  box.innerHTML = matches.map(m => {
    const label = m.displayName || (m.surname ? `${m.name} ${m.surname}` : m.name);
    const classCss = `class-${String(m.className || 'warrior').toLowerCase().replace(/\s+/g, '-')}`;
    const linkNote = m.matchedDiscordName
      ? `<span style="font-size:0.68rem; color:var(--text-dim);">Linked: ${escapeHtml(m.matchedDiscordName)}</span>`
      : `<span style="font-size:0.68rem; color:#86efac;">Unlinked</span>`;
    return `
      <button type="button" class="inspector-char-suggestion-item" onclick="officerPickRosterSuggestion('${escapeAttr(m.name || '')}', '${escapeAttr(m.surname || '')}', '${escapeAttr(m.slug || '')}', '${escapeAttr(m.className || '')}', ${Number(m.level) || 0}, '${escapeAttr(m.raceName || '')}')">
        <span>
          <span class="class-badge ${classCss}" style="padding:0.08rem 0.34rem; font-size:0.72rem;">${escapeHtml(label)}</span>
          ${m.level ? `<span style="font-size:0.7rem; color:var(--text-muted); margin-left:0.3rem;">Lv ${escapeHtml(String(m.level))}</span>` : ''}
        </span>
        ${linkNote}
      </button>
    `;
  }).join('');
  box.style.display = 'block';
}

window.officerPickRosterSuggestion = function(name, surname, slug, className, level, race) {
  const input = document.getElementById('inspectorCharNameInput');
  const box = document.getElementById('inspectorCharSuggestions');
  const fullLabel = surname ? `${name} ${surname}` : name;
  if (input) input.value = fullLabel;
  if (box) box.style.display = 'none';
  window.officerSubmitMemberCharLink({
    characterName: name,
    surname,
    slug,
    className,
    level: Number(level) || 0,
    race,
    fromGuildRoster: true
  });
};

function renderInspectorCharactersList(userId, wallet) {
  const listEl = document.getElementById('inspectorCharactersList');
  if (!listEl) return;

  const chars = Array.isArray(wallet?.characters) && wallet.characters.length
    ? wallet.characters
    : (wallet?.primaryCharacter ? [{ name: wallet.primaryCharacter, class: 'Warrior', role: 'DPS', isPrimary: true }] : []);

  if (!chars.length) {
    listEl.innerHTML = `<div style="font-size: 0.78rem; color: var(--text-dim); padding: 0.2rem 0;">No character connected yet. Enter a character name below to link their main.</div>`;
    return;
  }

  const primIdx = chars.findIndex(c => c.isPrimary);
  const resolvedPrimIdx = primIdx >= 0 ? primIdx : 0;

  listEl.innerHTML = chars.map((c, idx) => {
    const isPrimary = idx === resolvedPrimIdx;
    const fullLabel = c.surname ? `${c.name} ${c.surname}` : c.name;
    const className = c.class || 'Warrior';
    const classCss = `class-${String(className).toLowerCase().replace(/\s+/g, '-')}`;
    const keyOrName = c.slug || c.name;
    const rawAvatar = String(c.avatarThumbUrl || '').trim();
    const miniHeadshot = buildLedgerCharacterHeadshotHtml({
      name: c.name,
      displayName: fullLabel,
      charClass: className,
      avatarThumbUrl: /^https?:\/\//i.test(rawAvatar) ? rawAvatar : ''
    }, 'mini');

    return `
      <div class="inspector-char-row${isPrimary ? ' is-primary' : ''}">
        <div class="inspector-char-row-meta">
          ${miniHeadshot}
          <span class="class-badge ${classCss}" style="padding: 0.1rem 0.38rem; font-size: 0.74rem;">${escapeHtml(fullLabel)}</span>
          ${c.level ? `<span class="ledger-char-lv">Lv ${escapeHtml(String(c.level))}</span>` : ''}
          <span class="role-pill ${String(c.role || 'dps').toLowerCase()}">${escapeHtml(c.role || 'DPS')}</span>
          ${isPrimary ? '<span class="inspector-char-main-pill">Main</span>' : ''}
          ${c.armoryVerified ? '<span class="inspector-char-verified-pill" title="Verified on WoW: Forever Armory">Armory</span>' : ''}
        </div>
        <div class="inspector-char-row-actions">
          ${!isPrimary ? `<button type="button" class="btn-secondary btn-xs" onclick="officerSetMemberPrimaryChar('${escapeAttr(userId)}', '${escapeAttr(keyOrName)}')">Set Main</button>` : ''}
          <button type="button" class="btn-danger btn-xs" title="Unlink ${escapeAttr(fullLabel)}" onclick="officerRemoveMemberChar('${escapeAttr(userId)}', '${escapeAttr(keyOrName)}', '${escapeAttr(fullLabel)}')">&times;</button>
        </div>
      </div>
    `;
  }).join('');
}

window.officerSubmitMemberCharLink = async function(overrides = {}) {
  const targetId = overrides.targetId || state.inspectedMemberId;
  if (!targetId) return;

  const inputEl = document.getElementById('inspectorCharNameInput');
  const roleEl = document.getElementById('inspectorCharRoleSelect');
  const btnEl = document.getElementById('btnOfficerLinkMainChar');
  const statusEl = document.getElementById('inspectorCharStatus');

  const rawName = String(overrides.characterName ?? inputEl?.value ?? '').trim();
  if (!rawName && !overrides.slug) {
    showToast('Enter a character name first.');
    inputEl?.focus();
    return;
  }

  const payload = {
    action: 'link_main',
    targetId,
    characterName: rawName,
    surname: overrides.surname || '',
    slug: overrides.slug || '',
    role: overrides.role ?? (roleEl?.value || ''),
    className: overrides.className || '',
    level: overrides.level || 0,
    race: overrides.race || '',
    allowUnverified: Boolean(overrides.allowUnverified),
    fromGuildRoster: Boolean(overrides.fromGuildRoster)
  };

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Verifying...';
  }
  if (statusEl) {
    statusEl.style.display = 'block';
    statusEl.innerHTML = `<span style="color: var(--gold-200);">Checking WoW: Forever Armory and linking character...</span>`;
  }

  try {
    const res = await fetch('/api/exchange/member/characters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      if (inputEl && targetId === state.inspectedMemberId) inputEl.value = '';
      if (statusEl && targetId === state.inspectedMemberId) {
        statusEl.style.display = 'none';
        statusEl.innerHTML = '';
      }
      window.invalidateOfficerRosterCache();
      showToast(`Connected main character "${data.primaryCharacter || rawName}"!`);
      await refreshBseState();
      if (state.inspectedMemberId === targetId) {
        loadMemberIntoInspector(targetId);
      }
      window.BSEArmory?.refreshOfficerRosterLinker?.();
      return;
    }

    if (res.status === 409 && data.code === 'AMBIGUOUS_CHARACTER' && Array.isArray(data.matches) && statusEl) {
      const chips = data.matches.map(m => {
        const label = m.displayName || (m.surname ? `${m.name} ${m.surname}` : m.name);
        const detail = [m.level ? `Lv ${m.level}` : '', m.className || ''].filter(Boolean).join(' ');
        return `<button type="button" class="ambiguous-char-chip" onclick="officerSubmitMemberCharLink({ targetId: '${escapeAttr(targetId)}', characterName: '${escapeAttr(m.name || rawName)}', surname: '${escapeAttr(m.surname || '')}', slug: '${escapeAttr(m.slug || '')}' })">${escapeHtml(label)}${detail ? ` &bull; ${escapeHtml(detail)}` : ''}</button>`;
      }).join('');
      statusEl.style.display = 'block';
      statusEl.innerHTML = `
        <div style="color: #fcd34d; font-weight: 600;">${escapeHtml(data.error || 'Multiple guild characters share that name. Pick one:')}</div>
        <div class="ambiguous-char-chips">${chips}</div>
      `;
      return;
    }

    if (data.canForceUnverified && statusEl) {
      statusEl.style.display = 'block';
      statusEl.innerHTML = `
        <div style="color: #fca5a5; margin-bottom: 0.35rem;">${escapeHtml(data.error || 'Character not found on Armory yet.')}</div>
        <button type="button" class="btn-secondary btn-xs" onclick="officerSubmitMemberCharLink({ targetId: '${escapeAttr(targetId)}', characterName: '${escapeAttr(rawName)}', allowUnverified: true })">Link "${escapeHtml(rawName)}" Unverified Anyway</button>
      `;
      return;
    }

    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.innerHTML = `<span style="color: #fca5a5;">${escapeHtml(data.error || 'Failed to link character.')}</span>`;
    }
    showToast(data.error || 'Failed to link character.');
  } catch (err) {
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.innerHTML = `<span style="color: #fca5a5;">${escapeHtml(err.message || 'Network error linking character.')}</span>`;
    }
    showToast(`Error: ${err.message}`);
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Verify & Link Main';
    }
  }
};

window.officerSetMemberPrimaryChar = async function(targetId, slugOrName) {
  if (!targetId || !slugOrName) return;
  const res = await fetch('/api/exchange/member/characters', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'set_primary', targetId, slugOrName })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || 'Failed to update main character.');
    return;
  }
  window.invalidateOfficerRosterCache();
  showToast(`Main character set to "${data.primaryCharacter || slugOrName}".`);
  await refreshBseState();
  if (state.inspectedMemberId === targetId) {
    loadMemberIntoInspector(targetId);
  }
  window.BSEArmory?.refreshOfficerRosterLinker?.();
};

window.officerRemoveMemberChar = async function(targetId, slugOrName, displayLabel) {
  if (!targetId || !slugOrName) return;
  if (!confirm(`Unlink character "${displayLabel || slugOrName}" from this member's wallet?`)) return;
  const res = await fetch('/api/exchange/member/characters', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'remove_character', targetId, slugOrName })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || 'Failed to unlink character.');
    return;
  }
  window.invalidateOfficerRosterCache();
  showToast(`Unlinked "${displayLabel || slugOrName}".`);
  await refreshBseState();
  if (state.inspectedMemberId === targetId) {
    loadMemberIntoInspector(targetId);
  }
  window.BSEArmory?.refreshOfficerRosterLinker?.();
};

function loadMemberIntoInspector(userId) {
  const prevInspected = state.inspectedMemberId;
  state.inspectedMemberId = userId;
  const wallet = state.bseState?.wallets?.[userId];
  const card = document.getElementById('memberInspectorCard');
  const form = document.getElementById('memberInspectorForm');
  const currName = state.bseState?.branding?.currencyName || 'Bones';

  if (!wallet) {
    card.innerHTML = `<p style="color:var(--text-muted);">Member ID <code>${escapeHtml(String(userId || ''))}</code> has no ledger records yet. (Awarding currency will create profile).</p>`;
    form.style.display = 'none';
    return;
  }

  const name = wallet.serverNickname || wallet.globalName || wallet.username || 'Member';
  const prim = resolveMemberPrimaryChar(wallet);
  const charPart = prim.name
    ? `Main Character: <strong style="color: var(--gold-200);">${escapeHtml(prim.displayName || prim.name)}</strong>${prim.charClass ? ` (${escapeHtml(prim.charClass)})` : ''}`
    : '<span style="color: var(--amber);">No main character connected yet</span>';
  const wkStatus = resolveClientMemberWeeklyStatus(wallet, state.bseState);
  const avatarUrl = getDiscordAvatarUrl(wallet.discordId || userId, wallet.avatarHash, 64);

  card.innerHTML = `
    <div style="background: var(--bg-primary); padding: 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border-gold);">
      <div style="display: flex; align-items: center; gap: 0.65rem;">
        <div class="ledger-avatar-pair">
          <img src="${avatarUrl}" class="table-avatar" alt="${escapeAttr(name)}" onerror="this.onerror=null;this.src='assets/favicon.svg';">
          ${buildLedgerCharacterHeadshotHtml(prim, 'desktop')}
        </div>
        <div>
          <div style="font-size: 1.05rem; font-weight: 700; color: var(--gold-100);">${escapeHtml(name)} (@${escapeHtml(wallet.username || '')})</div>
          <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.1rem;">${charPart}</div>
        </div>
      </div>
      <div style="display: flex; gap: 1rem; margin-top: 0.6rem; flex-wrap: wrap;">
        <div>Spendable: <strong style="color:var(--gold-300);">${(wallet.spendableBones || 0).toLocaleString()} ${escapeHtml(currName)}</strong></div>
        <div>Score: <strong style="color:var(--amber);">${(wallet.boneScore || 0).toLocaleString()} Pts</strong></div>
        <div>Weekly Cap: <strong style="color:${wkStatus.enabled && wkStatus.weeklyEarned >= wkStatus.effectiveCap ? '#f87171' : 'var(--gold-200)'};">${wkStatus.label}</strong></div>
      </div>
    </div>
  `;

  renderInspectorCharactersList(userId, wallet);
  if (prevInspected !== userId) {
    const statusEl = document.getElementById('inspectorCharStatus');
    if (statusEl) {
      statusEl.style.display = 'none';
      statusEl.innerHTML = '';
    }
    const charIn = document.getElementById('inspectorCharNameInput');
    if (charIn) charIn.value = '';
  }

  const spendIn = document.getElementById('inspectorSpendable');
  if (spendIn) spendIn.value = wallet.spendableBones || 0;
  const scoreIn = document.getElementById('inspectorScore');
  if (scoreIn) scoreIn.value = wallet.boneScore || 0;
  const compIn = document.getElementById('inspectorBountiesCompleted');
  if (compIn) compIn.value = wallet.bountiesCompleted || 0;
  const postedIn = document.getElementById('inspectorPostedBounties');
  if (postedIn) postedIn.value = wallet.postedBountiesCompleted || 0;
  if (inspectorOfficerHidden) {
    inspectorOfficerHidden.checked = Boolean(wallet.officerHidden);
  }
  form.style.display = 'block';
}

window.selectOfficerRosterMember = function(userId) {
  loadMemberIntoInspector(userId);
  document.getElementById('memberInspectorCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

window.focusOfficerMemberCharLink = function(userId) {
  loadMemberIntoInspector(userId);
  const box = document.getElementById('inspectorCharactersBox') || document.getElementById('memberInspectorCard');
  box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => {
    document.getElementById('inspectorCharNameInput')?.focus();
  }, 150);
};

function renderOfficerRosterManager() {
  const tbody = document.getElementById('officerRosterManagerTbody');
  if (!tbody || !state.bseState) return;

  const allWallets = Object.values(state.bseState.wallets || {});
  const isZeroBones = (w) => (w.boneScore || 0) === 0 && (w.spendableBones || 0) === 0;

  const activeCount = allWallets.filter(w => !w.officerHidden && !isZeroBones(w)).length;
  const zeroCount = allWallets.filter(w => !w.officerHidden && isZeroBones(w)).length;
  const hiddenCount = allWallets.filter(w => Boolean(w.officerHidden)).length;

  if (cntActive) cntActive.textContent = activeCount;
  if (cntZero) cntZero.textContent = zeroCount;
  if (cntHidden) cntHidden.textContent = hiddenCount;
  if (cntAll) cntAll.textContent = allWallets.length;

  const lbDefaults = state.bseState?.config?.leaderboardDefaults || {};
  const defaultAward = lbDefaults.defaultAwardBones || 25;
  const defaultDeduct = lbDefaults.defaultDeductBones || 10;
  const lblDefaultValues = document.getElementById('lblLeaderboardDefaultValues');
  if (lblDefaultValues) {
    lblDefaultValues.textContent = `+${defaultAward} / -${defaultDeduct}`;
  }

  const compareByName = (a, b) => {
    const nameA = (a.serverNickname || a.globalName || a.username || '').toLowerCase();
    const nameB = (b.serverNickname || b.globalName || b.username || '').toLowerCase();
    return nameA.localeCompare(nameB);
  };
  const compareByRank = (a, b) => {
    const scoreDiff = (b.boneScore || b.spendableBones || 0) - (a.boneScore || a.spendableBones || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return compareByName(a, b);
  };

  const currentFilter = state.officerLeaderboardFilter || 'active';
  let pool = [];
  if (currentFilter === 'active') {
    pool = allWallets.filter(w => !w.officerHidden && !isZeroBones(w)).sort(compareByRank);
  } else if (currentFilter === 'zero') {
    pool = allWallets.filter(w => !w.officerHidden && isZeroBones(w)).sort(compareByName);
  } else if (currentFilter === 'hidden') {
    pool = allWallets.filter(w => Boolean(w.officerHidden)).sort(compareByRank);
  } else {
    pool = [...allWallets].sort(compareByRank);
  }

  const q = (state.officerRosterSearch || '').trim().toLowerCase();
  if (q) {
    pool = pool.filter(w => {
      const name = (w.serverNickname || w.globalName || w.username || '').toLowerCase();
      const handle = (w.username || '').toLowerCase();
      const char = (w.primaryCharacter || '').toLowerCase();
      const charHit = (w.characters || []).some(c =>
        `${c.name || ''} ${c.surname || ''}`.toLowerCase().includes(q)
      );
      return name.includes(q) || handle.includes(q) || char.includes(q) || charHit;
    });
  }

  if (!pool.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-dim); padding: 1.5rem;">No guild members match this filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = pool.slice(0, 120).map(w => {
    const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
    const handle = w.username ? `@${w.username}` : '';
    const prim = resolveMemberPrimaryChar(w);
    const wkStatus = resolveClientMemberWeeklyStatus(w, state.bseState);
    const hiddenBadge = w.officerHidden ? ` <span class="badge-officer-hidden">Hidden</span>` : '';
    const zeroBadge = (!w.officerHidden && isZeroBones(w)) ? ` <span class="badge-zero-bones">0 Bones</span>` : '';
    const mainCharCellHtml = prim.name
      ? `<div style="display: inline-flex; align-items: center; gap: 0.35rem;">${buildLedgerCharacterHeadshotHtml(prim, 'mini')}<span class="class-badge class-${(prim.charClass || 'warrior').toLowerCase().replace(/\s+/g, '-')}">${escapeHtml(prim.displayName || prim.name)}</span></div>`
      : `<button type="button" class="btn-link-main-inline" onclick="focusOfficerMemberCharLink('${escapeAttr(w.discordId)}')" title="Connect a main character to ${escapeAttr(name)}">+ Link Main</button>`;

    return `
      <tr>
        <td>
          <div style="font-weight: 700; color: var(--gold-100);">${escapeHtml(name)}${hiddenBadge}${zeroBadge}</div>
          <div style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(handle)}</div>
        </td>
        <td>${mainCharCellHtml}</td>
        <td style="font-weight: 700; color: var(--gold-300);">${(w.spendableBones || 0).toLocaleString()}</td>
        <td style="font-weight: 700; color: var(--amber);">${(w.boneScore || 0).toLocaleString()}</td>
        <td style="font-size: 0.78rem; color: ${wkStatus.enabled && wkStatus.weeklyEarned >= wkStatus.effectiveCap ? '#f87171' : 'var(--text-muted)'};">${escapeHtml(wkStatus.label)}</td>
        <td style="text-align: right;">
          <div style="display: inline-flex; gap: 0.35rem; flex-wrap: wrap; justify-content: flex-end;">
            <button type="button" class="btn-officer-award" onclick="openBonesAdjustModal('${escapeAttr(w.discordId)}', '${escapeAttr(name)}', 'award')">+${defaultAward}</button>
            <button type="button" class="btn-officer-deduct" onclick="openBonesAdjustModal('${escapeAttr(w.discordId)}', '${escapeAttr(name)}', 'deduct')">-${defaultDeduct}</button>
            <button type="button" class="btn-secondary btn-xs" onclick="selectOfficerRosterMember('${escapeAttr(w.discordId)}')">Override</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

/**
 * Setup Officer Roster Filter Pills & Search inside Officer Hall (#subview-roster)
 */
function setupOfficerLeaderboardFilters() {
  const filterButtons = [
    { btn: btnFilterActive, filter: 'active' },
    { btn: btnFilterZero, filter: 'zero' },
    { btn: btnFilterHidden, filter: 'hidden' },
    { btn: btnFilterAll, filter: 'all' }
  ];

  filterButtons.forEach(({ btn, filter }) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      state.officerLeaderboardFilter = filter;
      document.querySelectorAll('#officerRosterFilterPills .filter-pill').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      renderOfficerRosterManager();
    });
  });

  const rosterSearch = document.getElementById('searchOfficerRoster');
  rosterSearch?.addEventListener('input', () => {
    state.officerRosterSearch = rosterSearch.value;
    renderOfficerRosterManager();
  });
}

/**
 * Setup Raid & Event Multi-Award Tool
 */
function setupRaidMultiAward() {
  if (!btnOpenRaidAwardModal) return;

  const selectedIds = new Set();

  function updateRaidSummary() {
    const amount = Math.max(1, parseInt(batchAwardAmount.value, 10) || 0);
    const count = selectedIds.size;
    const total = count * amount;
    if (raidAwardSummary) {
      raidAwardSummary.textContent = `${count} member${count === 1 ? '' : 's'} selected (${total.toLocaleString()} Total Bones)`;
    }
  }

  function renderRaidChecklist(filterText = '') {
    if (!raidAwardMemberList || !state.bseState) return;
    const wallets = Object.values(state.bseState.wallets || {});
    wallets.sort((a, b) => {
      const nameA = (a.serverNickname || a.globalName || a.username || '').toLowerCase();
      const nameB = (b.serverNickname || b.globalName || b.username || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });

    const search = filterText.toLowerCase().trim();
    const filtered = wallets.filter(w => {
      if (!search) return true;
      const name = (w.serverNickname || w.globalName || w.username || '').toLowerCase();
      const handle = (w.username || '').toLowerCase();
      const char = (w.primaryCharacter || '').toLowerCase();
      return name.includes(search) || handle.includes(search) || char.includes(search);
    });

    if (!filtered.length) {
      raidAwardMemberList.innerHTML = `<div style="text-align:center; color:var(--text-dim); padding:1rem; font-size:0.85rem;">No members match filter.</div>`;
      return;
    }

    raidAwardMemberList.innerHTML = filtered.map(w => {
      const name = w.serverNickname || w.globalName || w.username || 'Guild Member';
      const handle = w.username ? `@${w.username}` : '';
      const isChecked = selectedIds.has(w.discordId);
      const chars = w.characters || [];
      const primChar = chars.find(c => c.isPrimary) || (w.primaryCharacter ? chars.find(c => c.name === w.primaryCharacter) : chars[0]);
      const charName = primChar ? primChar.name : (w.primaryCharacter || null);
      const charClass = primChar ? (primChar.class || 'Warrior') : 'Warrior';
      const classCss = `class-${charClass.toLowerCase().replace(/\s+/g, '-')}`;

      return `
        <div class="raid-member-check-row ${isChecked ? 'selected' : ''}" onclick="toggleRaidMemberCheck('${w.discordId}')">
          <div style="display:flex; align-items:center; gap:0.6rem;">
            <input type="checkbox" id="chk_raid_${w.discordId}" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); toggleRaidMemberCheck('${w.discordId}')">
            <div>
              <strong style="color:var(--gold-100); font-size:0.85rem;">${name}</strong>
              <span style="font-size:0.75rem; color:var(--text-muted); margin-left:0.35rem;">${handle}</span>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:0.5rem;">
            ${charName ? `<span class="class-badge ${classCss}" style="padding:0.1rem 0.35rem; font-size:0.7rem;">${charName}</span>` : ''}
            <span style="font-size:0.75rem; color:var(--amber); font-weight:700;">${(w.boneScore || 0).toLocaleString()} Pts</span>
          </div>
        </div>
      `;
    }).join('');
    updateRaidSummary();
  }

  window.toggleRaidMemberCheck = function(id) {
    if (selectedIds.has(id)) {
      selectedIds.delete(id);
    } else {
      selectedIds.add(id);
    }
    const row = document.getElementById(`chk_raid_${id}`)?.closest('.raid-member-check-row');
    const chk = document.getElementById(`chk_raid_${id}`);
    if (chk) chk.checked = selectedIds.has(id);
    if (row) {
      if (selectedIds.has(id)) row.classList.add('selected');
      else row.classList.remove('selected');
    }
    updateRaidSummary();
  };

  btnOpenRaidAwardModal.addEventListener('click', () => {
    selectedIds.clear();
    if (filterRaidMembers) filterRaidMembers.value = '';
    renderRaidChecklist();
    modalRaidAward.classList.add('active');
  });

  if (filterRaidMembers) {
    filterRaidMembers.addEventListener('input', () => {
      renderRaidChecklist(filterRaidMembers.value);
    });
  }

  if (batchAwardAmount) {
    batchAwardAmount.addEventListener('input', updateRaidSummary);
  }

  if (btnSelectAllRaid) {
    btnSelectAllRaid.addEventListener('click', () => {
      const search = (filterRaidMembers?.value || '').toLowerCase().trim();
      const wallets = Object.values(state.bseState?.wallets || {});
      wallets.forEach(w => {
        if (!search) {
          selectedIds.add(w.discordId);
        } else {
          const name = (w.serverNickname || w.globalName || w.username || '').toLowerCase();
          const handle = (w.username || '').toLowerCase();
          const char = (w.primaryCharacter || '').toLowerCase();
          if (name.includes(search) || handle.includes(search) || char.includes(search)) {
            selectedIds.add(w.discordId);
          }
        }
      });
      renderRaidChecklist(search);
    });
  }

  if (btnDeselectAllRaid) {
    btnDeselectAllRaid.addEventListener('click', () => {
      selectedIds.clear();
      renderRaidChecklist(filterRaidMembers?.value || '');
    });
  }

  if (btnExecuteBatchAward) {
    btnExecuteBatchAward.addEventListener('click', async () => {
      const amount = parseInt(batchAwardAmount.value, 10);
      const eventName = (batchEventName.value || '').trim();
      const reason = (batchAwardReason.value || '').trim();

      if (selectedIds.size === 0) {
        showToast('Please select at least one guild member.');
        return;
      }
      if (isNaN(amount) || amount < 1) {
        showToast('Please enter a valid Bones amount.');
        return;
      }

      const orig = btnExecuteBatchAward.textContent;
      btnExecuteBatchAward.textContent = 'Awarding...';
      btnExecuteBatchAward.disabled = true;

      try {
        const res = await fetch('/api/exchange/batch-award', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetIds: Array.from(selectedIds),
            amount,
            eventName,
            reason
          })
        });

        if (res.ok) {
          const data = await res.json();
          const capMsg = (data.cappedCount || data.skippedAtCapCount)
            ? ` (${data.cappedCount || 0} capped, ${data.skippedAtCapCount || 0} skipped at weekly limit)`
            : '';
          showToast(`Successfully awarded +${amount} Bones to ${data.awardedCount} members${capMsg}!`);
          modalRaidAward.classList.remove('active');
          await refreshBseState();
        } else {
          const err = await res.json();
          showToast(err.error || 'Batch award failed.');
        }
      } catch (err) {
        showToast('Network error during batch award.');
      } finally {
        btnExecuteBatchAward.textContent = orig;
        btnExecuteBatchAward.disabled = false;
      }
    });
  }
}

// Global officer queue handlers
window.approveClaim = async function(claimId) {
  // Collect any bonus checkboxes for this claim
  const c = Object.values(state.bseState?.claims || {}).find(item => item.id === claimId);
  const bounty = (state.bseState?.bounties || []).find(b => b.id === c?.bountyId);
  const achievedBonusIds = [];
  if (bounty?.bonuses) {
    bounty.bonuses.forEach(bn => {
      const chk = document.getElementById(`officer_claim_bonus_${claimId}_${bn.id}`);
      if (chk && chk.checked) achievedBonusIds.push(bn.id);
    });
  }

  const res = await fetch('/api/exchange/claim/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claimId, achievedBonusIds })
  });
  if (res.ok) {
    showToast('Bounty claim approved.');
    await refreshBseState();
  } else {
    const err = await res.json();
    showToast(`Approval failed: ${err.error || 'Server error'}`);
  }
};

window.approveMemberBountyRequest = async function(bountyId) {
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const sponsorName = bounty?.creatorNickname || bounty?.creatorUsername || 'Guild Member';
  const escrowPaid = getClientBountyEscrowBones(bounty);
  const defaultPayout = bounty ? (bounty.baseRewardBones !== undefined ? bounty.baseRewardBones : (bounty.rewardBones ?? 5)) : 5;

  const decision = await openOfficerDecisionModal({
    title: 'Approve Member Contract',
    lead: bounty
      ? `Post "${bounty.title}" by ${sponsorName} (Rank Fee Paid: ${escrowPaid} ${currName}) to the active Bounty Board.`
      : 'Approve and post this player-sponsored contract to the active Bounty Board.',
    submitLabel: 'Approve & Post',
    submitVariant: 'success',
    fields: [
      {
        name: 'approvedRewardBones',
        label: `Base Claimant Payout (${currName})`,
        type: 'number',
        value: String(defaultPayout),
        min: 0,
        placeholder: '5',
        hint: 'Help Contracts default to 5; Kill Contracts default to 1 per kill (up to 10).'
      },
      {
        name: 'officerBonusBones',
        label: `Guild Treasury Bonus ${currName} (Optional)`,
        type: 'number',
        value: '0',
        min: 0,
        placeholder: '0',
        hint: 'Extra bonus funded by the Guild Treasury on top of the base payout.'
      }
    ]
  });
  if (!decision) return;
  const approvedRewardBones = Math.max(0, parseInt(decision.approvedRewardBones, 10) || 0);
  const officerBonusBones = Math.max(0, parseInt(decision.officerBonusBones, 10) || 0);

  try {
    const res = await fetch('/api/exchange/bounty/approve-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId, approvedRewardBones, officerBonusBones })
    });
    const data = await res.json();
    if (res.ok) {
      showToast('Member contract approved and posted to the Bounty Board!');
      await refreshBseState();
    } else {
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.rejectMemberBountyRequest = async function(bountyId) {
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const escrowed = getClientBountyEscrowBones(bounty);

  const decision = await openOfficerDecisionModal({
    title: 'Reject & Refund Contract',
    lead: bounty
      ? (escrowed > 0
          ? `Deny "${bounty.title}"? 100% of escrowed ${escrowed} ${currName} will be refunded to the sponsor.`
          : `Deny "${bounty.title}"? (Free rank contract — 0 ${currName} escrowed).`)
      : 'Deny this player contract and refund 100% of escrowed Bones to the sponsor.',
    submitLabel: 'Reject & Refund',
    submitVariant: 'danger',
    fields: [
      {
        name: 'rejectReason',
        label: 'Rejection Reason',
        type: 'text',
        value: 'Does not meet guild guidelines',
        placeholder: 'Reason shown in audit log...'
      }
    ]
  });
  if (!decision) return;

  try {
    const res = await fetch('/api/exchange/bounty/reject-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId, rejectReason: (decision.rejectReason || '').trim() })
    });
    const data = await res.json();
    if (res.ok) {
      showToast(escrowed > 0
        ? `Contract rejected. ${escrowed} escrowed ${currName} refunded in full.`
        : 'Contract request rejected.');
      await refreshBseState();
    } else {
      showToast(`Failed: ${data.error || 'Server error'}`);
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.approveClaimCustom = async function(claimId, currentReward) {
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const decision = await openOfficerDecisionModal({
    title: 'Approve Claim (Custom Payout)',
    lead: `Override the reward payout for claim ${claimId}.`,
    submitLabel: 'Approve Payout',
    submitVariant: 'success',
    fields: [
      {
        name: 'customReward',
        label: `Custom Reward (${currName})`,
        type: 'number',
        value: String(currentReward ?? 10),
        min: 1,
        required: true
      }
    ]
  });
  if (!decision) return;

  const num = parseInt(decision.customReward, 10);
  if (isNaN(num) || num < 1) {
    showToast('Invalid amount entered.');
    return;
  }

  const res = await fetch('/api/exchange/claim/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claimId, customReward: num })
  });
  if (res.ok) {
    showToast(`Approved with custom reward of +${num}.`);
    await refreshBseState();
  } else {
    const err = await res.json().catch(() => ({}));
    showToast(`Approval failed: ${err.error || 'Server error'}`);
  }
};

window.denyClaim = async function(claimId) {
  const decision = await openOfficerDecisionModal({
    title: 'Deny Bounty Claim',
    lead: 'Reject this claim submission. No Bones will be awarded.',
    submitLabel: 'Deny Claim',
    submitVariant: 'danger',
    fields: [
      {
        name: 'denyReason',
        label: 'Denial Reason (Optional)',
        type: 'text',
        value: 'Requirements not satisfied',
        placeholder: 'Reason for denying this claim...'
      }
    ]
  });
  if (!decision) return;

  const res = await fetch('/api/exchange/claim/deny', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claimId, denyReason: (decision.denyReason || '').trim() })
  });
  if (res.ok) {
    showToast('Claim denied.');
    await refreshBseState();
  } else {
    const err = await res.json().catch(() => ({}));
    showToast(`Failed: ${err.error || 'Server error'}`);
  }
};

window.fulfillDelivery = async function(orderId) {
  const res = await fetch('/api/exchange/deliver', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId })
  });
  if (res.ok) {
    showToast('Order marked delivered.');
    await refreshBseState();
  }
};

window.refundDelivery = async function(orderId) {
  const currName = state.bseState?.branding?.currencyName || 'Bones';
  const confirmed = await openConfirmModal({
    title: 'Refund Shop Purchase',
    message: `Refund this purchase? The spent ${currName} will be returned to the member and stock will be restored.`,
    confirmLabel: 'Refund Order',
    variant: 'danger'
  });
  if (!confirmed) return;

  const res = await fetch('/api/exchange/deliver/refund', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId })
  });
  if (res.ok) {
    showToast('Order refunded to member.');
    await refreshBseState();
  }
};

window.toggleBountyStatus = async function(bountyId, newStatus) {
  await fetch('/api/exchange/bounty/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bountyId, status: newStatus })
  });
  showToast(`Bounty status updated to ${newStatus}`);
  await refreshBseState();
};

window.deleteBounty = async function(bountyId) {
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  const hasApprovedClaim = Object.values(state.bseState?.claims || {}).some(c => c.bountyId === bountyId && c.status === 'approved');
  const escrowAmt = getClientBountyEscrowBones(bounty);
  const isRefundable = Boolean(
    bounty?.creatorId
    && ['pending_review', 'active', 'paused'].includes(bounty.status || 'active')
    && !hasApprovedClaim
    && escrowAmt > 0
  );
  const confirmMsg = isRefundable
    ? `Delete player-sponsored bounty "${bounty.title}"?\n\n${escrowAmt} escrowed Bones will be refunded to the sponsor.`
    : `Are you sure you want to delete "${bounty?.title || 'this bounty'}"?`;
  const confirmed = await openConfirmModal({
    title: isRefundable ? 'Delete & Refund Bounty' : 'Delete Bounty',
    message: confirmMsg,
    confirmLabel: isRefundable ? 'Delete & Refund' : 'Delete Bounty',
    variant: 'danger'
  });
  if (!confirmed) return;

  try {
    const res = await fetch('/api/exchange/bounty/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bountyId })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(`Failed: ${data.error || 'Server error'}`);
      return;
    }
    showToast(data.refundedBones > 0
      ? `Bounty deleted. ${data.refundedBones} escrowed Bones refunded.`
      : 'Bounty deleted.');
    await refreshBseState();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

function syncEditBountyTypeFields() {
  const typeSelect = document.getElementById('editBountyType');
  const rewardGroup = document.getElementById('editBountyRewardGroup');
  const tithingGroup = document.getElementById('editBountyTithingGroup');
  const rateInfoEl = document.getElementById('editBountyTithingRateInfo');
  if (!typeSelect) return;

  const isTithing = typeSelect.value === 'tithing';
  if (rewardGroup) rewardGroup.style.display = isTithing ? 'none' : 'block';
  if (tithingGroup) tithingGroup.style.display = isTithing ? 'block' : 'none';
  if (isTithing && rateInfoEl) {
    const tithingCfg = resolveClientTithingConfig();
    const currName = state.bseState?.branding?.currencyName || 'Bones';
    rateInfoEl.textContent = `Uses global rate: ${formatClientTithingRate(tithingCfg, currName)} (k = ${formatClientTithingNumber(tithingCfg.ratio)})`;
  }
}

window.openEditBountyModal = function(bountyId) {
  const bounty = (state.bseState?.bounties || []).find(b => b.id === bountyId);
  if (!bounty) { showToast('Bounty not found.'); return; }
  document.getElementById('editBountyId').value = bounty.id;
  document.getElementById('editBountyTitle').value = bounty.title || '';
  const typeEl = document.getElementById('editBountyType');
  if (typeEl) typeEl.value = bounty.bountyType === 'tithing' ? 'tithing' : 'fixed';
  document.getElementById('editBountyReward').value = bounty.rewardBones ?? 10;
  document.getElementById('editBountyCategory').value = bounty.category || 'General';
  document.getElementById('editBountyStatus').value = bounty.status || 'active';
  document.getElementById('editBountyDesc').value = bounty.description || '';
  const eventNotice = document.getElementById('editBountyDiscordEventNotice');
  if (eventNotice) eventNotice.style.display = bounty.discordEventId ? 'block' : 'none';
  syncEditBountyTypeFields();
  renderEditBountyBonuses(bounty.bonuses || []);
  document.getElementById('modalEditBounty')?.classList.add('active');
};

window.removeEditBonusRow = function(btn) {
  const container = document.getElementById('editBountyBonusesList');
  btn?.closest('.edit-bonus-row')?.remove();
  if (container && !container.querySelector('.edit-bonus-row')) {
    container.innerHTML = `<div id="noEditBonusesMsg" style="font-size: 0.75rem; color: var(--text-dim);">No bonus objectives. Click "+ Add Bonus" to add one.</div>`;
  }
};

function renderEditBountyBonuses(bonuses = []) {
  const container = document.getElementById('editBountyBonusesList');
  if (!container) return;
  container.innerHTML = '';
  if (!bonuses.length) {
    container.innerHTML = `<div id="noEditBonusesMsg" style="font-size: 0.75rem; color: var(--text-dim);">No bonus objectives. Click "+ Add Bonus" to add one.</div>`;
    return;
  }
  bonuses.forEach(bonus => {
    const row = document.createElement('div');
    row.className = 'edit-bonus-row';
    if (bonus.id) row.dataset.bonusId = bonus.id;
    row.innerHTML = `
      <input type="text" class="form-control edit-bonus-desc" placeholder="Bonus objective description" value="${escapeHtml(bonus.description || '')}">
      <input type="number" class="form-control edit-bonus-amount" min="1" placeholder="+ Bones" value="${bonus.bonusBones || 5}">
      <button type="button" class="btn-danger" style="padding: 0.3rem 0.5rem; font-size: 0.75rem;" onclick="removeEditBonusRow(this)">✕</button>
    `;
    container.appendChild(row);
  });
}
window.renderEditBountyBonuses = renderEditBountyBonuses;

function addEditBonusRow() {
  const container = document.getElementById('editBountyBonusesList');
  if (!container) return;
  document.getElementById('noEditBonusesMsg')?.remove();
  const row = document.createElement('div');
  row.className = 'edit-bonus-row';
  row.innerHTML = `
    <input type="text" class="form-control edit-bonus-desc" placeholder="Bonus objective description">
    <input type="number" class="form-control edit-bonus-amount" min="1" placeholder="+ Bones" value="10">
    <button type="button" class="btn-danger" style="padding: 0.3rem 0.5rem; font-size: 0.75rem;" onclick="removeEditBonusRow(this)">✕</button>
  `;
  container.appendChild(row);
}
window.addEditBonusRow = addEditBonusRow;

window.openLeaderboardBonesSettingsModal = function() {
  const lbDefaults = state.bseState?.config?.leaderboardDefaults || {};
  const awardInput = document.getElementById('modalSettingDefaultAwardBones');
  if (awardInput) awardInput.value = lbDefaults.defaultAwardBones || 25;
  const deductInput = document.getElementById('modalSettingDefaultDeductBones');
  if (deductInput) deductInput.value = lbDefaults.defaultDeductBones || 10;
  const awardRsn = document.getElementById('modalSettingDefaultAwardReason');
  if (awardRsn) awardRsn.value = lbDefaults.defaultAwardReason || 'Guild event contribution';
  const deductRsn = document.getElementById('modalSettingDefaultDeductReason');
  if (deductRsn) deductRsn.value = lbDefaults.defaultDeductReason || 'Ledger correction';

  document.getElementById('modalLeaderboardBonesSettings')?.classList.add('active');
};

window.saveLeaderboardBonesSettings = async function(awardBones, deductBones, awardReason, deductReason) {
  const award = parseInt(awardBones, 10);
  const deduct = parseInt(deductBones, 10);
  if (isNaN(award) || award < 1 || isNaN(deduct) || deduct < 1) {
    showToast('Please enter valid positive numbers for default Bones.');
    return false;
  }

  try {
    const res = await fetch('/api/exchange/settings/leaderboard-defaults', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defaultAwardBones: award,
        defaultDeductBones: deduct,
        defaultAwardReason: (awardReason || '').trim() || 'Guild event contribution',
        defaultDeductReason: (deductReason || '').trim() || 'Ledger correction'
      })
    });
    const data = await res.json();
    if (res.ok) {
      setSettingsDirty('leaderboardDefaults', false);
      showToast(`Default Bones updated: +${award} / -${deduct}`);
      document.getElementById('modalLeaderboardBonesSettings')?.classList.remove('active');
      await refreshBseState();
      return true;
    } else {
      showToast(`Failed: ${data.error || 'Server error'}`);
      return false;
    }
  } catch (err) {
    showToast(`Error: ${err.message}`);
    return false;
  }
};

window.adjustShopStock = async function(itemId, delta) {
  const item = (state.bseState?.shop || []).find(i => i.id === itemId);
  if (!item) return;
  await fetch('/api/exchange/shop/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId, stock: (item.stock || 0) + delta })
  });
  showToast('Stock updated.');
  await refreshBseState();
};

window.deleteShopItem = async function(itemId) {
  const confirmed = await openConfirmModal({
    title: 'Remove Shop Item',
    message: 'Are you sure you want to remove this shop item from the catalog?',
    confirmLabel: 'Remove Item',
    variant: 'danger'
  });
  if (!confirmed) return;
  await fetch('/api/exchange/shop/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId })
  });
  showToast('Shop item deleted.');
  await refreshBseState();
};

/**
 * Tab & Subtab Navigation (Desktop + Mobile Bottom Bar)
 */
function setupNavigation() {
  document.querySelectorAll('.nav-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const targetView = tab.getAttribute('data-tab');
      switchTab(targetView);
    });
  });

  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetView = btn.getAttribute('data-tab');
      switchTab(targetView);
    });
  });
}

function switchTab(targetView) {
  document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.mobile-nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-view').forEach(v => v.classList.remove('active'));

  if (targetView === 'officer') {
    state.officerMode = true;
  } else {
    state.officerMode = false;
    state.lastMemberTab = targetView;
  }
  syncOfficerModeUi();

  const tab = document.querySelector(`.nav-tab[data-tab="${targetView}"]`);
  if (tab) tab.classList.add('active');

  const mobBtn = document.querySelector(`.mobile-nav-btn[data-tab="${targetView}"]`);
  if (mobBtn) mobBtn.classList.add('active');

  document.getElementById(`view-${targetView}`)?.classList.add('active');
  state.activeTab = targetView;

  if (targetView === 'leaderboard') {
    renderLeaderboard();
  }
  if (targetView === 'history') {
    renderMemberHistory();
  }
  window.BSEArmory?.onTabActivated?.(targetView);

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchOfficerSubtab(target) {
  const subtab = document.querySelector(`.officer-subtab[data-subtab="${target}"]`);
  const subview = document.getElementById(`subview-${target}`);
  if (!subtab || !subview) return;

  document.querySelectorAll('.officer-subtab').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.officer-subview').forEach(v => v.classList.remove('active'));

  subtab.classList.add('active');
  subview.classList.add('active');
  state.activeOfficerSubtab = target;

  if (target === 'roster') {
    renderOfficerRosterManager();
  }
  if (target === 'backups') {
    loadCloudBackupsList();
  }
  if (target === 'discord-channels') {
    renderDiscordChannelControls();
  }
  if (target === 'armory') {
    window.BSEArmory?.syncOfficerArmoryForm?.();
  }
}

function setupOfficerSubtabs() {
  document.querySelectorAll('.officer-subtab').forEach(subtab => {
    subtab.addEventListener('click', () => {
      switchOfficerSubtab(subtab.getAttribute('data-subtab'));
    });
  });

  document.getElementById('btnJumpToTithingFromModules')?.addEventListener('click', () => {
    switchOfficerSubtab('manage-bounties');
    const card = document.getElementById('tithingSettingsCard');
    const toggleBtn = document.getElementById('btnToggleTithingEditor');
    if (card) {
      card.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = 'Close Rate Editor';
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}

/**
 * Discord Channel Routing & Live Embeds Manager
 */
let cachedGuildChannels = [];

async function fetchGuildChannels(force = false) {
  if (cachedGuildChannels.length > 0 && !force) {
    return cachedGuildChannels;
  }
  try {
    const res = await fetch('/api/exchange/discord/channels');
    if (res.ok) {
      const data = await res.json();
      cachedGuildChannels = data.channels || [];
      return cachedGuildChannels;
    }
  } catch (err) {
    console.error('Failed to fetch Discord channels:', err);
  }
  return [];
}

function populateChannelSelect(selectEl, channels, selectedValue, defaultLabel = 'Default') {
  if (!selectEl) return;
  const currentVal = selectedValue !== undefined ? (selectedValue || '') : selectEl.value;
  selectEl.innerHTML = '';

  if (defaultLabel) {
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = defaultLabel;
    if (!currentVal) {
      defaultOpt.selected = true;
    }
    selectEl.appendChild(defaultOpt);
  }

  channels.forEach(ch => {
    const opt = document.createElement('option');
    opt.value = ch.id;
    opt.textContent = `#${ch.name}`;
    if (ch.id === currentVal) {
      opt.selected = true;
    }
    selectEl.appendChild(opt);
  });
}

async function renderDiscordChannelControls(forceFetch = false, options = {}) {
  const { forceReset = false } = options;
  const channels = await fetchGuildChannels(forceFetch);
  const cfg = state.bseState?.config || {};
  const currentChannels = cfg.channels || {};
  const messages = cfg.messages || {};

  const selLb = document.getElementById('channelSelectLeaderboard');
  const selBounties = document.getElementById('channelSelectBounties');
  const selShop = document.getElementById('channelSelectShop');
  const selAnnounce = document.getElementById('channelSelectAnnouncements');
  const selBountyFormAnnounce = document.getElementById('bountyAnnounceChannel');

  const keepUnsaved = isSettingsDirty('discordChannels') && !forceReset;
  const savedLb = currentChannels.leaderboardChannelId || '1569275856415625257';
  const savedBounties = currentChannels.bountiesChannelId || savedLb;
  const savedShop = currentChannels.shopChannelId || savedLb;
  const savedAnnounce = currentChannels.announcementsChannelId || '';

  populateChannelSelect(selLb, channels, keepUnsaved && selLb?.value ? selLb.value : savedLb, null);
  populateChannelSelect(selBounties, channels, keepUnsaved ? selBounties?.value : savedBounties, 'Same as Ledger Channel');
  populateChannelSelect(selShop, channels, keepUnsaved ? selShop?.value : savedShop, 'Same as Ledger Channel');
  populateChannelSelect(selAnnounce, channels, keepUnsaved ? selAnnounce?.value : savedAnnounce, 'None / Unassigned');

  if (selBountyFormAnnounce) {
    populateChannelSelect(selBountyFormAnnounce, channels, currentChannels.announcementsChannelId || '', 'Default Announcements Channel');
  }

  // Render Diagnostics & Status
  const statusList = document.getElementById('discordEmbedStatusList');
  if (statusList) {
    const getChName = (id) => {
      if (!id) return '<span style="color:var(--text-dim);">Unconfigured</span>';
      const found = channels.find(c => c.id === id);
      return found ? `<strong>#${found.name}</strong> (\`${id}\`)` : `\`${id}\``;
    };

    const lbCh = currentChannels.leaderboardChannelId || '1569275856415625257';
    const bountiesCh = currentChannels.bountiesChannelId || lbCh;
    const announceCh = currentChannels.announcementsChannelId;

    statusList.innerHTML = `
      <div class="wow-inner-box" style="padding: 0.65rem;">
        <div style="color: var(--gold-300); font-weight: 700;">🏆 Ledger Standings Embed</div>
        <div>Channel: ${getChName(lbCh)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem;">Message ID: <code>${messages.leaderboardMessageId || cfg.standingsMessageId || 'Pending deployment'}</code></div>
      </div>
      <div class="wow-inner-box" style="padding: 0.65rem;">
        <div style="color: var(--gold-300); font-weight: 700;">📜 Bounty Board Embed</div>
        <div>Channel: ${getChName(bountiesCh)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem;">Message ID: <code>${messages.bountiesMessageId || cfg.bountiesMessageId || 'Pending deployment'}</code></div>
      </div>
      <div class="wow-inner-box" style="padding: 0.65rem;">
        <div style="color: var(--gold-300); font-weight: 700;">📢 Announcements Channel</div>
        <div>Channel: ${getChName(announceCh)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem;">${announceCh ? 'Active: Bounties with announcement toggle will broadcast here with @everyone ping' : 'Not set: Bounties will broadcast to Ledger channel'}</div>
      </div>
    `;
  }
}

function setupDiscordChannelsManager() {
  [
    'channelSelectLeaderboard',
    'channelSelectBounties',
    'channelSelectShop',
    'channelSelectAnnouncements'
  ].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => setSettingsDirty('discordChannels', true));
  });

  const btnRefresh = document.getElementById('btnRefreshDiscordChannelsList');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', async () => {
      btnRefresh.disabled = true;
      btnRefresh.textContent = 'Fetching...';
      await renderDiscordChannelControls(true);
      btnRefresh.disabled = false;
      btnRefresh.textContent = 'Refresh Channels';
      showToast('Discord channels refreshed.');
    });
  }

  const btnSave = document.getElementById('btnSaveDiscordChannels');
  if (btnSave) {
    btnSave.addEventListener('click', async () => {
      const leaderboardChannelId = document.getElementById('channelSelectLeaderboard')?.value;
      const bountiesChannelId = document.getElementById('channelSelectBounties')?.value || leaderboardChannelId;
      const shopChannelId = document.getElementById('channelSelectShop')?.value || leaderboardChannelId;
      const announcementsChannelId = document.getElementById('channelSelectAnnouncements')?.value || null;

      btnSave.disabled = true;
      btnSave.textContent = 'Saving & Deploying Embeds...';

      try {
        const res = await fetch('/api/exchange/discord/channels/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leaderboardChannelId,
            bountiesChannelId,
            shopChannelId,
            announcementsChannelId
          })
        });

        if (res.ok) {
          await res.json();
          setSettingsDirty('discordChannels', false);
          showToast('Channel routing saved & embeds updated in designated channels!');
          await refreshBseState();
          await renderDiscordChannelControls(false, { forceReset: true });
        } else {
          const err = await res.json();
          showToast(`Failed: ${err.error || 'Server error'}`);
        }
      } catch (err) {
        showToast(`Network error: ${err.message}`);
      } finally {
        btnSave.disabled = false;
        btnSave.textContent = 'Save & Relocate Pinned Embeds';
      }
    });
  }
}

/**
 * Officer Database Backups & 1-Click Restore Manager (#subview-backups)
 */
async function triggerBackupJsonDownload(backupId = null) {
  try {
    const qs = backupId ? `?id=${encodeURIComponent(backupId)}` : '';
    const res = await fetch(`/api/exchange/backups/download${qs}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Download failed (${res.status})`);
    }
    const blob = await res.blob();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = backupId
      ? `bse_backup_${backupId.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`
      : `bse_backup_${dateStamp}.json`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Downloaded backup file ${filename}.`);
  } catch (err) {
    showToast(`Backup download failed: ${err.message}`);
  }
}

async function loadCloudBackupsList() {
  const listEl = document.getElementById('cloudBackupsList');
  if (!listEl || !state.user?.isOfficer) return;
  listEl.innerHTML = `<p style="color: var(--text-dim); font-size: 0.84rem;">Loading cloud snapshots...</p>`;

  try {
    const res = await fetch('/api/exchange/backups');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load cloud backups');
    }
    const backups = Array.isArray(data.backups) ? data.backups : [];
    const autoStatusEl = document.getElementById('cloudBackupsAutoStatus');
    if (autoStatusEl) {
      const latestAuto = backups.find(b => b.kind === 'auto');
      autoStatusEl.textContent = latestAuto
        ? `Last Auto: ${String(latestAuto.createdAt || '').slice(0, 10)}`
        : 'Daily Cron Active';
    }

    if (!backups.length) {
      listEl.innerHTML = `<p style="color: var(--text-dim); font-size: 0.84rem;">No cloud snapshots stored yet. Click "Save Cloud Snapshot Now" or wait for the automated daily snapshot.</p>`;
      return;
    }

    listEl.innerHTML = backups.map(b => {
      const kind = ['auto', 'manual', 'pre_restore'].includes(b.kind) ? b.kind : 'manual';
      const kindLabel = kind === 'auto' ? 'Auto Daily' : (kind === 'pre_restore' ? 'Pre-Restore Safety' : 'Manual');
      const createdStr = b.createdAt ? new Date(b.createdAt).toLocaleString() : b.id;
      const stats = b.stats || {};
      const statsLine = `${Number(stats.walletCount || 0)} wallets · ${Number(stats.totalBounties || 0)} bounties · ${Number(stats.totalSpendableBones || 0).toLocaleString()} spendable`;

      return `
        <div class="backup-snapshot-card">
          <div style="flex: 1; min-width: 200px;">
            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <strong style="color: var(--gold-100); font-size: 0.88rem;">${escapeHtml(b.label || b.id)}</strong>
              <span class="backup-kind-pill ${kind}">${kindLabel}</span>
            </div>
            <div style="font-size: 0.74rem; color: var(--text-muted); margin-top: 0.2rem;">
              ${escapeHtml(createdStr)} &bull; by ${escapeHtml(b.createdBy || 'System')}
            </div>
            <div style="font-size: 0.74rem; color: var(--gold-200); margin-top: 0.15rem;">
              ${escapeHtml(statsLine)}
            </div>
          </div>
          <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
            <button type="button" class="btn-secondary btn-xs" data-backup-dl="${escapeAttr(b.id)}">Download</button>
            <button type="button" class="btn-primary btn-xs" data-backup-restore="${escapeAttr(b.id)}" data-backup-label="${escapeAttr(b.label || b.id)}">Restore</button>
            <button type="button" class="btn-danger btn-xs" data-backup-del="${escapeAttr(b.id)}" title="Delete snapshot">✕</button>
          </div>
        </div>
      `;
    }).join('');
  } catch (err) {
    listEl.innerHTML = `<p style="color: #fca5a5; font-size: 0.84rem;">Could not load cloud snapshots: ${escapeHtml(err.message)}</p>`;
  }
}

function setupBackupsManager() {
  document.getElementById('btnQuickDownloadBackup')?.addEventListener('click', () => {
    triggerBackupJsonDownload();
  });
  document.getElementById('btnDownloadLiveBackupJson')?.addEventListener('click', () => {
    triggerBackupJsonDownload();
  });
  document.getElementById('btnRefreshCloudBackups')?.addEventListener('click', () => {
    loadCloudBackupsList();
  });

  document.getElementById('btnCreateCloudBackup')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnCreateCloudBackup');
    const labelIn = document.getElementById('cloudBackupLabelInput');
    const label = labelIn?.value.trim() || '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Saving Snapshot...';
    }
    try {
      const res = await fetch('/api/exchange/backups/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save cloud snapshot');
      if (labelIn) labelIn.value = '';
      showToast(`Saved cloud snapshot "${data.backup?.label || data.backup?.id}".`);
      await loadCloudBackupsList();
    } catch (err) {
      showToast(`Snapshot failed: ${err.message}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save Cloud Snapshot Now';
      }
    }
  });

  document.getElementById('cloudBackupsList')?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('[data-backup-dl]');
    if (dlBtn) {
      triggerBackupJsonDownload(dlBtn.getAttribute('data-backup-dl'));
      return;
    }

    const restoreBtn = e.target.closest('[data-backup-restore]');
    if (restoreBtn) {
      const backupId = restoreBtn.getAttribute('data-backup-restore');
      const label = restoreBtn.getAttribute('data-backup-label') || backupId;
      const confirmed = await openConfirmModal({
        title: 'Restore Cloud Snapshot',
        message: `Restore the Exchange database to "${label}"?\n\nA pre_restore safety snapshot of current live data will be saved automatically before restoring.`,
        confirmLabel: 'Restore Snapshot',
        variant: 'danger'
      });
      if (!confirmed) return;

      restoreBtn.disabled = true;
      try {
        const res = await fetch('/api/exchange/backups/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backupId })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Restore failed');
        showToast(`Database restored! (${data.stats?.walletCount ?? 0} wallets, safety backup saved).`);
        await refreshBseState();
        await loadCloudBackupsList();
      } catch (err) {
        showToast(`Restore failed: ${err.message}`);
      } finally {
        restoreBtn.disabled = false;
      }
      return;
    }

    const delBtn = e.target.closest('[data-backup-del]');
    if (delBtn) {
      const backupId = delBtn.getAttribute('data-backup-del');
      const confirmed = await openConfirmModal({
        title: 'Delete Cloud Snapshot',
        message: `Delete snapshot "${backupId}" from cloud storage?`,
        confirmLabel: 'Delete Snapshot',
        variant: 'danger'
      });
      if (!confirmed) return;
      try {
        const res = await fetch('/api/exchange/backups/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ backupId })
        });
        if (!res.ok) throw new Error('Delete failed');
        showToast('Snapshot deleted.');
        await loadCloudBackupsList();
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    }
  });

  const fileInput = document.getElementById('restoreBackupFileInput');
  const previewBox = document.getElementById('restoreFilePreviewBox');
  const btnConfirmFile = document.getElementById('btnConfirmFileRestore');

  fileInput?.addEventListener('change', async () => {
    state.pendingRestoreFileData = null;
    if (previewBox) previewBox.style.display = 'none';
    if (btnConfirmFile) btnConfirmFile.style.display = 'none';

    const file = fileInput.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const stateCandidate = parsed?.state && typeof parsed.state === 'object'
        ? parsed.state
        : (parsed?.rawState && typeof parsed.rawState === 'object' ? parsed.rawState : parsed);
      if (!stateCandidate || typeof stateCandidate !== 'object' || !('wallets' in stateCandidate || 'bounties' in stateCandidate || 'config' in stateCandidate)) {
        throw new Error('File does not contain valid Exchange backup fields (wallets/bounties/config).');
      }
      const walletCount = Object.keys(stateCandidate.wallets || {}).length;
      const bountyCount = Array.isArray(stateCandidate.bounties) ? stateCandidate.bounties.length : 0;
      const createdNote = parsed?.createdAt ? ` · Created ${new Date(parsed.createdAt).toLocaleString()}` : '';

      state.pendingRestoreFileData = parsed;
      if (previewBox) {
        previewBox.style.display = 'block';
        previewBox.style.color = 'var(--gold-100)';
        previewBox.innerHTML = `<strong>Ready to Restore:</strong> <code>${escapeHtml(file.name)}</code>${escapeHtml(createdNote)}<br><span style="color: var(--text-muted);">${walletCount} member wallets · ${bountyCount} bounties</span>`;
      }
      if (btnConfirmFile) btnConfirmFile.style.display = 'block';
    } catch (err) {
      if (previewBox) {
        previewBox.style.display = 'block';
        previewBox.style.color = '#fca5a5';
        previewBox.textContent = `Invalid backup file: ${err.message}`;
      }
    }
  });

  btnConfirmFile?.addEventListener('click', async () => {
    if (!state.pendingRestoreFileData) return;
    const confirmed = await openConfirmModal({
      title: 'Restore from Uploaded Backup File',
      message: 'Overwrite the live Exchange database with this JSON backup?\n\nA pre_restore safety snapshot of current live data will be saved automatically first.',
      confirmLabel: 'Restore Database Now',
      variant: 'danger'
    });
    if (!confirmed) return;

    btnConfirmFile.disabled = true;
    btnConfirmFile.textContent = 'Restoring...';
    try {
      const res = await fetch('/api/exchange/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupData: state.pendingRestoreFileData })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'File restore failed');

      state.pendingRestoreFileData = null;
      if (fileInput) fileInput.value = '';
      if (previewBox) previewBox.style.display = 'none';
      btnConfirmFile.style.display = 'none';

      showToast(`Restored backup! (${data.stats?.walletCount ?? 0} wallets, safety snapshot saved).`);
      await refreshBseState();
      await loadCloudBackupsList();
    } catch (err) {
      showToast(`Restore failed: ${err.message}`);
    } finally {
      btnConfirmFile.disabled = false;
      btnConfirmFile.textContent = 'Restore Uploaded Backup';
    }
  });
}

/**
 * Toast Notification Helper (Clean Warcraft Notification)
 */
function showToast(message) {
  if (state.user?.preferences?.notifyToasts === false) return;
  const container = document.getElementById('toastContainer');
  if (!container) return;

  // Clean any residual emojis from message
  const cleanMsg = message.replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '').trim();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = cleanMsg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3500);
}
