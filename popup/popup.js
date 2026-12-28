/**
 * Myld – Popup Controller (Gmail Multi-Account, TabZettel/Tachyon Skin-System)
 */

import { playNotificationSound, resolveSoundId } from "../lib/sounds.js";

const ui = {
  state: null,
  activeView: "inbox", // inbox | detail | compose | settings
  activeAccountId: "all",
  activeFilter: "unread", // unread | all | starred
  searchQuery: "",
  selectedMailId: null,
  lastUndo: null,
  toastTimer: null,
  mediaRecorder: null,
  mediaStream: null,
  audioChunks: [],
  recordingTimer: null,
  recordingSeconds: 0,
  cancelNextRecording: false,
  isRecording: false,
  recordingTarget: null,
  activeVoiceBtn: null,
  activeVoiceLabel: null,
  previousRawReply: null,
  previousComposeSnapshot: null,
  detailViewMode: "text", // "text" | "html"
  hiddenSummaryMailIds: new Set(),
  replyAttachments: [],
  composeAttachments: []
};

const MAX_ATTACHMENTS_BYTES = 15 * 1024 * 1024;

const $ = (id) => document.getElementById(id);

function sendBg(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!resp?.ok) {
        reject(new Error(resp?.error || "Aktion fehlgeschlagen."));
        return;
      }
      resolve(resp);
    });
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function linkifyEscapedText(rawText) {
  const escaped = escapeHtml(rawText);
  return escaped.replace(/(https?:\/\/[^\s<>"']+)/gi, (match) => {
    let url = match;
    let trailing = "";
    while (/[.,;:!?)}\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (!url) return match;
    return `<a class="mail-link" href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trailing}`;
  });
}

function buildSafeHtmlDoc(rawHtml) {
  const stripped = String(rawHtml || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<base[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;padding:10px 12px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13px;line-height:1.5;color:#1f2937;background:#ffffff;overflow-wrap:anywhere;}img{max-width:100%;height:auto;}table{max-width:100%!important;}a{color:#0f7b80;}</style></head><body>${stripped}</body></html>`;
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function triggerBase64Download(base64Data, filename, mimeType = "application/octet-stream") {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "anhang";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function addFilesToAttachmentList(fileList, targetList, renderFn) {
  const currentTotal = targetList.reduce((sum, f) => sum + (f.size || 0), 0);
  let runningTotal = currentTotal;

  for (const file of Array.from(fileList || [])) {
    if (runningTotal + file.size > MAX_ATTACHMENTS_BYTES) {
      showToast("Anhänge überschreiten das Limit von 15 MB.");
      break;
    }
    const dataBase64 = await blobToBase64(file);
    targetList.push({
      name: file.name,
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      dataBase64
    });
    runningTotal += file.size;
  }
  renderFn();
}

function renderOutgoingAttachmentList(containerId, list, onRemove) {
  const box = $(containerId);
  if (!box) return;
  box.classList.toggle("hidden", list.length === 0);
  if (list.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = list
    .map(
      (att, idx) => `
        <span class="outgoing-chip">
          <span class="truncate">📎 ${escapeHtml(att.name)} (${formatFileSize(att.size)})</span>
          <button type="button" data-rm-att="${idx}" title="Entfernen" aria-label="Anhang entfernen">✕</button>
        </span>
      `
    )
    .join("");
  box.querySelectorAll("[data-rm-att]").forEach((btn) => {
    btn.addEventListener("click", () => {
      onRemove(Number(btn.dataset.rmAtt));
    });
  });
}

function getAccount(accountId) {
  return ui.state?.accounts?.find((a) => a.id === accountId) || null;
}

const ZETTEL_HUES = [195, 150, 110, 75, 45, 20, 330, 300, 255];

function hueForMail(mail) {
  const email = String(mail.senderEmail || "");
  const key = (email.includes("@") ? email.split("@")[1] : mail.sender || "mail").toLowerCase();
  const hash = [...key].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return ZETTEL_HUES[hash % ZETTEL_HUES.length];
}

function applyAppearance(settings) {
  const skin = settings?.skin || "klassisch";
  document.documentElement.setAttribute("data-skin", skin);
  document.documentElement.style.setProperty("--h", String(settings?.zettelHue ?? 195));

  const theme = settings?.theme || "system";
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

function showToast(message, actionFn = null, actionLabel = "Rückgängig") {
  const bar = $("toastBar");
  const msg = $("toastMessage");
  const undoBtn = $("toastUndoBtn");

  msg.textContent = message;
  ui.lastUndo = actionFn;
  undoBtn.textContent = actionLabel;
  undoBtn.classList.toggle("hidden", !actionFn);
  bar.classList.remove("hidden");

  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    bar.classList.add("hidden");
    ui.lastUndo = null;
  }, 5000);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Audiodaten konnten nicht gelesen werden."));
    reader.readAsDataURL(blob);
  });
}

function formatRecDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function cleanupMediaStream() {
  clearInterval(ui.recordingTimer);
  ui.recordingTimer = null;
  if (ui.mediaStream) {
    ui.mediaStream.getTracks().forEach((t) => t.stop());
    ui.mediaStream = null;
  }
}

function stopVoiceRecognition(cancel = true) {
  ui.cancelNextRecording = Boolean(cancel);
  clearInterval(ui.recordingTimer);
  ui.recordingTimer = null;

  if (ui.mediaRecorder && ui.mediaRecorder.state !== "inactive") {
    try {
      ui.mediaRecorder.stop();
    } catch {
      cleanupMediaStream();
    }
  } else {
    cleanupMediaStream();
  }

  ui.isRecording = false;
  ui.recordingTarget = null;
  if (ui.activeVoiceBtn) {
    ui.activeVoiceBtn.classList.remove("recording");
    if (cancel) ui.activeVoiceBtn.disabled = false;
  }
  if (cancel && ui.activeVoiceLabel) {
    ui.activeVoiceLabel.textContent = "Diktieren";
  }
}

async function toggleVoiceDictation({ key, button, labelEl, textarea, hintEl, getIdleHint, onChange }) {
  // Laufende Aufnahme stoppen -> löst onstop + Gemini-Transkription aus
  if (ui.isRecording && ui.recordingTarget === key) {
    stopVoiceRecognition(false);
    return;
  }

  if (ui.isRecording) {
    stopVoiceRecognition(true);
  }

  if (!ui.state?.settings?.geminiApiKey) {
    showToast(
      "Für Diktieren bitte deinen Gemini API-Key in den Einstellungen hinterlegen.",
      () => chrome.runtime.openOptionsPage(),
      "Einstellungen"
    );
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    showToast("Mikrofon-Aufnahme wird von diesem Browser nicht unterstützt.");
    return;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = err?.name || "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      showToast(
        "Mikrofon bitte einmal in den Einstellungen freigeben.",
        () => chrome.runtime.openOptionsPage(),
        "Freigeben"
      );
    } else if (name === "NotFoundError") {
      showToast("Kein Mikrofon gefunden.");
    } else {
      showToast(`Mikrofon-Fehler: ${err?.message || name}`);
    }
    return;
  }

  const preferredMimes = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  const chosenMime = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

  let recorder;
  try {
    const recOpts = chosenMime
      ? { mimeType: chosenMime, audioBitsPerSecond: 32000 }
      : { audioBitsPerSecond: 32000 };
    recorder = new MediaRecorder(stream, recOpts);
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    showToast(`Aufnahme konnte nicht gestartet werden: ${err.message}`);
    return;
  }

  ui.mediaStream = stream;
  ui.mediaRecorder = recorder;
  ui.audioChunks = [];
  ui.cancelNextRecording = false;
  ui.isRecording = true;
  ui.recordingTarget = key;
  ui.activeVoiceBtn = button;
  ui.activeVoiceLabel = labelEl;
  ui.recordingSeconds = 0;

  button.classList.add("recording");
  labelEl.textContent = "Stopp 0:00";
  if (hintEl) hintEl.textContent = "Aufnahme läuft – zum Transkribieren auf Stopp klicken …";

  ui.recordingTimer = setInterval(() => {
    ui.recordingSeconds += 1;
    labelEl.textContent = `Stopp ${formatRecDuration(ui.recordingSeconds)}`;
    if (ui.recordingSeconds >= 90) {
      stopVoiceRecognition(false);
    }
  }, 1000);

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      ui.audioChunks.push(ev.data);
    }
  };

  recorder.onstop = async () => {
    const wasCancelled = ui.cancelNextRecording;
    const chunks = ui.audioChunks;
    const mimeType = recorder.mimeType || chosenMime || "audio/webm";
    cleanupMediaStream();
    ui.mediaRecorder = null;
    ui.audioChunks = [];
    button.classList.remove("recording");

    if (wasCancelled || chunks.length === 0) {
      labelEl.textContent = "Diktieren";
      button.disabled = false;
      if (hintEl && getIdleHint) hintEl.textContent = getIdleHint();
      return;
    }

    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size < 400) {
      labelEl.textContent = "Diktieren";
      button.disabled = false;
      if (hintEl && getIdleHint) hintEl.textContent = getIdleHint();
      showToast("Aufnahme war zu kurz.");
      return;
    }

    button.disabled = true;
    labelEl.textContent = "Transkribiert …";
    if (hintEl) hintEl.textContent = "Gemini transkribiert Aufnahme …";

    try {
      const audioBase64 = await blobToBase64(blob);
      const resp = await sendBg({
        type: "TRANSCRIBE_AUDIO",
        audioBase64,
        mimeType
      });
      const text = (resp.text || "").trim();
      if (text) {
        const existing = textarea.value.trim();
        textarea.value = existing ? `${existing} ${text}` : text;
        if (onChange) onChange();
        showToast("Sprache transkribiert");
      } else {
        showToast("Keine Sprache erkannt.");
      }
    } catch (err) {
      if (err.message === "NO_GEMINI_KEY") {
        showToast(
          "Bitte Gemini API-Key in den Einstellungen hinterlegen.",
          () => chrome.runtime.openOptionsPage(),
          "Einstellungen"
        );
      } else {
        showToast(err.message);
      }
    } finally {
      button.disabled = false;
      labelEl.textContent = "Diktieren";
      if (hintEl && getIdleHint) hintEl.textContent = getIdleHint();
    }
  };

  recorder.start();
}

