/**
 * Myld – Popup Controller
 */

const ui = {
  state: null,
  activeView: "inbox", // inbox | detail | compose | settings
  activeAccountId: "all",
  activeFilter: "all", // all | unread | starred
  searchQuery: "",
  selectedMailId: null,
  lastUndo: null,
  toastTimer: null
};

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

function getAccount(accountId) {
  return ui.state?.accounts?.find((a) => a.id === accountId) || null;
}

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

function showToast(message, undoFn = null) {
  const bar = $("toastBar");
  const msg = $("toastMessage");
  const undoBtn = $("toastUndoBtn");

  msg.textContent = message;
  ui.lastUndo = undoFn;
  undoBtn.classList.toggle("hidden", !undoFn);
  bar.classList.remove("hidden");

  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    bar.classList.add("hidden");
    ui.lastUndo = null;
  }, 4500);
}

function switchView(viewName) {
  ui.activeView = viewName;
  $("viewInbox").classList.toggle("hidden", viewName !== "inbox");
  $("viewDetail").classList.toggle("hidden", viewName !== "detail");
  $("viewCompose").classList.toggle("hidden", viewName !== "compose");
  $("viewSettings").classList.toggle("hidden", viewName !== "settings");
}

function getTotalUnread() {
  const map = ui.state?.unreadByAccount || {};
  return Object.values(map).reduce((sum, n) => sum + Number(n || 0), 0);
}

function formatSyncTime(ts) {
  if (!ts) return "Noch nicht synchronisiert";
  const d = new Date(ts);
  return `Synchronisiert · ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr`;
}

function renderHeaderAndBanner() {
  const totalUnread = getTotalUnread();
  $("headerUnreadText").textContent = `${totalUnread} ungelesen`;
  $("demoBanner").classList.toggle("hidden", !ui.state?.isDemo);
  $("syncStatus").textContent = formatSyncTime(ui.state?.lastSync);

  // Zeige eventuelle Auth-Fehler bei echten Konten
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
      provider: null,
      email: "Alle verbundenen Postfächer",
      unread: getTotalUnread()
    },
    ...enabledAccounts.map((acc) => ({
      id: acc.id,
      label: acc.label || acc.email,
      provider: acc.provider,
      email: acc.email,
      unread: Number(ui.state.unreadByAccount?.[acc.id] || 0)
    }))
  ];

  container.innerHTML = tabs
    .map((tab) => {
      const active = ui.activeAccountId === tab.id ? "active" : "";
      const dot = tab.provider ? `<span class="provider-dot ${tab.provider}"></span>` : "";
      const badge = tab.unread > 0 ? `<span class="tab-count tabular-nums">${tab.unread}</span>` : "";
      return `
        <button
          type="button"
          role="tab"
          aria-selected="${Boolean(active)}"
          class="account-tab ${active}"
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
      renderAccountTabs();
      renderMailList();
      try {
        await sendBg({
          type: "UPDATE_SETTINGS",
          settings: { activeAccountId: ui.activeAccountId }
        });
      } catch {
        // Ignorieren, falls Badge-Update fehlschlägt
      }
    });
  });
}

function renderFilterButtons() {
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === ui.activeFilter);
  });
}

function renderMailList() {
  const list = $("mailList");
  const mails = ui.state?.mails || [];
  const accounts = ui.state?.accounts || [];

  if (!ui.state?.isDemo && accounts.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="2" y="4" width="20" height="16" rx="2.5"></rect>
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
        </svg>
        <p class="empty-title">Noch kein Konto verbunden</p>
        <p>Öffne die Einstellungen, um Gmail- oder Outlook-Konten per OAuth2 zu verbinden oder den Demo-Modus zu aktivieren.</p>
      </div>
    `;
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
    list.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
        </svg>
        <p class="empty-title">Alles erledigt</p>
        <p>Keine E-Mails für den aktuellen Filter vorhanden.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = filtered
    .map((mail) => {
      const acc = getAccount(mail.accountId);
      const provider = acc?.provider || mail.provider || "gmail";
      const initials = (mail.sender || "?")
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0] || "")
        .join("")
        .toUpperCase();

      return `
        <article class="mail-row ${mail.unread ? "unread" : ""}" data-mail-id="${escapeHtml(mail.id)}" data-account-id="${escapeHtml(mail.accountId)}">
          <div class="avatar-wrap">
            <div class="avatar">${escapeHtml(initials)}</div>
            <span class="avatar-provider ${provider}" title="${provider === "gmail" ? "Gmail" : "Outlook"}: ${escapeHtml(acc?.email || "")}"></span>
          </div>

          <div class="mail-content">
            <div class="mail-top">
              <div class="sender-wrap">
                ${mail.unread ? '<span class="unread-dot" aria-label="Ungelesen"></span>' : ""}
                <span class="mail-sender truncate">${escapeHtml(mail.sender)}</span>
              </div>
              <span class="mail-time tabular-nums">${escapeHtml(mail.time)}</span>
            </div>

            <div class="mail-subject-row">
              <span class="mail-subject truncate">${escapeHtml(mail.subject)}</span>
              ${
                mail.hasAttachment
                  ? `<svg class="attach-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>`
                  : ""
              }
            </div>

            <div class="mail-snippet truncate">${escapeHtml(mail.snippet)}</div>
          </div>

          <div class="quick-actions">
            <button type="button" class="icon-btn" data-action="toggle-read" title="${mail.unread ? "Als gelesen markieren" : "Als ungelesen markieren"}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                ${
                  mail.unread
                    ? '<path d="M20 6 9 17l-5-5"></path>'
                    : '<rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 7-10 6L2 7"></path>'
                }
              </svg>
            </button>
            <button type="button" class="icon-btn ${mail.starred ? "starred" : ""}" data-action="toggle-star" title="${mail.starred ? "Markierung entfernen" : "Mit Stern markieren"}">
              <svg viewBox="0 0 24 24" fill="${mail.starred ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
              </svg>
            </button>
            <button type="button" class="icon-btn" data-action="archive" title="Archivieren">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="2" y="4" width="20" height="5" rx="1"></rect>
                <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"></path>
                <path d="M10 13h4"></path>
              </svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" title="Löschen">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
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
      // Leseansicht bleibt dennoch geöffnet
    }
  }
}

