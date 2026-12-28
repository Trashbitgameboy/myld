/**
 * Myld – Manifest V3 Background Service Worker
 * Verantwortlich für Hintergrund-Sync (chrome.alarms), OAuth2-Verbindungen,
 * API-Aktionen (Gmail & Outlook), Demo-Modus und das Live-Ungelesen-Badge.
 */

import {
  getSettings,
  saveSettings,
  getAccounts,
  saveAccounts,
  upsertAccount,
  deleteAccount,
  getMailCache,
  saveMailCache,
  saveDemoState
} from "../lib/storage.js";
import {
  connectGoogleAccount,
  connectMicrosoftAccount,
  ensureValidAccessToken
} from "../lib/oauth.js";
import {
  fetchGmailProfile,
  fetchGmailInbox,
  setGmailReadState,
  setGmailStarState,
  archiveGmailMessage,
  unarchiveGmailMessage,
  trashGmailMessage,
  untrashGmailMessage,
  sendGmailMessage
} from "../lib/gmail-api.js";
import {
  fetchOutlookProfile,
  fetchOutlookInbox,
  setOutlookReadState,
  setOutlookStarState,
  archiveOutlookMessage,
  restoreOutlookMessageToInbox,
  deleteOutlookMessage,
  replyOutlookMessage,
  sendOutlookMessage
} from "../lib/outlook-api.js";
import {
  ensureDemoState,
  resetDemoState,
  simulateIncomingDemoMail
} from "../lib/mock-provider.js";

const POLL_ALARM_NAME = "myld-poll";

async function schedulePollAlarm() {
  const settings = await getSettings();
  const minutes = Math.max(1, Number(settings.pollIntervalMinutes) || 1);
  await chrome.alarms.clear(POLL_ALARM_NAME);
  chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: minutes });
}

function getAccountShortLabel(email, provider) {
  const local = (email || "").split("@")[0] || provider;
  return local.length > 14 ? `${local.slice(0, 12)}…` : local;
}

async function buildUiState() {
  const settings = await getSettings();
  const realAccounts = await getAccounts();

  if (settings.demoMode) {
    const demo = await ensureDemoState();
    const enabledIds = new Set(demo.accounts.filter((a) => a.enabled).map((a) => a.id));
    const activeMails = demo.mails.filter((m) => !m.archived && !m.deleted && enabledIds.has(m.accountId));

    const unreadByAccount = {};
    for (const acc of demo.accounts) {
      unreadByAccount[acc.id] = activeMails.filter((m) => m.accountId === acc.id && m.unread).length;
    }

    return {
      settings,
      isDemo: true,
      realAccountsCount: realAccounts.length,
      accounts: demo.accounts,
      mails: activeMails,
      unreadByAccount,
      lastSync: Date.now()
    };
  }

  const cache = await getMailCache();
  const enabledIds = new Set(realAccounts.filter((a) => a.enabled).map((a) => a.id));
  const mails = [];
  const unreadByAccount = {};

  for (const acc of realAccounts) {
    const entry = cache.byAccount[acc.id] || { unreadCount: 0, messages: [] };
    unreadByAccount[acc.id] = acc.enabled ? Number(entry.unreadCount || 0) : 0;
    if (enabledIds.has(acc.id) && Array.isArray(entry.messages)) {
      mails.push(...entry.messages);
    }
  }

  mails.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  return {
    settings,
    isDemo: false,
    realAccountsCount: realAccounts.length,
    accounts: realAccounts.map(({ accessToken, refreshToken, ...safe }) => safe),
    mails,
    unreadByAccount,
    lastSync: cache.lastSync
  };
}