function updateAiButtonLabel() {
  const lbl = $("aiLabel");
  const input = $("quickReplyText");
  if (!lbl || !input) return;
  lbl.textContent = input.value.trim() ? "Ausformulieren" : "KI-Antwort";
}

function switchView(viewName) {
  if (viewName !== ui.activeView) {
    stopVoiceRecognition();
  }
  ui.activeView = viewName;
  $("viewInbox").classList.toggle("hidden", viewName !== "inbox");
  $("viewDetail").classList.toggle("hidden", viewName !== "detail");
  $("viewCompose").classList.toggle("hidden", viewName !== "compose");
  $("viewSettings").classList.toggle("hidden", viewName !== "settings");
  $("btnSettings").setAttribute("aria-pressed", String(viewName === "settings"));
}

function getTotalUnread() {
  const map = ui.state?.unreadByAccount || {};
  return Object.values(map).reduce((sum, n) => sum + Number(n || 0), 0);
}

function formatSyncTime(ts) {
  if (!ts) return "Noch nicht synchronisiert";
  const d = new Date(ts);
  return `Synchronisiert · ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
}

function updateGmailShortcutHref() {
  const link = $("btnOpenGmail");
  if (!link) return;
  const enabled = (ui.state?.accounts || []).filter((a) => a.enabled);
  const targetAcc =
    ui.activeAccountId !== "all"
      ? getAccount(ui.activeAccountId)
      : enabled.length === 1
        ? enabled[0]
        : null;

  link.href = targetAcc?.email
    ? `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(targetAcc.email)}`
    : "https://mail.google.com/";
}

function renderHeader() {
  const totalUnread = getTotalUnread();
  $("headerUnreadText").textContent = `${totalUnread} ungelesen`;
  $("syncStatus").textContent = formatSyncTime(ui.state?.lastSync);
  updateGmailShortcutHref();

  const authErrors = (ui.state?.accounts || []).filter((a) => a.enabled && a.authError);
  const alertBox = $("authAlert");
  if (authErrors.length > 0) {
    alertBox.textContent = `${authErrors[0].email}: ${authErrors[0].authError}`;
    alertBox.classList.remove("hidden");
  } else {
    alertBox.classList.add("hidden");
  }
}

function renderAccountTabs() {
  const container = $("accountTabs");
  const enabledAccounts = (ui.state?.accounts || []).filter((a) => a.enabled);

  if (enabledAccounts.length <= 1) {
    ui.activeAccountId = "all";
    container.classList.add("hidden");
    return;
  }

  container.classList.remove("hidden");
  if (
    ui.activeAccountId !== "all" &&
    !enabledAccounts.some((a) => a.id === ui.activeAccountId)
  ) {
    ui.activeAccountId = "all";
  }

  const tabs = [
    {
      id: "all",
      label: "Alle",
      color: null,
      email: "Alle verbundenen Gmail-Konten",
      unread: getTotalUnread()
    },
    ...enabledAccounts.map((acc) => ({
      id: acc.id,
      label: acc.label || acc.email,
      color: acc.color || "#56CFE1",
      email: acc.email,
      unread: Number(ui.state.unreadByAccount?.[acc.id] || 0)
    }))
  ];

  container.innerHTML = tabs
    .map((tab) => {
      const selected = ui.activeAccountId === tab.id;
      const dot = tab.color ? `<span class="acc-dot" style="background:${escapeHtml(tab.color)}"></span>` : "";
      const badge = tab.unread > 0 ? `<span class="tab-count tabular-nums">${tab.unread}</span>` : "";
      return `
        <button
          type="button"
          role="tab"
          aria-selected="${selected}"
          class="account-tab"
          data-account-tab="${escapeHtml(tab.id)}"
          title="${escapeHtml(tab.email)}"
        >
          ${dot}
          <span>${escapeHtml(tab.label)}</span>
          ${badge}
        </button>
      `;
    })
    .join("");

  container.querySelectorAll("[data-account-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      ui.activeAccountId = btn.dataset.accountTab;
      updateGmailShortcutHref();
      renderAccountTabs();
      renderMailList();
      try {
        await sendBg({
          type: "UPDATE_SETTINGS",
          settings: { activeAccountId: ui.activeAccountId }
        });
      } catch {
        // Ignorieren
      }
    });
  });
}

function renderFilterButtons() {
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.filter === ui.activeFilter));
  });
}

function renderMailList() {
  const list = $("mailList");
  const mails = ui.state?.mails || [];
  const accounts = ui.state?.accounts || [];

  if (accounts.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">Noch kein Gmail-Konto verbunden</p>
        <p>Hinterlege deine Google Client-ID in den Einstellungen und verbinde dein erstes Gmail-Postfach.</p>
        <button id="btnEmptyOpenOptions" type="button" class="outline-btn">Einstellungen öffnen</button>
      </div>
    `;
    const btn = $("btnEmptyOpenOptions");
    if (btn) btn.addEventListener("click", () => chrome.runtime.openOptionsPage());
    return;
  }

  const query = ui.searchQuery.trim().toLowerCase();
  const filtered = mails.filter((mail) => {
    if (ui.activeAccountId !== "all" && mail.accountId !== ui.activeAccountId) return false;
    if (ui.activeFilter === "unread" && !mail.unread) return false;
    if (ui.activeFilter === "starred" && !mail.starred) return false;
    if (query) {
      const hay = `${mail.sender} ${mail.senderEmail} ${mail.subject} ${mail.snippet}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const showAllBtn = ui.activeFilter === "unread" && mails.length > 0;
    list.innerHTML = `
      <div class="empty-state">
        <p class="empty-title">${ui.activeFilter === "unread" ? "Keine ungelesenen E-Mails" : "Alles erledigt"}</p>
        <p>${ui.activeFilter === "unread" ? "Dein Posteingang ist auf dem neuesten Stand." : "Keine E-Mails für den aktuellen Filter vorhanden."}</p>
        ${showAllBtn ? '<button id="btnShowAllMails" type="button" class="outline-btn">Alle E-Mails anzeigen</button>' : ""}
      </div>
    `;
    const btnAll = $("btnShowAllMails");
    if (btnAll) {
      btnAll.addEventListener("click", () => {
        ui.activeFilter = "all";
        renderFilterButtons();
        renderMailList();
      });
    }
    return;
  }

  const multiAccount = accounts.filter((a) => a.enabled).length > 1;

  list.innerHTML = filtered
    .map((mail) => {
      const acc = getAccount(mail.accountId);
      const accColor = acc?.color || "#56CFE1";
      const zettelHue = hueForMail(mail);

      return `
        <article class="mail-row ${mail.unread ? "unread" : "read"}" style="--n:${zettelHue}" data-mail-id="${escapeHtml(mail.id)}" data-account-id="${escapeHtml(mail.accountId)}">
          <div class="mail-top">
            <div class="sender-wrap">
              ${
                mail.unread
                  ? '<span class="unread-dot" aria-label="Ungelesen"></span>'
                  : multiAccount
                    ? `<span class="acc-dot" style="background:${escapeHtml(accColor)}; opacity:0.7;" title="${escapeHtml(acc?.email || "")}"></span>`
                    : ""
              }
              <span class="mail-sender truncate">${escapeHtml(mail.sender)}</span>
              ${mail.unread ? '<span class="unread-pill">NEU</span>' : ""}
            </div>
            <span class="mail-time tabular-nums">${escapeHtml(mail.time)}</span>
          </div>

          <div class="mail-subject-row">
            <span class="mail-subject truncate">${escapeHtml(mail.subject)}</span>
            ${
              mail.hasAttachment
                ? `<svg class="attach-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>`
                : ""
            }
          </div>

          <div class="mail-snippet truncate">${escapeHtml(mail.snippet)}</div>

          <div class="quick-actions">
            <button type="button" class="icon-btn" data-action="toggle-read" title="${mail.unread ? "Als gelesen markieren" : "Als ungelesen markieren"}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
                ${
                  mail.unread
                    ? '<path d="M20 6 9 17l-5-5"></path>'
                    : '<rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-10 6L2 7"></path>'
                }
              </svg>
            </button>
            <button type="button" class="icon-btn ${mail.starred ? "starred" : ""}" data-action="toggle-star" title="${mail.starred ? "Markierung entfernen" : "Mit Stern markieren"}">
              <svg viewBox="0 0 24 24" fill="${mail.starred ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.9">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
              </svg>
            </button>
            <button type="button" class="icon-btn" data-action="archive" title="Archivieren">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
                <rect x="2" y="4" width="20" height="5" rx="1"></rect>
                <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"></path>
                <path d="M10 13h4"></path>
              </svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" title="Löschen">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
                <path d="M3 6h18"></path>
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"></path>
              </svg>
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  list.querySelectorAll(".mail-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        e.stopPropagation();
        runMailAction(actionBtn.dataset.action, row.dataset.mailId, row.dataset.accountId, false);
        return;
      }
      openMailDetail(row.dataset.mailId);
    });
  });
}

