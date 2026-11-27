import {
  getSettings,
  isAllowedNavigation,
  isLockableUrl,
} from "./settings.js";

function iconSet(suffix) {
  return {
    16: chrome.runtime.getURL(`icons/icon16${suffix}.png`),
    32: chrome.runtime.getURL(`icons/icon32${suffix}.png`),
    48: chrome.runtime.getURL(`icons/icon48${suffix}.png`),
    128: chrome.runtime.getURL(`icons/icon128${suffix}.png`),
  };
}

const ICON_ON = iconSet("");
const ICON_OFF = iconSet("-off");

async function refreshActionIcon() {
  const { enabled } = await getSettings();
  chrome.action.setIcon({ path: enabled ? ICON_ON : ICON_OFF });
  chrome.action.setTitle({
    title: enabled
      ? "Pinned Tab Lock — 保護オン"
      : "Pinned Tab Lock — 保護オフ",
  });
}

let locks = null;

async function ensureLocks() {
  if (locks) return locks;
  const stored = await chrome.storage.session.get({ locks: {} });
  locks = stored.locks;
  return locks;
}

function persistLocks() {
  chrome.storage.session.set({ locks });
}

const recentlyBlocked = new Map();
const BLOCK_TTL_MS = 3000;

function markBlocked(tabId, url) {
  recentlyBlocked.set(`${tabId}|${url}`, Date.now());
}

function wasJustBlocked(tabId, url) {
  const key = `${tabId}|${url}`;
  const at = recentlyBlocked.get(key);
  if (at === undefined) return false;
  if (Date.now() - at < BLOCK_TTL_MS) return true;
  recentlyBlocked.delete(key);
  return false;
}

async function resolveLock(tab, settings) {
  if (!tab || !tab.pinned || !tab.active) return null;

  const map = await ensureLocks();
  const known = map[tab.id];
  if (known) return known;

  if (!isLockableUrl(tab.url, settings.protectNewTab)) return null;
  map[tab.id] = tab.url;
  persistLocks();
  return tab.url;
}

function divert(tab, targetUrl, lockedUrl, settings) {
  markBlocked(tab.id, targetUrl);
  chrome.tabs.create({
    url: targetUrl,
    active: settings.activateNewTab,
    windowId: tab.windowId,
    openerTabId: tab.id,
  });
  chrome.tabs.update(tab.id, { url: lockedUrl });
}

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;

  const settings = await getSettings();
  if (!settings.enabled) return;

  const tab = await chrome.tabs.get(details.tabId).catch(() => null);
  const lockedUrl = await resolveLock(tab, settings);
  if (!lockedUrl) return;
  if (isAllowedNavigation(details.url, lockedUrl, settings.protectNewTab)) return;

  divert(tab, details.url, lockedUrl, settings);
});

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.frameId !== 0) return;

  const tab = await chrome.tabs.get(details.tabId).catch(() => null);
  if (!tab) return;

  const map = await ensureLocks();

  if (!tab.pinned) {
    if (map[details.tabId] !== undefined) {
      delete map[details.tabId];
      persistLocks();
    }
    return;
  }

  const settings = await getSettings();
  const lockedUrl = settings.enabled ? map[details.tabId] : undefined;

  if (
    lockedUrl &&
    tab.active &&
    !wasJustBlocked(details.tabId, details.url) &&
    !isAllowedNavigation(details.url, lockedUrl, settings.protectNewTab)
  ) {
    divert(tab, details.url, lockedUrl, settings);
    return;
  }

  if (
    isLockableUrl(details.url, settings.protectNewTab) &&
    map[details.tabId] !== details.url
  ) {
    map[details.tabId] = details.url;
    persistLocks();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.pinned === undefined) return;

  const map = await ensureLocks();
  if (changeInfo.pinned) {
    const { protectNewTab } = await getSettings();
    if (isLockableUrl(tab.url, protectNewTab)) map[tabId] = tab.url;
  } else {
    delete map[tabId];
  }
  persistLocks();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const map = await ensureLocks();
  if (map[tabId] === undefined) return;
  delete map[tabId];
  persistLocks();
});

async function bootstrap() {
  const [pinned, settings] = await Promise.all([
    chrome.tabs.query({ pinned: true }),
    getSettings(),
  ]);
  const map = {};
  for (const tab of pinned) {
    if (isLockableUrl(tab.url, settings.protectNewTab)) map[tab.id] = tab.url;
  }
  locks = map;
  persistLocks();
}

chrome.runtime.onStartup.addListener(bootstrap);
chrome.runtime.onInstalled.addListener(bootstrap);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if (changes.protectNewTab) bootstrap();
  if (changes.enabled) refreshActionIcon();
});

refreshActionIcon();