async function updateBadge() {
  const state = await buildUiState();
  const { settings, unreadByAccount } = state;

  let count = 0;
  if (settings.badgeScope === "selected" && settings.activeAccountId && settings.activeAccountId !== "all") {
    count = Number(unreadByAccount[settings.activeAccountId] || 0);
  } else {
    count = Object.values(unreadByAccount).reduce((sum, n) => sum + Number(n || 0), 0);
  }

  await chrome.action.setBadgeBackgroundColor({ color: "#DC2626" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  }
  await chrome.action.setBadgeText({
    text: count > 0 ? (count > 99 ? "99+" : String(count)) : ""
  });
}

async function syncRealAccount(account, settings) {
  try {
    const accessToken = await ensureValidAccessToken(account, settings);
    if (account.provider === "gmail") {
      return await fetchGmailInbox(accessToken, account, 25);
    }
    if (account.provider === "outlook") {
      return await fetchOutlookInbox(accessToken, account, 25);
    }
    return { unreadCount: 0, messages: [] };
  } catch (err) {
    const isAuthError = err?.message === "AUTH_EXPIRED";
    await upsertAccount({
      ...account,
      authError: isAuthError
        ? "Sitzung abgelaufen – bitte in den Einstellungen erneut anmelden."
        : err?.message || "Synchronisationsfehler"
    });
    throw err;
  }
}

async function syncAllAccounts() {
  const settings = await getSettings();
  if (settings.demoMode) {
    await ensureDemoState();
    await updateBadge();
    return buildUiState();
  }

  const accounts = await getAccounts();
  const cache = await getMailCache();

  for (const acc of accounts) {
    if (!acc.enabled) continue;
    try {
      const result = await syncRealAccount(acc, settings);
      cache.byAccount[acc.id] = {
        unreadCount: result.unreadCount,
        messages: result.messages,
        updatedAt: Date.now()
      };
      // Eventuellen früheren Fehler nach erfolgreichem Sync zurücksetzen
      if (acc.authError) {
        await upsertAccount({ ...acc, authError: null });
      }
    } catch {
      // Fehler ist bereits am Account vermerkt; andere Konten weiter synchronisieren
    }
  }

  cache.lastSync = Date.now();
  await saveMailCache(cache);
  await updateBadge();
  return buildUiState();
}

async function handleConnectAccount(provider) {
  const settings = await getSettings();
  let tokens;
  let profile;

  if (provider === "gmail") {
    tokens = await connectGoogleAccount(settings);
    profile = await fetchGmailProfile(tokens.accessToken);
  } else if (provider === "outlook") {
    tokens = await connectMicrosoftAccount(settings);
    profile = await fetchOutlookProfile(tokens.accessToken);
  } else {
    throw new Error("Unbekannter E-Mail-Anbieter.");
  }

  const account = {
    id: `${provider}-${profile.email.toLowerCase()}`,
    provider,
    email: profile.email,
    label: getAccountShortLabel(profile.email, provider),
    enabled: true,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    authError: null
  };

  await upsertAccount(account);

  // Sobald ein echtes Konto verbunden wurde, automatisch aus dem Demo-Modus wechseln
  if (settings.demoMode) {
    await saveSettings({ demoMode: false, activeAccountId: "all" });
  }

  const state = await syncAllAccounts();
  return { account: { id: account.id, email: account.email, provider: account.provider }, state };
}

async function handleDemoMailAction({ action, mailId, accountId }) {
  const demo = await ensureDemoState();

  if (action === "mark-all-read") {
    const affectedIds = [];
    for (const m of demo.mails) {
      if (!m.archived && !m.deleted && m.unread && (!accountId || accountId === "all" || m.accountId === accountId)) {
        m.unread = false;
        affectedIds.push(m.id);
      }
    }
    await saveDemoState(demo);
    await updateBadge();
    return { affectedIds, state: await buildUiState() };
  }

  const mail = demo.mails.find((m) => m.id === mailId);
  if (!mail) {
    throw new Error("E-Mail nicht gefunden.");
  }

  if (action === "toggle-read") {
    mail.unread = !mail.unread;
  } else if (action === "mark-read") {
    mail.unread = false;
  } else if (action === "toggle-star") {
    mail.starred = !mail.starred;
  } else if (action === "archive") {
    mail.archived = true;
  } else if (action === "unarchive") {
    mail.archived = false;
  } else if (action === "delete") {
    mail.deleted = true;
  } else if (action === "undelete") {
    mail.deleted = false;
  }

  await saveDemoState(demo);
  await updateBadge();
  return { undoId: mail.id, state: await buildUiState() };
}

async function handleRealMailAction({ action, mailId, accountId, value }) {
  const settings = await getSettings();
  const accounts = await getAccounts();
  const cache = await getMailCache();

  if (action === "mark-all-read") {
    const targetAccounts = accounts.filter(
      (a) => a.enabled && (!accountId || accountId === "all" || a.id === accountId)
    );

    for (const acc of targetAccounts) {
      const entry = cache.byAccount[acc.id];
      if (!entry || !Array.isArray(entry.messages)) continue;
      const unreadMsgs = entry.messages.filter((m) => m.unread);
      if (unreadMsgs.length === 0) continue;

      const token = await ensureValidAccessToken(acc, settings);
      await Promise.all(
        unreadMsgs.map((m) =>
          acc.provider === "gmail"
            ? setGmailReadState(token, m.id, false)
            : setOutlookReadState(token, m.id, false)
        )
      );
      unreadMsgs.forEach((m) => {
        m.unread = false;
      });
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) - unreadMsgs.length);
    }

    await saveMailCache(cache);
    await updateBadge();
    return { state: await buildUiState() };
  }

  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Konto nicht gefunden.");

  const token = await ensureValidAccessToken(acc, settings);
  const entry = cache.byAccount[acc.id] || { unreadCount: 0, messages: [] };
  const msg = entry.messages.find((m) => m.id === mailId);
  let undoId = mailId;

  if (action === "toggle-read" || action === "mark-read") {
    const nextUnread = action === "mark-read" ? false : value !== undefined ? Boolean(value) : !(msg?.unread ?? false);
    if (acc.provider === "gmail") {
      await setGmailReadState(token, mailId, nextUnread);
    } else {
      await setOutlookReadState(token, mailId, nextUnread);
    }
    if (msg && msg.unread !== nextUnread) {
      msg.unread = nextUnread;
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) + (nextUnread ? 1 : -1));
    }
  } else if (action === "toggle-star") {
    const nextStarred = !(msg?.starred ?? false);
    if (acc.provider === "gmail") {
      await setGmailStarState(token, mailId, nextStarred);
    } else {
      await setOutlookStarState(token, mailId, nextStarred);
    }
    if (msg) msg.starred = nextStarred;
  } else if (action === "archive") {
    const res =
      acc.provider === "gmail"
        ? await archiveGmailMessage(token, mailId)
        : await archiveOutlookMessage(token, mailId);
    undoId = res?.newMessageId || mailId;
    if (msg?.unread) {
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) - 1);
    }
    entry.messages = entry.messages.filter((m) => m.id !== mailId);
  } else if (action === "unarchive") {
    if (acc.provider === "gmail") {
      await unarchiveGmailMessage(token, mailId);
    } else {
      await restoreOutlookMessageToInbox(token, mailId);
    }
    await syncAllAccounts();
    return { state: await buildUiState() };
  } else if (action === "delete") {
    const res =
      acc.provider === "gmail"
        ? await trashGmailMessage(token, mailId)
        : await deleteOutlookMessage(token, mailId);
    undoId = res?.newMessageId || mailId;
    if (msg?.unread) {
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) - 1);
    }
    entry.messages = entry.messages.filter((m) => m.id !== mailId);
  } else if (action === "undelete") {
    if (acc.provider === "gmail") {
      await untrashGmailMessage(token, mailId);
    } else {
      await restoreOutlookMessageToInbox(token, mailId);
    }
    await syncAllAccounts();
    return { state: await buildUiState() };
  }

  cache.byAccount[acc.id] = entry;
  await saveMailCache(cache);
  await updateBadge();
  return { undoId, state: await buildUiState() };
}