async function runMailAction(action, mailId, accountId, returnToInbox = false) {
  try {
    const resp = await sendBg({
      type: "MAIL_ACTION",
      action,
      mailId,
      accountId
    });
    ui.state = resp.state;

    if (action === "archive") {
      if (returnToInbox) switchView("inbox");
      const undoId = resp.undoId || mailId;
      showToast("E-Mail archiviert", async () => {
        const undoResp = await sendBg({
          type: "MAIL_ACTION",
          action: "unarchive",
          mailId: undoId,
          accountId
        });
        ui.state = undoResp.state;
        renderAll();
      });
    } else if (action === "delete") {
      if (returnToInbox) switchView("inbox");
      const undoId = resp.undoId || mailId;
      showToast("In den Papierkorb verschoben", async () => {
        const undoResp = await sendBg({
          type: "MAIL_ACTION",
          action: "undelete",
          mailId: undoId,
          accountId
        });
        ui.state = undoResp.state;
        renderAll();
      });
    } else if (action === "toggle-read") {
      if (returnToInbox) switchView("inbox");
      showToast("Lesestatus aktualisiert");
    }

    renderAll();
    if (ui.activeView === "detail") renderDetail();
  } catch (err) {
    showToast(err.message);
  }
}

async function openMailDetail(mailId) {
  const mail = (ui.state?.mails || []).find((m) => m.id === mailId);
  if (!mail) return;
  ui.selectedMailId = mailId;
  ui.detailViewMode = "text";
  ui.previousRawReply = null;
  ui.replyAttachments = [];
  renderOutgoingAttachmentList("replyAttachmentsList", ui.replyAttachments, removeReplyAttachment);
  $("btnUndoAi").classList.add("hidden");
  $("quickReplyText").value = "";
  $("replyToneSelect").value = ui.state?.settings?.aiTone || "locker";
  updateAiButtonLabel();
  switchView("detail");
  renderDetail();

  if (mail.unread) {
    try {
      const resp = await sendBg({
        type: "MAIL_ACTION",
        action: "mark-read",
        mailId: mail.id,
        accountId: mail.accountId
      });
      ui.state = resp.state;
      renderAll();
      renderDetail();
    } catch {
      // Leseansicht bleibt geöffnet
    }
  }
}