function renderDetail() {
  const mail = (ui.state?.mails || []).find((m) => m.id === ui.selectedMailId);
  if (!mail) {
    switchView("inbox");
    return;
  }

  const acc = getAccount(mail.accountId);
  const provider = acc?.provider || mail.provider || "gmail";

  const starBtn = $("btnDetailStar");
  starBtn.classList.toggle("starred", Boolean(mail.starred));
  starBtn.querySelector("svg").setAttribute("fill", mail.starred ? "currentColor" : "none");

  const webLink = $("btnDetailOpenWeb");
  webLink.href = mail.webUrl || (provider === "gmail" ? "https://mail.google.com/" : "https://outlook.live.com/");

  $("replyFromHint").textContent = `Antworten über ${acc?.email || ""}`;

  const attachmentsHtml = (mail.attachments || [])
    .map(
      (att) => `
        <div class="attachment-chip">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
          </svg>
          <span>${escapeHtml(att.name)}</span>
        </div>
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
          <p>${escapeHtml(rep.text)}</p>
        </div>
      `
    )
    .join("");

  $("detailBody").innerHTML = `
    <div class="detail-meta">
      <h2 class="detail-subject">${escapeHtml(mail.subject)}</h2>
      <div class="detail-sender-row">
        <div class="truncate">
          <div><strong>${escapeHtml(mail.sender)}</strong></div>
          <div class="muted truncate">${escapeHtml(mail.senderEmail)}</div>
        </div>
        <div style="text-align:right; flex-shrink:0;">
          <div class="muted tabular-nums">${escapeHtml(mail.time)}</div>
          <div class="detail-provider-tag">
            <span class="provider-dot ${provider}"></span>
            <span>${provider === "gmail" ? "Gmail" : "Outlook"}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="detail-text">${escapeHtml(mail.body || mail.snippet)}</div>
    ${attachmentsHtml ? `<div>${attachmentsHtml}</div>` : ""}
    ${repliesHtml ? `<div class="replies-list">${repliesHtml}</div>` : ""}
  `;
}

