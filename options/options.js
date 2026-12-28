/**
 * Myld – Options Page Controller (Gmail Multi-Account, TabZettel/Tachyon Skins)
 */

import { getAccounts, getSettings } from "../lib/storage.js";
import { getRedirectUri } from "../lib/oauth.js";
import { SOUND_CATALOG, playNotificationSound, resolveSoundId } from "../lib/sounds.js";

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

const ZETTEL_HUES = [
  [195, "Türkis"],
  [150, "Grün"],
  [110, "Oliv"],
  [75, "Gelb"],
  [45, "Orange"],
  [20, "Rot"],
  [330, "Rosa"],
  [300, "Violett"],
  [255, "Blau"]
];

function applyAppearance(settings) {
  const skin = settings?.skin || "klassisch";
  const hue = Number(settings?.zettelHue ?? 195);
  document.documentElement.setAttribute("data-skin", skin);
  document.documentElement.style.setProperty("--h", String(hue));

  const theme = settings?.theme || "system";
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }

  document.querySelectorAll("[data-skin-opt]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.skinOpt === skin));
  });

  document.querySelectorAll("[data-theme-opt]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.themeOpt === theme));
  });

  const hueBox = $("zettelHueBox");
  hueBox.classList.toggle("hidden", skin !== "zettel");
  const swatches = $("zettelSwatches");
  swatches.innerHTML = ZETTEL_HUES.map(
    ([val, name]) => `
      <button type="button" class="swatch-btn" data-hue-opt="${val}" aria-pressed="${val === hue}">
        <span class="swatch-dot" style="background:light-dark(oklch(0.78 0.13 ${val}), oklch(0.62 0.11 ${val}))"></span>
        <span>${name}</span>
      </button>
    `
  ).join("");

  swatches.querySelectorAll("[data-hue-opt]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const resp = await sendBg({
        type: "UPDATE_SETTINGS",
        settings: { zettelHue: Number(btn.dataset.hueOpt) }
      });
      applyAppearance(resp.settings);
      showStatus("Zettel-Farbe gespeichert.");
    });
  });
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

const PRESET_GEMINI_MODELS = [
  { id: "gemini-flash-latest", label: "gemini-flash-latest (immer aktuelles Flash)" },
  { id: "gemini-flash-lite-latest", label: "gemini-flash-lite-latest (schnell & sparsam)" },
  { id: "gemini-3-flash-preview", label: "gemini-3-flash-preview" }
];

function populateModelSelect(selectedModel, extraModels = []) {
  const select = $("geminiModelSelect");
  if (!select) return;

  const seen = new Set();
  const options = [];

  for (const m of PRESET_GEMINI_MODELS) {
    seen.add(m.id);
    options.push(m);
  }
  for (const m of extraModels) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      options.push({ id: m.id, label: m.id });
    }
  }
  if (selectedModel && !seen.has(selectedModel)) {
    options.unshift({ id: selectedModel, label: selectedModel });
  }

  select.innerHTML = options
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`)
    .join("");
  select.value = selectedModel || "gemini-flash-latest";
}

async function renderPage() {
  const [settings, accounts] = await Promise.all([getSettings(), getAccounts()]);
  applyAppearance(settings);

  $("redirectUriInput").value = getRedirectUri();
  $("googleClientId").value = settings.googleClientId || "";
  $("googleClientSecret").value = settings.googleClientSecret || "";
  $("geminiApiKey").value = settings.geminiApiKey || "";
  populateModelSelect(settings.geminiModel || "gemini-flash-latest");
  $("aiToneSelect").value = settings.aiTone || "locker";
  $("pollInterval").value = String(settings.pollIntervalMinutes || 1);
  $("badgeScope").value = settings.badgeScope || "all";
  renderSoundSettings(settings);
  updateMicStatus();

  const list = $("realAccountsList");
  if (accounts.length === 0) {
    list.innerHTML = `
      <div class="account-row">
        <span class="muted">Noch kein Gmail-Konto verbunden. Trage oben deine Google Client-ID ein und klicke auf „+ Gmail verbinden“.</span>
      </div>
    `;
    return;
  }

  list.innerHTML = accounts
    .map(
      (acc) => `
        <div class="account-row">
          <div class="account-left">
            <span class="acc-dot" style="background:${escapeHtml(acc.color || "#56CFE1")}"></span>
            <div>
              <div><strong>${escapeHtml(acc.email)}</strong></div>
              <div class="muted">Gmail API (OAuth2)</div>
              <div class="account-name-row">
                <input
                  type="text"
                  class="account-name-input"
                  data-name-input="${escapeHtml(acc.id)}"
                  value="${escapeHtml(acc.displayName || "")}"
                  placeholder="Absendername (z. B. Marius Schmidt)"
                  aria-label="Absendername für ${escapeHtml(acc.email)}"
                />
              </div>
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

  list.querySelectorAll("[data-name-input]").forEach((inp) => {
    inp.addEventListener("change", async () => {
      try {
        await sendBg({
          type: "UPDATE_ACCOUNT",
          accountId: inp.dataset.nameInput,
          displayName: inp.value
        });
        showStatus("Absendername gespeichert.");
      } catch (err) {
        showStatus(err.message, "error");
      }
    });
  });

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