function removeReplyAttachment(index) {
  ui.replyAttachments.splice(index, 1);
  renderOutgoingAttachmentList("replyAttachmentsList", ui.replyAttachments, removeReplyAttachment);
}

function removeComposeAttachment(index) {
  ui.composeAttachments.splice(index, 1);
  renderOutgoingAttachmentList("composeAttachmentsList", ui.composeAttachments, removeComposeAttachment);
}

function renderDetail() {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (!mail) {
    switchView("inbox");
    return;
  }

  const acc = getAccount(mail.accountId);
  const hasHtml = Boolean(mail.bodyHtml && mail.bodyHtml.trim());
  if (!hasHtml) ui.detailViewMode = "text";

  $("detailModeToggle").classList.toggle("hidden", !hasHtml);
  $("btnDetailModeText").setAttribute("aria-pressed", String(ui.detailViewMode === "text"));
  $("btnDetailModeHtml").setAttribute("aria-pressed", String(ui.detailViewMode === "html"));

  const starBtn = $("btnDetailStar");
  starBtn.classList.toggle("starred", Boolean(mail.starred));
  starBtn.querySelector("svg").setAttribute("fill", mail.starred ? "currentColor" : "none");

  $("btnDetailOpenWeb").href = mail.webUrl || "https://mail.google.com/";
  $("replyFromHint").textContent = acc?.displayName
    ? `Über ${acc.displayName} <${acc.email}>`
    : `Über ${acc?.email || ""}`;

  const showSummary = Array.isArray(mail.aiSummary) && mail.aiSummary.length > 0 && !ui.hiddenSummaryMailIds.has(mail.id);
  const summaryHtml = showSummary
    ? `
      <div class="summary-card">
        <div class="summary-head">
          <strong>✨ KI-Zusammenfassung</strong>
          <button id="btnCloseSummary" type="button" class="summary-close" title="Ausblenden">✕</button>
        </div>
        <ul class="summary-list">
          ${mail.aiSummary.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
        </ul>
      </div>
    `
    : "";

  const attachmentsHtml = (mail.attachments || [])
    .map(
      (att, idx) => `
        <button type="button" class="attachment-chip" data-dl-att="${idx}" title="Anhang herunterladen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
          </svg>
          <span class="truncate">${escapeHtml(att.name)}</span>
          <span class="muted tabular-nums">${att.size ? `${formatFileSize(att.size)} ` : ""}↓</span>
        </button>
      `
    )
    .join("");

  const repliesHtml = (mail.replies || [])
    .map(
      (rep) => `
        <div class="reply-card">
          <div class="reply-card-head">
            <strong>Du (${escapeHtml(acc?.email || "")})</strong>
            <span class="muted tabular-nums">${escapeHtml(rep.time)}</span>
          </div>
          <p>${linkifyEscapedText(rep.text)}</p>
          ${
            Array.isArray(rep.attachmentNames) && rep.attachmentNames.length > 0
              ? `<div class="muted" style="margin-top:4px;">📎 ${escapeHtml(rep.attachmentNames.join(", "))}</div>`
              : ""
          }
        </div>
      `
    )
    .join("");

  const bodyContainerHtml =
    ui.detailViewMode === "html" && hasHtml
      ? `<iframe id="detailHtmlFrame" class="detail-html-frame" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="HTML-Ansicht der E-Mail"></iframe>`
      : `<div class="detail-text">${linkifyEscapedText(mail.body || mail.snippet)}</div>`;

  const detailEl = $("detailBody");
  detailEl.innerHTML = `
    <div class="detail-meta">
      <h2 class="detail-subject">${escapeHtml(mail.subject)}</h2>
      <div class="detail-sender-row">
        <div class="truncate">
          <div><strong>${escapeHtml(mail.sender)}</strong></div>
          <div class="muted truncate">${escapeHtml(mail.senderEmail)}</div>
        </div>
        <div class="muted tabular-nums" style="text-align:right; flex:none;">${escapeHtml(mail.time)}</div>
      </div>
    </div>

    ${summaryHtml}
    ${bodyContainerHtml}
    ${
      attachmentsHtml
        ? `<div class="attachments-section"><span class="muted">Anhänge (Klick zum Herunterladen)</span><div class="attachments-row">${attachmentsHtml}</div></div>`
        : ""
    }
    ${repliesHtml ? `<div class="replies-list">${repliesHtml}</div>` : ""}
  `;

  if (ui.detailViewMode === "html" && hasHtml) {
    const frame = $("detailHtmlFrame");
    if (frame) frame.srcdoc = buildSafeHtmlDoc(mail.bodyHtml);
  }

  const closeSumBtn = $("btnCloseSummary");
  if (closeSumBtn) {
    closeSumBtn.addEventListener("click", () => {
      ui.hiddenSummaryMailIds.add(mail.id);
      renderDetail();
    });
  }

  detailEl.querySelectorAll("[data-dl-att]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const att = (mail.attachments || [])[Number(btn.dataset.dlAtt)];
      if (!att) return;
      if (!att.id) {
        showToast("Bitte einmal aktualisieren (↻), um diesen Anhang herunterzuladen.");
        return;
      }
      btn.disabled = true;
      try {
        const resp = await sendBg({
          type: "DOWNLOAD_ATTACHMENT",
          accountId: mail.accountId,
          mailId: mail.id,
          attachmentId: att.id
        });
        triggerBase64Download(resp.dataBase64, att.name, att.mimeType);
        showToast(`${att.name} heruntergeladen`);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function renderComposeAccounts() {
  const select = $("composeFrom");
  const enabled = (ui.state?.accounts || []).filter((a) => a.enabled);
  select.innerHTML = enabled
    .map((acc) => {
      const label = acc.displayName ? `${acc.displayName} <${acc.email}>` : acc.email;
      return `<option value="${escapeHtml(acc.id)}">${escapeHtml(label)}</option>`;
    })
    .join("");

  if (ui.activeAccountId !== "all" && enabled.some((a) => a.id === ui.activeAccountId)) {
    select.value = ui.activeAccountId;
  }
}

function renderQuickSettings() {
  const list = $("settingsAccountList");
  const accounts = ui.state?.accounts || [];

  if (accounts.length === 0) {
    list.innerHTML = `<div class="account-item"><span class="muted">Noch kein Gmail-Konto verbunden</span></div>`;
  } else {
    list.innerHTML = accounts
      .map(
        (acc) => `
          <div class="account-item">
            <div class="account-item-info">
              <span class="acc-dot" style="background:${escapeHtml(acc.color || "#56CFE1")}"></span>
              <span class="account-item-email truncate">${escapeHtml(acc.email)}</span>
            </div>
            <input type="checkbox" data-toggle-acc="${escapeHtml(acc.id)}" ${acc.enabled ? "checked" : ""} />
          </div>
        `
      )
      .join("");

    list.querySelectorAll("[data-toggle-acc]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        try {
          const resp = await sendBg({
            type: "TOGGLE_ACCOUNT",
            accountId: cb.dataset.toggleAcc,
            enabled: cb.checked
          });
          ui.state = resp.state;
          renderAll();
          renderQuickSettings();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  const skin = ui.state?.settings?.skin || "klassisch";
  $("skinSelect").value = skin;
  $("zettelHueSelect").value = String(ui.state?.settings?.zettelHue ?? 195);
  $("zettelHueRow").classList.toggle("hidden", skin !== "zettel");
  $("themeSelect").value = ui.state?.settings?.theme || "system";
  $("pollInterval").value = String(ui.state?.settings?.pollIntervalMinutes || 1);
  $("badgeScope").value = ui.state?.settings?.badgeScope || "all";
  $("soundModeSelect").value = ui.state?.settings?.soundMode || "auto";
}

function renderAll() {
  if (!ui.state) return;
  applyAppearance(ui.state.settings);
  renderHeader();
  renderAccountTabs();
  renderFilterButtons();
  renderMailList();
}

// Event Listeners
$("btnRefresh").addEventListener("click", async () => {
  const icon = $("iconRefresh");
  icon.classList.remove("spin-once");
  void icon.offsetWidth;
  icon.classList.add("spin-once");

  try {
    const resp = await sendBg({ type: "SYNC_NOW" });
    ui.state = resp.state;
    renderAll();
    showToast("Postfächer aktualisiert");
  } catch (err) {
    showToast(err.message);
  }
});

$("btnCompose").addEventListener("click", () => {
  const enabled = (ui.state?.accounts || []).filter((a) => a.enabled);
  if (enabled.length === 0) {
    showToast("Verbinde zuerst ein Gmail-Konto in den Einstellungen.");
    return;
  }
  renderComposeAccounts();
  ui.previousComposeSnapshot = null;
  ui.composeAttachments = [];
  renderOutgoingAttachmentList("composeAttachmentsList", ui.composeAttachments, removeComposeAttachment);
  $("btnComposeUndoAi").classList.add("hidden");
  $("composeToneSelect").value = ui.state?.settings?.aiTone || "locker";
  $("composeStatusHint").textContent = "";
  switchView("compose");
});

$("btnComposeAttach").addEventListener("click", () => $("composeFileInput").click());
$("composeFileInput").addEventListener("change", async (e) => {
  await addFilesToAttachmentList(e.target.files, ui.composeAttachments, () =>
    renderOutgoingAttachmentList("composeAttachmentsList", ui.composeAttachments, removeComposeAttachment)
  );
  e.target.value = "";
});

$("btnComposeCancel").addEventListener("click", () => switchView("inbox"));

$("composeToneSelect").addEventListener("change", async (e) => {
  try {
    const resp = await sendBg({
      type: "UPDATE_SETTINGS",
      settings: { aiTone: e.target.value }
    });
    ui.state = resp.state;
  } catch {
    // Ignorieren
  }
});

$("btnComposeVoice").addEventListener("click", () => {
  toggleVoiceDictation({
    key: "compose",
    button: $("btnComposeVoice"),
    labelEl: $("composeVoiceLabel"),
    textarea: $("composeMessage"),
    hintEl: $("composeStatusHint"),
    getIdleHint: () => ""
  });
});

$("btnComposeAi").addEventListener("click", async () => {
  stopVoiceRecognition();
  if (!ui.state?.settings?.geminiApiKey) {
    showToast(
      "Bitte hinterlege deinen Gemini API-Key in den Einstellungen.",
      () => chrome.runtime.openOptionsPage(),
      "Einstellungen"
    );
    return;
  }

  const subjectInput = $("composeSubject");
  const msgInput = $("composeMessage");
  const rawSubject = subjectInput.value.trim();
  const rawNotes = msgInput.value.trim();

  if (!rawNotes && !rawSubject) {
    showToast("Bitte diktiere oder tippe zuerst kurze Stichworte.");
    return;
  }

  ui.previousComposeSnapshot = {
    subject: subjectInput.value,
    body: msgInput.value
  };

  const btn = $("btnComposeAi");
  btn.disabled = true;
  $("composeAiLabel").textContent = "Formuliert …";
  $("composeStatusHint").textContent = "Gemini erstellt Entwurf …";

  try {
    const resp = await sendBg({
      type: "GENERATE_AI_COMPOSE",
      accountId: $("composeFrom").value,
      to: $("composeTo").value.trim(),
      subject: rawSubject,
      notes: rawNotes,
      tone: $("composeToneSelect").value
    });
    if (!rawSubject && resp.subject) {
      subjectInput.value = resp.subject;
    }
    msgInput.value = resp.body;
    $("btnComposeUndoAi").classList.remove("hidden");
    $("composeStatusHint").textContent = !rawSubject && resp.subject ? "Entwurf inkl. Betreff fertig" : "Entwurf fertig";
    showToast("Nachricht ausformuliert");
  } catch (err) {
    $("composeStatusHint").textContent = "";
    if (err.message === "NO_GEMINI_KEY") {
      showToast(
        "Bitte Gemini API-Key in den Einstellungen hinterlegen.",
        () => chrome.runtime.openOptionsPage(),
        "Einstellungen"
      );
    } else {
      showToast(err.message);
    }
  } finally {
    btn.disabled = false;
    $("composeAiLabel").textContent = "Ausformulieren";
  }
});

$("btnComposeUndoAi").addEventListener("click", () => {
  if (!ui.previousComposeSnapshot) return;
  $("composeSubject").value = ui.previousComposeSnapshot.subject;
  $("composeMessage").value = ui.previousComposeSnapshot.body;
  ui.previousComposeSnapshot = null;
  $("btnComposeUndoAi").classList.add("hidden");
  $("composeStatusHint").textContent = "";
  showToast("Zurück zu deinen Stichworten");
});

$("composeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  stopVoiceRecognition();
  const btn = $("btnSendCompose");
  btn.disabled = true;
  try {
    const resp = await sendBg({
      type: "SEND_MAIL",
      accountId: $("composeFrom").value,
      to: $("composeTo").value.trim(),
      subject: $("composeSubject").value.trim(),
      text: $("composeMessage").value.trim(),
      attachments: ui.composeAttachments
    });
    ui.state = resp.state;
    $("composeForm").reset();
    ui.previousComposeSnapshot = null;
    ui.composeAttachments = [];
    renderOutgoingAttachmentList("composeAttachmentsList", ui.composeAttachments, removeComposeAttachment);
    $("btnComposeUndoAi").classList.add("hidden");
    $("composeStatusHint").textContent = "";
    switchView("inbox");
    renderAll();
    showToast(`E-Mail an ${resp.sentTo} gesendet`);
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$("btnSettings").addEventListener("click", () => {
  if (ui.activeView === "settings") {
    switchView("inbox");
    return;
  }
  renderQuickSettings();
  switchView("settings");
});

$("btnSettingsBack").addEventListener("click", () => switchView("inbox"));
$("btnOpenFullOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());

$("searchInput").addEventListener("input", (e) => {
  ui.searchQuery = e.target.value;
  renderMailList();
});

document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    ui.activeFilter = btn.dataset.filter;
    renderFilterButtons();
    renderMailList();
  });
});

$("btnMarkAllRead").addEventListener("click", async () => {
  try {
    const resp = await sendBg({
      type: "MAIL_ACTION",
      action: "mark-all-read",
      accountId: ui.activeAccountId
    });
    ui.state = resp.state;
    renderAll();
    showToast("Alle sichtbaren E-Mails als gelesen markiert");
  } catch (err) {
    showToast(err.message);
  }
});

// Detail view controls
$("btnDetailBack").addEventListener("click", () => switchView("inbox"));

$("btnDetailModeText").addEventListener("click", () => {
  ui.detailViewMode = "text";
  renderDetail();
});

$("btnDetailModeHtml").addEventListener("click", () => {
  ui.detailViewMode = "html";
  renderDetail();
});

$("btnSummarizeMail").addEventListener("click", async () => {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (!mail) return;

  if (Array.isArray(mail.aiSummary) && mail.aiSummary.length > 0 && ui.hiddenSummaryMailIds.has(mail.id)) {
    ui.hiddenSummaryMailIds.delete(mail.id);
    renderDetail();
    return;
  }

  if (!ui.state?.settings?.geminiApiKey) {
    showToast(
      "Bitte hinterlege deinen Gemini API-Key in den Einstellungen.",
      () => chrome.runtime.openOptionsPage(),
      "Einstellungen"
    );
    return;
  }

  const btn = $("btnSummarizeMail");
  btn.disabled = true;
  $("summarizeLabel").textContent = "Fasst zusammen …";
  try {
    const resp = await sendBg({
      type: "SUMMARIZE_MAIL",
      accountId: mail.accountId,
      mailId: mail.id
    });
    ui.state = resp.state;
    ui.hiddenSummaryMailIds.delete(mail.id);
    renderDetail();
  } catch (err) {
    if (err.message === "NO_GEMINI_KEY") {
      showToast(
        "Bitte Gemini API-Key in den Einstellungen hinterlegen.",
        () => chrome.runtime.openOptionsPage(),
        "Einstellungen"
      );
    } else {
      showToast(err.message);
    }
  } finally {
    btn.disabled = false;
    $("summarizeLabel").textContent = "Zusammenfassen";
  }
});

$("btnReplyAttach").addEventListener("click", () => $("replyFileInput").click());
$("replyFileInput").addEventListener("change", async (e) => {
  await addFilesToAttachmentList(e.target.files, ui.replyAttachments, () =>
    renderOutgoingAttachmentList("replyAttachmentsList", ui.replyAttachments, removeReplyAttachment)
  );
  e.target.value = "";
});

$("btnDetailUnread").addEventListener("click", () => {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (mail) runMailAction("toggle-read", mail.id, mail.accountId, true);
});

$("btnDetailStar").addEventListener("click", () => {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (mail) runMailAction("toggle-star", mail.id, mail.accountId, false);
});

$("btnDetailArchive").addEventListener("click", () => {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (mail) runMailAction("archive", mail.id, mail.accountId, true);
});

$("btnDetailDelete").addEventListener("click", () => {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (mail) runMailAction("delete", mail.id, mail.accountId, true);
});

$("quickReplyText").addEventListener("input", () => {
  updateAiButtonLabel();
});

$("replyToneSelect").addEventListener("change", async (e) => {
  try {
    const resp = await sendBg({
      type: "UPDATE_SETTINGS",
      settings: { aiTone: e.target.value }
    });
    ui.state = resp.state;
  } catch {
    // Ignorieren
  }
});

// Voice-to-Text in Schnellantwort (Web Speech API, de-DE)
$("btnVoiceReply").addEventListener("click", () => {
  toggleVoiceDictation({
    key: "reply",
    button: $("btnVoiceReply"),
    labelEl: $("voiceLabel"),
    textarea: $("quickReplyText"),
    hintEl: $("replyFromHint"),
    getIdleHint: () => {
      const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
      const acc = mail ? getAccount(mail.accountId) : null;
      return `Über ${acc?.email || ""}`;
    },
    onChange: updateAiButtonLabel
  });
});

// Gemini KI-Antwort / Stichworte ausformulieren
$("btnAiDraft").addEventListener("click", async () => {
  stopVoiceRecognition();
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (!mail) return;

  if (!ui.state?.settings?.geminiApiKey) {
    showToast(
      "Bitte hinterlege deinen Gemini API-Key in den Einstellungen.",
      () => chrome.runtime.openOptionsPage(),
      "Einstellungen"
    );
    return;
  }

  const input = $("quickReplyText");
  const rawNotes = input.value.trim();
  ui.previousRawReply = rawNotes;

  const btn = $("btnAiDraft");
  btn.disabled = true;
  $("aiLabel").textContent = "Formuliert …";

  try {
    const resp = await sendBg({
      type: "GENERATE_AI_REPLY",
      accountId: mail.accountId,
      mailId: mail.id,
      notes: rawNotes,
      tone: $("replyToneSelect").value
    });
    input.value = resp.draft;
    $("btnUndoAi").classList.remove("hidden");
    showToast(rawNotes ? "Stichworte ausformuliert" : "KI-Entwurf erstellt");
  } catch (err) {
    if (err.message === "NO_GEMINI_KEY") {
      showToast(
        "Bitte Gemini API-Key in den Einstellungen hinterlegen.",
        () => chrome.runtime.openOptionsPage(),
        "Einstellungen"
      );
    } else {
      showToast(err.message);
    }
  } finally {
    btn.disabled = false;
    updateAiButtonLabel();
  }
});

$("btnUndoAi").addEventListener("click", () => {
  if (ui.previousRawReply !== null) {
    $("quickReplyText").value = ui.previousRawReply;
    ui.previousRawReply = null;
    $("btnUndoAi").classList.add("hidden");
    updateAiButtonLabel();
    showToast("Zurück zu deinen Stichworten");
  }
});

$("quickReplyForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  stopVoiceRecognition();
  const input = $("quickReplyText");
  const text = input.value.trim();
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (!text || !mail) return;

  const btn = $("btnSendReply");
  btn.disabled = true;
  try {
    const resp = await sendBg({
      type: "SEND_REPLY",
      accountId: mail.accountId,
      mailId: mail.id,
      text,
      attachments: ui.replyAttachments
    });
    ui.state = resp.state;
    input.value = "";
    ui.previousRawReply = null;
    ui.replyAttachments = [];
    renderOutgoingAttachmentList("replyAttachmentsList", ui.replyAttachments, removeReplyAttachment);
    $("btnUndoAi").classList.add("hidden");
    updateAiButtonLabel();
    renderDetail();
    showToast("Antwort gesendet");
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// Quick Settings controls
$("skinSelect").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { skin: e.target.value }
  });
  ui.state = resp.state;
  applyAppearance(ui.state.settings);
  $("zettelHueRow").classList.toggle("hidden", e.target.value !== "zettel");
  showToast("Skin gespeichert");
});

$("zettelHueSelect").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { zettelHue: Number(e.target.value) }
  });
  ui.state = resp.state;
  applyAppearance(ui.state.settings);
  showToast("Zettel-Farbe gespeichert");
});

