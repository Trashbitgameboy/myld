/**
 * Myld – Lokaler Demo-Provider mit realistischen Gmail-Beispieldaten (Multi-Account).
 * Ermöglicht das sofortige Testen direkt nach dem Laden der Erweiterung (auch vor OAuth2-Setup).
 */

import { getDemoState, saveDemoState } from "./storage.js";

function createInitialDemoState() {
  const now = Date.now();
  return {
    version: 2,
    accounts: [
      {
        id: "demo-gmail-1",
        provider: "gmail",
        label: "Privat",
        email: "marius.privat@gmail.com",
        color: "#EA4335",
        enabled: true,
        isDemo: true
      },
      {
        id: "demo-gmail-2",
        provider: "gmail",
        label: "Projekt",
        email: "team@devstudio-mail.de",
        color: "#F59E0B",
        enabled: true,
        isDemo: true
      }
    ],
    mails: [
      {
        id: "demo-m-1",
        threadId: "demo-t-1",
        accountId: "demo-gmail-1",
        provider: "gmail",
        sender: "Laura Weber",
        senderEmail: "laura.weber@designwerk.de",
        subject: "Entwürfe für die neue Startseite sind fertig",
        snippet: "Hallo Marius, ich habe die aktualisierten Layouts hochgeladen. Sag mir kurz Bescheid, welche Farbvariante dir besser gefällt.",
        body: "Hallo Marius,\n\nich habe die aktualisierten Layouts soeben hochgeladen. Besonders die Variante mit dem hellen Raster wirkt sehr aufgeräumt.\n\nSag mir gerne kurz Bescheid, welche Richtung wir für den nächsten Sprint fixieren sollen.\n\nViele Grüße\nLaura",
        timestamp: now - 12 * 60 * 1000,
        time: "Gerade eben",
        unread: true,
        starred: true,
        archived: false,
        deleted: false,
        hasAttachment: true,
        attachments: [{ name: "Startseite_Entwurf_v2.pdf", size: 1468006 }],
        webUrl: "https://mail.google.com/",
        replies: []
      },
      {
        id: "demo-m-2",
        threadId: "demo-t-2",
        accountId: "demo-gmail-2",
        provider: "gmail",
        sender: "GitHub Notifications",
        senderEmail: "notifications@github.com",
        subject: "[myld] Pull Request #12: Gmail OAuth2 PKCE Helper",
        snippet: "Review requested: Token-Refresh im Service Worker läuft jetzt ohne Popup-Unterbrechung durch.",
        body: "Neue Aktivität im Repository myld:\n\nPR #12 wurde aktualisiert. Der Token-Refresh prüft die Ablaufzeit 60 Sekunden vorab und erneuert Access-Tokens automatisch im Hintergrund.",
        timestamp: now - 90 * 60 * 1000,
        time: "Heute",
        unread: true,
        starred: false,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://mail.google.com/",
        replies: []
      },
      {
        id: "demo-m-3",
        threadId: "demo-t-3",
        accountId: "demo-gmail-1",
        provider: "gmail",
        sender: "Google Cloud",
        senderEmail: "noreply@google.com",
        subject: "Gmail API für Projekt Myld erfolgreich aktiviert",
        snippet: "Dein OAuth2-Client ist jetzt bereit für mehrere Gmail-Konten.",
        body: "Hallo,\n\ndie Gmail API wurde erfolgreich aktiviert. Du kannst jetzt beliebig viele Gmail-Postfächer über die Myld-Einstellungen verbinden.",
        timestamp: now - 4 * 60 * 60 * 1000,
        time: "Heute",
        unread: true,
        starred: false,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://mail.google.com/",
        replies: []
      },
      {
        id: "demo-m-4",
        threadId: "demo-t-4",
        accountId: "demo-gmail-1",
        provider: "gmail",
        sender: "DHL Paket",
        senderEmail: "noreply@dhl.de",
        subject: "Ihr Paket wird morgen zwischen 10:00 und 13:00 Uhr zugestellt",
        snippet: "Die Sendung befindet sich in der Zustellbasis. Sie können online einen Wunschort festlegen.",
        body: "Guten Tag,\n\nIhre Sendung wurde für die Zustellung am nächsten Werktag eingeplant.\n\nVoraussichtliches Zeitfenster: 10:00 bis 13:00 Uhr.",
        timestamp: now - 26 * 60 * 60 * 1000,
        time: "Gestern",
        unread: false,
        starred: false,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://mail.google.com/",
        replies: []
      },
      {
        id: "demo-m-5",
        threadId: "demo-t-5",
        accountId: "demo-gmail-2",
        provider: "gmail",
        sender: "Tobias Klein",
        senderEmail: "tobias@devstudio-mail.de",
        subject: "Re: Release-Planung Version 1",
        snippet: "Passt für mich! Mit reinem Fokus auf Gmail bleibt Myld schön schlank.",
        body: "Passt für mich!\n\nMit reinem Fokus auf Gmail bleibt Myld schön schlank und übersichtlich.\n\nBis morgen\nTobias",
        timestamp: now - 28 * 60 * 60 * 1000,
        time: "Gestern",
        unread: false,
        starred: true,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://mail.google.com/",
        replies: []
      }
    ],
    incomingIndex: 0
  };
}

