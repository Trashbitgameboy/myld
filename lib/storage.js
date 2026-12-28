/**
 * Myld – Zentraler Storage-Layer für Konten, Einstellungen und lokalen Mail-Cache.
 * Nutzt chrome.storage.local für sofortige Verfügbarkeit im Service Worker, Popup und Options.
 */

export const DEFAULT_SETTINGS = {
  pollIntervalMinutes: 1,
  badgeScope: "all", // "all" | "selected"
  activeAccountId: "all",
  demoMode: true,
  googleClientId: "",
  googleClientSecret: "",
  microsoftClientId: "",
  microsoftTenantId: "common",
  theme: "system" // "system" | "light" | "dark"
};

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getAccounts() {
  const { accounts } = await chrome.storage.local.get("accounts");
  return Array.isArray(accounts) ? accounts : [];
}

export async function saveAccounts(accounts) {
  await chrome.storage.local.set({ accounts });
  return accounts;
}

export async function upsertAccount(account) {
  const accounts = await getAccounts();
  const idx = accounts.findIndex(
    (a) => a.id === account.id || (a.provider === account.provider && a.email.toLowerCase() === account.email.toLowerCase())
  );
  if (idx >= 0) {
    accounts[idx] = { ...accounts[idx], ...account };
  } else {
    accounts.push(account);
  }
  await saveAccounts(accounts);
  return accounts;
}

export async function deleteAccount(accountId) {
  const accounts = (await getAccounts()).filter((a) => a.id !== accountId);
  await saveAccounts(accounts);

  const cache = await getMailCache();
  delete cache.byAccount[accountId];
  await saveMailCache(cache);
  return accounts;
}

export async function getMailCache() {
  const { mailCache } = await chrome.storage.local.get("mailCache");
  return (
    mailCache || {
      byAccount: {},
      lastSync: null
    }
  );
}

export async function saveMailCache(mailCache) {
  await chrome.storage.local.set({ mailCache });
  return mailCache;
}

export async function getDemoState() {
  const { demoState } = await chrome.storage.local.get("demoState");
  return demoState || null;
}

export async function saveDemoState(demoState) {
  await chrome.storage.local.set({ demoState });
  return demoState;
}
