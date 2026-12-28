/**
 * Myld – Manifest V3 Background Service Worker (Gmail Multi-Account)
 * Verantwortlich für Hintergrund-Sync (chrome.alarms), Google OAuth2,
 * Gmail API Aktionen und das Live-Ungelesen-Badge.
 */

import {
  getSettings,
  saveSettings,
  getAccounts,
  saveAccounts,
  upsertAccount,
  deleteAccount,
  getMailCache,
  saveMailCache
} from "../lib/storage.js";
import {
  connectGoogleAccount,
  ensureValidAccessToken
} from "../lib/oauth.js";
import {
  fetchGmailProfile,
  fetchGoogleDisplayName,
  fetchGmailInbox,
  fetchGmailAttachment,
  setGmailReadState,
  setGmailStarState,
  archiveGmailMessage,
  unarchiveGmailMessage,
  trashGmailMessage,
  untrashGmailMessage,
  sendGmailMessage
} from "../lib/gmail-api.js";
import {
  generateGeminiReply,
  generateGeminiCompose,
  summarizeMailWithGemini,
  transcribeAudioWithGemini,
  listGeminiModels
} from "../lib/ai-api.js";
import { resolveSoundId } from "../lib/sounds.js";

const POLL_ALARM_NAME = "myld-poll";
const OFFSCREEN_AUDIO_PATH = "offscreen/audio.html";
const ACCOUNT_COLORS = ["#56CFE1", "#F4A261", "#2FA9A0", "#C23A5B", "#8B5CF6", "#D97706"];

let creatingOffscreenPromise = null;

async function ensureOffscreenAudioDocument() {
  if (!chrome.offscreen) return false;
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_AUDIO_PATH);

  if (chrome.runtime.getContexts) {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [offscreenUrl]
    });
    if (existing.length > 0) return true;
  }

  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return true;
  }

  creatingOffscreenPromise = chrome.offscreen
    .createDocument({
      url: OFFSCREEN_AUDIO_PATH,
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Benachrichtigungston bei neuen ungelesenen E-Mails abspielen"
    })
    .catch(() => {
      // Dokument existiert eventuell bereits
    })
    .finally(() => {
      creatingOffscreenPromise = null;
    });

  await creatingOffscreenPromise;
  return true;
}

async function playBackgroundNotificationSound(settings) {
  const soundId = resolveSoundId(settings?.soundMode, settings?.skin);
  if (!soundId) return;

  try {
    const ready = await ensureOffscreenAudioDocument();
    if (!ready) return;
    await chrome.runtime.sendMessage({
      type: "OFFSCREEN_PLAY_SOUND",
      soundId,
      volume: Number(settings?.soundVolume ?? 0.65)
    });
  } catch {
    // Sound-Fehler dürfen den Mail-Sync niemals abbrechen
  }
}

async function schedulePollAlarm() {
  const settings = await getSettings();
  const minutes = Math.max(1, Number(settings.pollIntervalMinutes) || 1);
  await chrome.alarms.clear(POLL_ALARM_NAME);
  chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: minutes });
}

function getAccountShortLabel(email) {
  const local = (email || "").split("@")[0] || "Gmail";
  return local.length > 14 ? `${local.slice(0, 12)}…` : local;
}