function renderComposeAccounts() {
  const select = $("composeFrom");
  const enabled = (ui.state?.accounts || []).filter((a) => a.enabled);
  select.innerHTML = enabled
    .map(
      (acc) =>
        `<option value="${escapeHtml(acc.id)}">${acc.provider === "gmail" ? "Gmail" : "Outlook"} · ${escapeHtml(acc.email)}</option>`
    )
    .join("");

  if (ui.activeAccountId !== "all" && enabled.some((a) => a.id === ui.activeAccountId)) {
    select.value = ui.activeAccountId;
  }
}

function renderQuickSettings() {
  const list = $("settingsAccountList");
  const accounts = ui.state?.accounts || [];

  if (accounts.length === 0) {
    list.innerHTML = `<div class="account-item"><span class="muted">Keine Konten vorhanden</span></div>`;
  } else {
    list.innerHTML = accounts
      .map(
        (acc) => `
          <div class="account-item">
            <div class="account-item-info">
              <span class="provider-dot ${acc.provider}"></span>
              <div class="truncate">
                <div class="account-item-email truncate">${escapeHtml(acc.email)}</div>
                <div class="account-item-provider">${acc.provider === "gmail" ? "Gmail API" : "Microsoft Graph"}${acc.isDemo ? " · Demo" : ""}</div>
              </div>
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

  $("pollInterval").value = String(ui.state?.settings?.pollIntervalMinutes || 1);
  $("badgeScope").value = ui.state?.settings?.badgeScope || "all";
  $("toggleDemoMode").checked = Boolean(ui.state?.settings?.demoMode);
}

function renderAll() {
  if (!ui.state) return;
  applyTheme(ui.state.settings?.theme);
  renderHeaderAndBanner();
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
    showToast("Bitte verbinde zuerst ein aktives Konto.");
    return;
  }
  renderComposeAccounts();
  switchView("compose");
});

$("btnComposeCancel").addEventListener("click", () => switchView("inbox"));

$("composeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("btnSendCompose");
  btn.disabled = true;
  try {
    const resp = await sendBg({
      type: "SEND_MAIL",
      accountId: $("composeFrom").value,
      to: $("composeTo").value.trim(),
      subject: $("composeSubject").value.trim(),
      text: $("composeMessage").value.trim()
    });
    ui.state = resp.state;
    $("composeForm").reset();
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
  renderQuickSettings();
  switchView("settings");
});

$("btnSettingsBack").addEventListener("click", () => switchView("inbox"));

$("btnOpenFullOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("btnOpenOptionsFromBanner").addEventListener("click", () => chrome.runtime.openOptionsPage());

$("btnDemoReceive").addEventListener("click", async () => {
  try {
    const resp = await sendBg({ type: "SIMULATE_DEMO_MAIL" });
    ui.state = resp.state;
    renderAll();
    showToast(`Neue E-Mail von ${resp.newMail.sender}`);
  } catch (err) {
    showToast(err.message);
  }
});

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

$("quickReplyForm").addEventListener("submit", async (e) => {
  e.preventDefault();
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
      text
    });
    ui.state = resp.state;
    input.value = "";
    renderDetail();
    showToast("Antwort gesendet");
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// Quick Settings controls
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

$("toggleDemoMode").addEventListener("change", async (e) => {
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { demoMode: e.target.checked, activeAccountId: "all" }
  });
  ui.state = resp.state;
  ui.activeAccountId = "all";
  renderAll();
  renderQuickSettings();
  showToast(e.target.checked ? "Demo-Modus aktiviert" : "Echtbetrieb aktiviert");
});

$("toastUndoBtn").addEventListener("click", async () => {
  const fn = ui.lastUndo;
  ui.lastUndo = null;
  $("toastBar").classList.add("hidden");
  if (typeof fn === "function") {
    try {
      await fn();
      showToast("Aktion rückgängig gemacht");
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
