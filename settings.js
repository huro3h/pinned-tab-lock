export const DEFAULTS = {
  enabled: true,
  protectNewTab: false,
  activateNewTab: true,
};

export async function getSettings() {
  return chrome.storage.sync.get(DEFAULTS);
}

const EMPTY_URL = /^about:/i;

const NEW_TAB_URL =
  /^(chrome|brave|edge|vivaldi|opera):\/\/(newtab|new-tab-page)\/?$/i;

export function isLockableUrl(url, protectNewTab = false) {
  if (!url) return false;
  if (EMPTY_URL.test(url)) return false;
  if (!protectNewTab && isNewTabUrl(url)) return false;
  return siteKeyOf(url) !== null;
}

export function isNewTabUrl(url) {
  return typeof url === "string" && NEW_TAB_URL.test(url);
}

export function siteKeyOf(url) {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

export function isAllowedNavigation(targetUrl, lockedUrl, protectNewTab = false) {
  if (!isLockableUrl(lockedUrl, protectNewTab)) return true;
  if (typeof targetUrl === "string" && EMPTY_URL.test(targetUrl)) return true;

  const target = siteKeyOf(targetUrl);
  if (!target) return false;

  return target === siteKeyOf(lockedUrl);
}