async function buildUiState() {
  const [settings, accounts, cache] = await Promise.all([
    getSettings(),
    getAccounts(),
    getMailCache()
  ]);

  const enabledIds = new Set(accounts.filter((a) => a.enabled).map((a) => a.id));
  const mails = [];
  const unreadByAccount = {};

  for (const acc of accounts) {
    const entry = cache.byAccount[acc.id] || { unreadCount: 0, messages: [] };
    unreadByAccount[acc.id] = acc.enabled ? Number(entry.unreadCount || 0) : 0;
    if (enabledIds.has(acc.id) && Array.isArray(entry.messages)) {
      mails.push(...entry.messages);
    }
  }

  mails.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  return {
    settings,
    accounts: accounts.map(({ accessToken, refreshToken, ...safe }) => safe),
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

  await chrome.action.setBadgeBackgroundColor({ color: "#A1423A" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
  }
  await chrome.action.setBadgeText({
    text: count > 0 ? (count > 99 ? "99+" : String(count)) : ""
  });
}

async function syncAccount(account, settings) {
  try {
    const accessToken = await ensureValidAccessToken(account, settings);
    // Absendernamen für bereits verbundene Konten einmalig automatisch nachladen
    if (!account.displayName && account.displayNameChecked !== true) {
      const detectedName = await fetchGoogleDisplayName(accessToken, account.email);
      await upsertAccount({
        ...account,
        displayName: detectedName || "",
        displayNameChecked: true
      });
    }
    return await fetchGmailInbox(accessToken, account, 25);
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

async function syncAllAccounts({ notifyNewMail = false } = {}) {
  const [settings, accounts, cache] = await Promise.all([
    getSettings(),
    getAccounts(),
    getMailCache()
  ]);

  let hasNewUnreadMail = false;

  for (const acc of accounts) {
    if (!acc.enabled) continue;
    try {
      const prevEntry = cache.byAccount[acc.id];
      const hadPreviousSync = Boolean(prevEntry?.updatedAt);
      const prevIds = new Set((prevEntry?.messages || []).map((m) => m.id));

      const result = await syncAccount(acc, settings);

      if (notifyNewMail && hadPreviousSync) {
        const foundNew = (result.messages || []).some((m) => m.unread && !prevIds.has(m.id));
        if (foundNew) {
          hasNewUnreadMail = true;
        }
      }

      cache.byAccount[acc.id] = {
        unreadCount: result.unreadCount,
        messages: result.messages,
        updatedAt: Date.now()
      };
      if (acc.authError) {
        await upsertAccount({ ...acc, authError: null });
      }
    } catch {
      // Fehler am Account gespeichert; übrige Konten weiter synchronisieren
    }
  }

  cache.lastSync = Date.now();
  await saveMailCache(cache);
  await updateBadge();

  if (hasNewUnreadMail) {
    await playBackgroundNotificationSound(settings);
  }

  return buildUiState();
}

async function handleConnectGmailAccount() {
  const [settings, existing] = await Promise.all([getSettings(), getAccounts()]);

  const tokens = await connectGoogleAccount(settings);
  const profile = await fetchGmailProfile(tokens.accessToken);
  const displayName = await fetchGoogleDisplayName(tokens.accessToken, profile.email);
  const color = ACCOUNT_COLORS[existing.length % ACCOUNT_COLORS.length];

  const account = {
    id: `gmail-${profile.email.toLowerCase()}`,
    provider: "gmail",
    email: profile.email,
    displayName: displayName || "",
    displayNameChecked: true,
    label: getAccountShortLabel(profile.email),
    color,
    enabled: true,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    authError: null
  };

  await upsertAccount(account);
  const state = await syncAllAccounts();
  return { account: { id: account.id, email: account.email }, state };
}

async function handleMailAction({ action, mailId, accountId, value }) {
  const [settings, accounts, cache] = await Promise.all([
    getSettings(),
    getAccounts(),
    getMailCache()
  ]);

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
      await Promise.all(unreadMsgs.map((m) => setGmailReadState(token, m.id, false)));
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
    await setGmailReadState(token, mailId, nextUnread);
    if (msg && msg.unread !== nextUnread) {
      msg.unread = nextUnread;
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) + (nextUnread ? 1 : -1));
    }
  } else if (action === "toggle-star") {
    const nextStarred = !(msg?.starred ?? false);
    await setGmailStarState(token, mailId, nextStarred);
    if (msg) msg.starred = nextStarred;
  } else if (action === "archive") {
    const res = await archiveGmailMessage(token, mailId);
    undoId = res?.newMessageId || mailId;
    if (msg?.unread) {
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) - 1);
    }
    entry.messages = entry.messages.filter((m) => m.id !== mailId);
  } else if (action === "unarchive") {
    await unarchiveGmailMessage(token, mailId);
    await syncAllAccounts();
    return { state: await buildUiState() };
  } else if (action === "delete") {
    const res = await trashGmailMessage(token, mailId);
    undoId = res?.newMessageId || mailId;
    if (msg?.unread) {
      entry.unreadCount = Math.max(0, Number(entry.unreadCount || 0) - 1);
    }
    entry.messages = entry.messages.filter((m) => m.id !== mailId);
  } else if (action === "undelete") {
    await untrashGmailMessage(token, mailId);
    await syncAllAccounts();
    return { state: await buildUiState() };
  }

  cache.byAccount[acc.id] = entry;
  await saveMailCache(cache);
  await updateBadge();
  return { undoId, state: await buildUiState() };
}

async function handleSendReply({ accountId, mailId, text, attachments = [] }) {
  const [settings, accounts, cache] = await Promise.all([
    getSettings(),
    getAccounts(),
    getMailCache()
  ]);

  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Konto nicht gefunden.");

  const entry = cache.byAccount[acc.id];
  const mail = entry?.messages?.find((m) => m.id === mailId);
  if (!mail) throw new Error("Ursprungs-E-Mail nicht gefunden.");

  const token = await ensureValidAccessToken(acc, settings);
  const replySubject = mail.subject.toLowerCase().startsWith("re:") ? mail.subject : `Re: ${mail.subject}`;
  await sendGmailMessage(token, {
    fromName: acc.displayName || "",
    fromEmail: acc.email,
    to: mail.senderEmail,
    subject: replySubject,
    text,
    threadId: mail.threadId,
    inReplyTo: mail.messageIdHeader || null,
    attachments
  });

  const nowTime = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  mail.replies = mail.replies || [];
  mail.replies.push({
    text,
    time: nowTime,
    attachmentNames: attachments.map((a) => a.name)
  });
  await saveMailCache(cache);
  return { state: await buildUiState() };
}