$("themeSelect").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { theme: e.target.value }
  });
  ui.state = resp.state;
  applyAppearance(ui.state.settings);
  showToast("Farbmodus gespeichert");
});

$("pollInterval").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { pollIntervalMinutes: Number(e.target.value) }
  });
  ui.state = resp.state;
  showToast("Abruf-Intervall gespeichert");
});

$("badgeScope").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { badgeScope: e.target.value }
  });
  ui.state = resp.state;
  showToast("Badge-Einstellung gespeichert");
});

$("soundModeSelect").addEventListener("change", async (e) => {
  const mode = e.target.value;
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { soundMode: mode }
  });
  ui.state = resp.state;
  const soundId = resolveSoundId(mode, ui.state.settings?.skin);
  if (soundId) {
    playNotificationSound(soundId, ui.state.settings?.soundVolume ?? 0.65);
  }
  showToast(mode === "off" ? "Eingangs-Ton deaktiviert" : "Eingangs-Ton gespeichert");
});

$("btnTestSoundPopup").addEventListener("click", () => {
  const settings = ui.state?.settings || {};
  const soundId = resolveSoundId(settings.soundMode || "auto", settings.skin || "klassisch");
  if (!soundId) {
    showToast("Eingangs-Ton ist aktuell auf „Aus“ gestellt.");
    return;
  }
  playNotificationSound(soundId, settings.soundVolume ?? 0.65);
});

$("toastUndoBtn").addEventListener("click", async () => {
  const fn = ui.lastUndo;
  const label = $("toastUndoBtn").textContent;
  ui.lastUndo = null;
  $("toastBar").classList.add("hidden");
  if (typeof fn === "function") {
    try {
      await fn();
      if (label === "Rückgängig") {
        showToast("Aktion rückgängig gemacht");
      }
    } catch (err) {
      showToast(err.message);
    }
  }
});

// Initial load
(async function init() {
  try {
    const resp = await sendBg({ type: "GET_STATE" });
    ui.state = resp.state;
    ui.activeAccountId = ui.state.settings?.activeAccountId || "all";
    renderAll();
  } catch (err) {
    showToast(err.message);
  }
})();