async function handleSendReply({ accountId, mailId, text }) {
  const settings = await getSettings();
  const nowTime = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  if (settings.demoMode) {
    const demo = await ensureDemoState();
    const mail = demo.mails.find((m) => m.id === mailId);
    if (!mail) throw new Error("E-Mail nicht gefunden.");
    mail.replies = mail.replies || [];
    mail.replies.push({ text, time: nowTime });
    await saveDemoState(demo);
    return { state: await buildUiState() };
  }

  const accounts = await getAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Konto nicht gefunden.");

  const cache = await getMailCache();
  const entry = cache.byAccount[acc.id];
  const mail = entry?.messages?.find((m) => m.id === mailId);
  if (!mail) throw new Error("Ursprungs-E-Mail nicht gefunden.");

  const token = await ensureValidAccessToken(acc, settings);
  if (acc.provider === "gmail") {
    const replySubject = mail.subject.toLowerCase().startsWith("re:") ? mail.subject : `Re: ${mail.subject}`;
    await sendGmailMessage(token, {
      to: mail.senderEmail,
      subject: replySubject,
      text,
      threadId: mail.threadId,
      inReplyTo: mail.messageIdHeader || null
    });
  } else {
    await replyOutlookMessage(token, mailId, text);
  }

  mail.replies = mail.replies || [];
  mail.replies.push({ text, time: nowTime });
  await saveMailCache(cache);
  return { state: await buildUiState() };
}

