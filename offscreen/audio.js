/**
 * Myld – Offscreen Audio Player für Benachrichtigungstöne im Hintergrund (MV3)
 */

import { playNotificationSound } from "../lib/sounds.js";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "OFFSCREEN_PLAY_SOUND") return false;

  playNotificationSound(message.soundId, message.volume)
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || "Audio-Fehler" }));

  return true;
});