// Skin & Theme buttons
document.querySelectorAll("[data-skin-opt]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const resp = await sendBg({
      type: "UPDATE_SETTINGS",
      settings: { skin: btn.dataset.skinOpt }
    });
    applyAppearance(resp.settings);
    showStatus("Skin gespeichert.");
  });
});

document.querySelectorAll("[data-theme-opt]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const resp = await sendBg({
      type: "UPDATE_SETTINGS",
      settings: { theme: btn.dataset.themeOpt }
    });
    applyAppearance(resp.settings);
    showStatus("Farbmodus gespeichert.");
  });
});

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
        googleClientSecret: $("googleClientSecret").value.trim()
      }
    });
    showStatus("Google API-Daten gespeichert.");
  } catch (err) {
    showStatus(err.message, "error");
  }
});

$("btnConnectGmail").addEventListener("click", async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  try {
    await sendBg({
      type: "UPDATE_SETTINGS",
      settings: {
        googleClientId: $("googleClientId").value.trim(),
        googleClientSecret: $("googleClientSecret").value.trim()
      }
    });

    const resp = await sendBg({ type: "CONNECT_ACCOUNT" });
    await renderPage();
    showStatus(`${resp.account.email} erfolgreich verbunden!`);
  } catch (err) {
    showStatus(err.message, "error");
  } finally {
    button.disabled = false;
  }
});

async function updateMicStatus() {
  const statusEl = $("micStatusText");
  const btn = $("btnGrantMic");
  if (!statusEl || !btn) return;

  try {
    const res = await navigator.permissions.query({ name: "microphone" });
    if (res.state === "granted") {
      statusEl.textContent = "Freigegeben – Diktieren im Myld-Popup ist einsatzbereit.";
      btn.textContent = "✓ Mikrofon aktiv";
    } else if (res.state === "denied") {
      statusEl.textContent = "Blockiert – bitte Mikrofon in den Browser-Website-Einstellungen für Myld erlauben.";
      btn.textContent = "🎙 Erneut prüfen";
    } else {
      statusEl.textContent = "Noch nicht freigegeben – einmal klicken, um Diktieren im Popup zu erlauben.";
      btn.textContent = "🎙 Mikrofon freigeben";
    }
  } catch {
    statusEl.textContent = "Klicke auf „Mikrofon freigeben“, um Voice-to-Text im Popup zu aktivieren.";
  }
}

$("aiForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await sendBg({
      type: "UPDATE_SETTINGS",
      settings: {
        geminiApiKey: $("geminiApiKey").value.trim(),
        geminiModel: $("geminiModelSelect").value,
        aiTone: $("aiToneSelect").value
      }
    });
    showStatus("KI-Einstellungen gespeichert.");
  } catch (err) {
    showStatus(err.message, "error");
  }
});