async function handleSendMail({ accountId, to, subject, text, attachments = [] }) {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Absender-Konto nicht gefunden.");

  const token = await ensureValidAccessToken(acc, settings);
  await sendGmailMessage(token, {
    fromName: acc.displayName || "",
    fromEmail: acc.email,
    to,
    subject,
    text,
    attachments
  });

  return { sentTo: to, state: await buildUiState() };
}

async function handleDownloadAttachment({ accountId, mailId, attachmentId }) {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Konto nicht gefunden.");
  const token = await ensureValidAccessToken(acc, settings);
  return fetchGmailAttachment(token, mailId, attachmentId);
}

async function handleSummarizeMail({ accountId, mailId }) {
  const [settings, cache] = await Promise.all([getSettings(), getMailCache()]);
  const entry = cache.byAccount[accountId];
  const mail = entry?.messages?.find((m) => m.id === mailId);
  if (!mail) throw new Error("E-Mail nicht gefunden.");

  const bullets = await summarizeMailWithGemini({
    apiKey: settings.geminiApiKey,
    model: settings.geminiModel,
    sender: mail.sender,
    subject: mail.subject,
    mailBody: mail.body || mail.snippet
  });

  mail.aiSummary = bullets;
  await saveMailCache(cache);
  return { bullets, state: await buildUiState() };
}

async function handleGenerateAiReply({ accountId, mailId, notes, tone }) {
  const [settings, accounts, cache] = await Promise.all([
    getSettings(),
    getAccounts(),
    getMailCache()
  ]);
  const acc = accounts.find((a) => a.id === accountId);
  const entry = cache.byAccount[accountId];
  const mail = entry?.messages?.find((m) => m.id === mailId);
  if (!mail) throw new Error("E-Mail nicht gefunden.");

  const draft = await generateGeminiReply({
    apiKey: settings.geminiApiKey,
    model: settings.geminiModel,
    sender: mail.sender,
    senderName: acc?.displayName || "",
    subject: mail.subject,
    mailBody: mail.body || mail.snippet,
    notes: notes || "",
    tone: tone || settings.aiTone || "locker"
  });

  return { draft };
}

async function handleGenerateAiCompose({ accountId, to, subject, notes, tone }) {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  const acc = accounts.find((a) => a.id === accountId) || accounts.find((a) => a.enabled);
  const result = await generateGeminiCompose({
    apiKey: settings.geminiApiKey,
    model: settings.geminiModel,
    senderName: acc?.displayName || "",
    to: to || "",
    subject: subject || "",
    notes: notes || "",
    tone: tone || settings.aiTone || "locker"
  });
  return result;
}

async function handleTranscribeAudio({ audioBase64, mimeType }) {
  const settings = await getSettings();
  const text = await transcribeAudioWithGemini({
    apiKey: settings.geminiApiKey,
    model: settings.geminiModel,
    audioBase64,
    mimeType
  });
  return { text };
}

async function handleListGeminiModels({ apiKey }) {
  const settings = await getSettings();
  const models = await listGeminiModels(apiKey || settings.geminiApiKey);
  return { models };
}

// Lifecycle Hooks
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.remove("demoState");
  await schedulePollAlarm();
  await syncAllAccounts();
});

chrome.runtime.onStartup.addListener(async () => {
  await schedulePollAlarm();
  await syncAllAccounts();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === POLL_ALARM_NAME) {
    await syncAllAccounts({ notifyNewMail: true });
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
        const state = await syncAllAccounts({ notifyNewMail: true });
        return { ok: true, state };
      }

      case "MAIL_ACTION": {
        const result = await handleMailAction(message);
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

      case "DOWNLOAD_ATTACHMENT": {
        const result = await handleDownloadAttachment(message);
        return { ok: true, ...result };
      }

      case "SUMMARIZE_MAIL": {
        const result = await handleSummarizeMail(message);
        return { ok: true, ...result };
      }

      case "GENERATE_AI_REPLY": {
        const result = await handleGenerateAiReply(message);
        return { ok: true, ...result };
      }

      case "GENERATE_AI_COMPOSE": {
        const result = await handleGenerateAiCompose(message);
        return { ok: true, ...result };
      }

      case "TRANSCRIBE_AUDIO": {
        const result = await handleTranscribeAudio(message);
        return { ok: true, ...result };
      }

      case "LIST_GEMINI_MODELS": {
        const result = await handleListGeminiModels(message);
        return { ok: true, ...result };
      }

      case "CONNECT_ACCOUNT": {
        const result = await handleConnectGmailAccount();
        return { ok: true, ...result };
      }

      case "TOGGLE_ACCOUNT": {
        const accounts = await getAccounts();
        const target = accounts.find((a) => a.id === message.accountId);
        if (target) {
          target.enabled = Boolean(message.enabled);
          await saveAccounts(accounts);
        }
        await updateBadge();
        return { ok: true, state: await buildUiState() };
      }

      case "UPDATE_ACCOUNT": {
        const accounts = await getAccounts();
        const target = accounts.find((a) => a.id === message.accountId);
        if (target) {
          if (typeof message.displayName === "string") {
            target.displayName = message.displayName.trim();
            target.displayNameChecked = true;
          }
          await saveAccounts(accounts);
        }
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