const SAMPLE_INCOMING = [
  {
    accountId: "demo-gmail-1",
    provider: "gmail",
    sender: "Sarah Lindner",
    senderEmail: "sarah@studio-k.de",
    subject: "Kurze Frage zum Myld-Icon",
    snippet: "Soll das Icon im dunklen Chrome-Theme einen hellen Rand bekommen?",
    body: "Hey Marius,\n\nsoll das Toolbar-Icon im dunklen Chrome-Theme einen hellen Rahmen bekommen, damit es sich sauber abhebt?\n\nLiebe Grüße\nSarah"
  },
  {
    accountId: "demo-gmail-2",
    provider: "gmail",
    sender: "Chrome Web Store Team",
    senderEmail: "cws-noreply@google.com",
    subject: "Manifest V3 Check erfolgreich abgeschlossen",
    snippet: "Keine kritischen Warnungen gefunden. Alle Berechtigungen entsprechen den Richtlinien.",
    body: "Hallo Entwickler-Team,\n\nder automatische Manifest-V3-Check für Myld wurde erfolgreich ohne Fehler abgeschlossen."
  }
];

export async function ensureDemoState() {
  let demo = await getDemoState();
  if (!demo || demo.version !== 2 || !Array.isArray(demo.accounts) || !Array.isArray(demo.mails)) {
    demo = createInitialDemoState();
    await saveDemoState(demo);
  }
  return demo;
}

export async function resetDemoState() {
  const fresh = createInitialDemoState();
  await saveDemoState(fresh);
  return fresh;
}

export async function simulateIncomingDemoMail() {
  const demo = await ensureDemoState();
  const tpl = SAMPLE_INCOMING[demo.incomingIndex % SAMPLE_INCOMING.length];
  demo.incomingIndex += 1;

  const now = new Date();
  const timeStr = now.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

  const newMail = {
    id: `demo-m-${Date.now()}`,
    threadId: `demo-t-${Date.now()}`,
    accountId: tpl.accountId,
    provider: "gmail",
    sender: tpl.sender,
    senderEmail: tpl.senderEmail,
    subject: tpl.subject,
    snippet: tpl.snippet,
    body: tpl.body,
    timestamp: Date.now(),
    time: timeStr,
    unread: true,
    starred: false,
    archived: false,
    deleted: false,
    hasAttachment: false,
    attachments: [],
    webUrl: "https://mail.google.com/",
    replies: []
  };

  demo.mails.unshift(newMail);
  await saveDemoState(demo);
  return newMail;
}