$("btnLoadModels").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const apiKey = $("geminiApiKey").value.trim();
  if (!apiKey) {
    showStatus("Bitte trage zuerst deinen Gemini API-Key ein.", "error");
    return;
  }

  btn.disabled = true;
  $("modelStatusHint").textContent = "Lade verfügbare Modelle von Google …";
  try {
    const resp = await sendBg({ type: "LIST_GEMINI_MODELS", apiKey });
    const currentVal = $("geminiModelSelect").value;
    populateModelSelect(currentVal, resp.models || []);
    $("modelStatusHint").textContent = `${resp.models.length} verfügbare Gemini-Modelle geladen.`;
    showStatus("Verfügbare Gemini-Modelle geladen.");
  } catch (err) {
    $("modelStatusHint").textContent = "Modelle konnten nicht geladen werden.";
    showStatus(err.message, "error");
  } finally {
    btn.disabled = false;
  }
});

$("btnGrantMic").addEventListener("click", async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    await updateMicStatus();
    showStatus("Mikrofon erfolgreich für Myld freigegeben!");
  } catch {
    await updateMicStatus();
    showStatus("Mikrofonzugriff wurde nicht erteilt.", "error");
  }
});

function renderSoundSettings(settings) {
  const mode = settings?.soundMode || "auto";
  const volPct = Math.round(Number(settings?.soundVolume ?? 0.65) * 100);

  document.querySelectorAll("[data-sound-mode]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.soundMode === mode));
  });

  const slider = $("soundVolumeSlider");
  const label = $("soundVolumeLabel");
  if (slider) slider.value = String(volPct);
  if (label) label.textContent = `${volPct} %`;

  const grid = $("soundGrid");
  if (!grid) return;

  grid.innerHTML = SOUND_CATALOG.map(
    (s) => `
      <button type="button" class="skin-btn" data-sound-pick="${escapeHtml(s.id)}" aria-pressed="${mode === s.id}">
        <b>${escapeHtml(s.name)}</b>
        <small>${escapeHtml(s.hint)} · ${escapeHtml(s.desc)}</small>
      </button>
    `
  ).join("");

  grid.querySelectorAll("[data-sound-pick]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const chosen = btn.dataset.soundPick;
      const resp = await sendBg({
        type: "UPDATE_SETTINGS",
        settings: { soundMode: chosen }
      });
      renderSoundSettings(resp.settings);
      playNotificationSound(chosen, resp.settings.soundVolume ?? 0.65);
      showStatus("Benachrichtigungston gespeichert.");
    });
  });
}

document.querySelectorAll("[data-sound-mode]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const mode = btn.dataset.soundMode;
    const resp = await sendBg({
      type: "UPDATE_SETTINGS",
      settings: { soundMode: mode }
    });
    renderSoundSettings(resp.settings);
    const soundId = resolveSoundId(mode, resp.settings.skin);
    if (soundId) {
      playNotificationSound(soundId, resp.settings.soundVolume ?? 0.65);
    }
    showStatus(mode === "off" ? "Benachrichtigungston ausgeschaltet." : "Sound automatisch passend zum Skin aktiviert.");
  });
});

$("soundVolumeSlider").addEventListener("input", (e) => {
  $("soundVolumeLabel").textContent = `${e.target.value} %`;
});

$("soundVolumeSlider").addEventListener("change", async (e) => {
  const volume = Number(e.target.value) / 100;
  const resp = await sendBg({
    type: "UPDATE_SETTINGS",
    settings: { soundVolume: volume }
  });
  const soundId = resolveSoundId(resp.settings.soundMode, resp.settings.skin);
  if (soundId) {
    playNotificationSound(soundId, volume);
  }
  showStatus("Lautstärke gespeichert.");
});

$("btnTestSound").addEventListener("click", async () => {
  const settings = await getSettings();
  const soundId = resolveSoundId(settings.soundMode, settings.skin);
  if (!soundId) {
    showStatus("Ton ist aktuell auf „Aus“ gestellt.", "error");
    return;
  }
  playNotificationSound(soundId, settings.soundVolume ?? 0.65);
});

$("pollInterval").addEventListener("change", async (e) => {
  await sendBg({ type: "UPDATE_SETTINGS", settings: { pollIntervalMinutes: Number(e.target.value) } });
  showStatus("Abruf-Intervall aktualisiert.");
});

$("badgeScope").addEventListener("change", async (e) => {
  await sendBg({ type: "UPDATE_SETTINGS", settings: { badgeScope: e.target.value } });
  showStatus("Badge-Einstellung aktualisiert.");
});

renderPage();
