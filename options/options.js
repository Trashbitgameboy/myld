/**
 * Myld – Options Page Controller
 */

import { getAccounts, getSettings } from "../lib/storage.js";
import { getRedirectUri } from "../lib/oauth.js";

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

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

let statusTimer = null;
function showStatus(text, type = "success") {
  const banner = $("statusBanner");
  banner.textContent = text;
  banner.className = `status-banner ${type}`;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    banner.classList.add("hidden");
  }, 5000);
}

async function renderPage() {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  applyTheme(settings.theme);

  $("redirectUriInput").value = getRedirectUri();
  $("googleClientId").value = settings.googleClientId || "";
  $("googleClientSecret").value = settings.googleClientSecret || "";
  $("microsoftClientId").value = settings.microsoftClientId || "";
  $("microsoftTenantId").value = settings.microsoftTenantId || "common";

  $("pollInterval").value = String(settings.pollIntervalMinutes || 1);
  $("badgeScope").value = settings.badgeScope || "all";
  $("themeSelect").value = settings.theme || "system";
  $("demoModeCheckbox").checked = Boolean(settings.demoMode);

  const list = $("realAccountsList");
  if (accounts.length === 0) {
    list.innerHTML = `
      <div class="account-row">
        <span class="muted">Noch keine echten Konten verbunden. Trage oben eine Google- oder Microsoft-Client-ID ein und klicke auf „+ Gmail verbinden“ oder „+ Outlook verbinden“.</span>
      </div>
    `;
    return;
  }

  list.innerHTML = accounts
    .map(
      (acc) => `
        <div class="account-row">
          <div class="account-left">
            <span class="provider-dot ${acc.provider}"></span>
            <div>
              <div><strong>${escapeHtml(acc.email)}</strong></div>
              <div class="muted">${acc.provider === "gmail" ? "Gmail API (OAuth2)" : "Microsoft Graph API (OAuth2)"}</div>
              ${acc.authError ? `<div class="account-error">${escapeHtml(acc.authError)}</div>` : ""}
            </div>
          </div>
          <div class="account-controls">
            <label style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;">
              <input type="checkbox" data-toggle-real="${escapeHtml(acc.id)}" ${acc.enabled ? "checked" : ""} />
              <span>${acc.enabled ? "Aktiv" : "Pausiert"}</span>
            </label>
            <button type="button" class="danger-btn" data-remove-real="${escapeHtml(acc.id)}">Entfernen</button>
          </div>
        </div>
      `
    )
    .join("");

  list.querySelectorAll("[data-toggle-real]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      try {
        await sendBg({
          type: "TOGGLE_ACCOUNT",
          accountId: cb.dataset.toggleReal,
          enabled: cb.checked
        });
        await renderPage();
      } catch (err) {
        showStatus(err.message, "error");
      }
    });
  });

  list.querySelectorAll("[data-remove-real]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await sendBg({
          type: "REMOVE_ACCOUNT",
          accountId: btn.dataset.removeReal
        });
        await renderPage();
        showStatus("Konto wurde entfernt.");
      } catch (err) {
        showStatus(err.message, "error");
      }
    });
  });
}

// Event Listeners
$("btnCopyRedirect").addEventListener("click", async () => {
  const value = $("redirectUriInput").value;
  try {
    await navigator.clipboard.writeText(value);
    showStatus("Redirect-URI in die Zwischenablage kopiert.");
  } catch {
    $("redirectUriInput").select();
    document.execCommand("copy");
    showStatus("Redirect-URI kopiert.");
  }
});

$("credentialsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await sendBg({
      type: "UPDATE_SETTINGS",
      settings: {
        googleClientId: $("googleClientId").value.trim(),
        googleClientSecret: $("googleClientSecret").value.trim(),
        microsoftClientId: $("microsoftClientId").value.trim(),
        microsoftTenantId: $("microsoftTenantId").value.trim() || "common"
      }
    });
    showStatus("API-Zugangsdaten gespeichert.");
  } catch (err) {
    showStatus(err.message, "error");
  }
});

async function connectProvider(provider, button) {
  button.disabled = true;
  try {
    // Vorher aktuelle Formularwerte sicherheitshalber speichern
    await sendBg({
      type: "UPDATE_SETTINGS",
      settings: {
        googleClientId: $("googleClientId").value.trim(),
        googleClientSecret: $("googleClientSecret").value.trim(),
        microsoftClientId: $("microsoftClientId").value.trim(),
        microsoftTenantId: $("microsoftTenantId").value.trim() || "common"
      }
    });

    const resp = await sendBg({ type: "CONNECT_ACCOUNT", provider });
    await renderPage();
    showStatus(`${resp.account.email} erfolgreich verbunden!`);
  } catch (err) {
    showStatus(err.message, "error");
  } finally {
    button.disabled = false;
  }
}

$("btnConnectGmail").addEventListener("click", (e) => connectProvider("gmail", e.currentTarget));
$("btnConnectOutlook").addEventListener("click", (e) => connectProvider("outlook", e.currentTarget));

$("pollInterval").addEventListener("change", async (e) => {
  await sendBg({ type: "UPDATE_SETTINGS", settings: { pollIntervalMinutes: Number(e.target.value) } });
  showStatus("Abruf-Intervall aktualisiert.");
});

$("badgeScope").addEventListener("change", async (e) => {
  await sendBg({ type: "UPDATE_SETTINGS", settings: { badgeScope: e.target.value } });
  showStatus("Badge-Einstellung aktualisiert.");
});

$("themeSelect").addEventListener("change", async (e) => {
  await sendBg({ type: "UPDATE_SETTINGS", settings: { theme: e.target.value } });
  applyTheme(e.target.value);
  showStatus("Design aktualisiert.");
});

$("demoModeCheckbox").addEventListener("change", async (e) => {
  await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { demoMode: e.target.checked, activeAccountId: "all" }
  });
  showStatus(e.target.checked ? "Demo-Modus aktiviert." : "Demo-Modus deaktiviert.");
});

$("btnResetDemo").addEventListener("click", async () => {
  await sendBg({ type: "RESET_DEMO" });
  showStatus("Demo-Postfächer auf Anfangszustand zurückgesetzt.");
});

renderPage();