async function handleSendMail({ accountId, to, subject, text }) {
  const settings = await getSettings();
  if (settings.demoMode) {
    return { sentTo: to, state: await buildUiState() };
  }

  const accounts = await getAccounts();
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Absender-Konto nicht gefunden.");

  const token = await ensureValidAccessToken(acc, settings);
  if (acc.provider === "gmail") {
    await sendGmailMessage(token, { to, subject, text });
  } else {
    await sendOutlookMessage(token, { to, subject, text });
  }

  return { sentTo: to, state: await buildUiState() };
}

// Lifecycle Hooks
chrome.runtime.onInstalled.addListener(async () => {
  await ensureDemoState();
  await schedulePollAlarm();
  await syncAllAccounts();
});

chrome.runtime.onStartup.addListener(async () => {
  await schedulePollAlarm();
  await syncAllAccounts();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === POLL_ALARM_NAME) {
    await syncAllAccounts();
  }
});

// Message Router für Popup & Options
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "GET_STATE": {
        const state = await buildUiState();
        await updateBadge();
        return { ok: true, state };
      }

      case "SYNC_NOW": {
        const state = await syncAllAccounts();
        return { ok: true, state };
      }

      case "MAIL_ACTION": {
        const settings = await getSettings();
        const result = settings.demoMode
          ? await handleDemoMailAction(message)
          : await handleRealMailAction(message);
        return { ok: true, ...result };
      }

      case "SEND_REPLY": {
        const result = await handleSendReply(message);
        return { ok: true, ...result };
      }

      case "SEND_MAIL": {
        const result = await handleSendMail(message);
        return { ok: true, ...result };
      }

      case "CONNECT_ACCOUNT": {
        const result = await handleConnectAccount(message.provider);
        return { ok: true, ...result };
      }

      case "TOGGLE_ACCOUNT": {
        const settings = await getSettings();
        if (settings.demoMode) {
          const demo = await ensureDemoState();
          const target = demo.accounts.find((a) => a.id === message.accountId);
          if (target) target.enabled = Boolean(message.enabled);
          await saveDemoState(demo);
        } else {
          const accounts = await getAccounts();
          const target = accounts.find((a) => a.id === message.accountId);
          if (target) {
            target.enabled = Boolean(message.enabled);
            await saveAccounts(accounts);
          }
        }
        await updateBadge();
        return { ok: true, state: await buildUiState() };
      }

      case "REMOVE_ACCOUNT": {
        await deleteAccount(message.accountId);
        await updateBadge();
        return { ok: true, state: await buildUiState() };
      }

      case "UPDATE_SETTINGS": {
        const nextSettings = await saveSettings(message.settings || {});
        if (message.settings?.pollIntervalMinutes !== undefined) {
          await schedulePollAlarm();
        }
        await updateBadge();
        return { ok: true, settings: nextSettings, state: await buildUiState() };
      }

      case "SIMULATE_DEMO_MAIL": {
        const newMail = await simulateIncomingDemoMail();
        await updateBadge();
        return { ok: true, newMail, state: await buildUiState() };
      }

      case "RESET_DEMO": {
        await resetDemoState();
        await updateBadge();
        return { ok: true, state: await buildUiState() };
      }

      default:
        return { ok: false, error: `Unbekannte Aktion: ${message?.type}` };
    }
  })()
    .then(sendResponse)
    .catch((err) => {
      sendResponse({ ok: false, error: err?.message || "Unbekannter Fehler" });
    });

  return true;
});
