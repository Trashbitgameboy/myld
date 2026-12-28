/**
 * Myld – Lokaler Demo-Provider mit realistischen Gmail- und Outlook-Beispieldaten.
 * Ermöglicht das sofortige Testen direkt nach dem Laden der Erweiterung (auch vor OAuth2-Setup).
 */

import { getDemoState, saveDemoState } from "./storage.js";

function createInitialDemoState() {
  const now = Date.now();
  return {
    accounts: [
      {
        id: "demo-gmail-1",
        provider: "gmail",
        label: "Privat",
        email: "marius.privat@gmail.com",
        enabled: true,
        isDemo: true
      },
      {
        id: "demo-gmail-2",
        provider: "gmail",
        label: "Projekt",
        email: "team@devstudio-mail.de",
        enabled: true,
        isDemo: true
      },
      {
        id: "demo-outlook-1",
        provider: "outlook",
        label: "Arbeit",
        email: "m.schmidt@outlook.de",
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
        accountId: "demo-outlook-1",
        provider: "outlook",
        sender: "Jonas Becker (IT)",
        senderEmail: "j.becker@firma-outlook.de",
        subject: "Freigabe: Entra App-Registrierung für Myld",
        snippet: "Die Redirect-URI für deine Chrome-Extension wurde im Tenant hinterlegt. Du kannst den Login jetzt testen.",
        body: "Hi Marius,\n\ndie Redirect-URI für deine lokale Chrome-Extension (chromiumapp.org) wurde wie besprochen eingetragen.\n\nBerechtigungen: Mail.ReadWrite, Mail.Send und offline_access.\n\nGib kurz Rückmeldung, falls beim ersten Token-Abruf noch etwas hakt.\n\nBeste Grüße\nJonas",
        timestamp: now - 48 * 60 * 1000,
        time: "Vor 48 Min.",
        unread: true,
        starred: false,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://outlook.live.com/mail/0/inbox",
        replies: []
      },
      {
        id: "demo-m-3",
        threadId: "demo-t-3",
        accountId: "demo-gmail-2",
        provider: "gmail",
        sender: "GitHub Notifications",
        senderEmail: "notifications@github.com",
        subject: "[myld] Pull Request #12: OAuth2 PKCE Helper",
        snippet: "Review requested: Token-Refresh im Service Worker läuft jetzt ohne Popup-Unterbrechung durch.",
        body: "Neue Aktivität im Repository myld:\n\nPR #12 wurde aktualisiert. Der Token-Refresh prüft die Ablaufzeit 60 Sekunden vorab und erneuert Access-Tokens automatisch im Hintergrund.",
        timestamp: now - 3 * 60 * 60 * 1000,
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
        accountId: "demo-outlook-1",
        provider: "outlook",
        sender: "Katrin Hoffmann",
        senderEmail: "k.hoffmann@beratung-nord.de",
        subject: "Terminbestätigung Dienstag 10:30 Uhr",
        snippet: "Vielen Dank für die Rückmeldung. Der Termin steht im Kalender, die Agenda schicke ich morgen früh.",
        body: "Hallo Marius,\n\nvielen Dank für die schnelle Rückmeldung. Der Termin am Dienstag um 10:30 Uhr ist fest eingetragen.\n\nDie kurze Agenda schicke ich dir morgen früh vorab per E-Mail.\n\nHerzliche Grüße\nKatrin",
        timestamp: now - 5 * 60 * 60 * 1000,
        time: "Heute",
        unread: true,
        starred: false,
        archived: false,
        deleted: false,
        hasAttachment: false,
        attachments: [],
        webUrl: "https://outlook.live.com/mail/0/inbox",
        replies: []
      },
      {
        id: "demo-m-5",
        threadId: "demo-t-5",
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
        id: "demo-m-6",
        threadId: "demo-t-6",
        accountId: "demo-gmail-2",
        provider: "gmail",
        sender: "Tobias Klein",
        senderEmail: "tobias@devstudio-mail.de",
        subject: "Re: Release-Planung Version 1",
        snippet: "Passt für mich! Lass uns zuerst die stabile Gmail- und Outlook-Synchronisation abschließen.",
        body: "Passt für mich!\n\nLass uns zuerst die stabile Gmail- und Outlook-Synchronisation abschließen und danach optionale Extras angehen.\n\nBis morgen\nTobias",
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
    accountId: "demo-outlook-1",
    provider: "outlook",
    sender: "Microsoft 365 Kalender",
    senderEmail: "calendar@outlook.com",
    subject: "Erinnerung: Weekly Sync in 15 Minuten",
    snippet: "Online-Besprechung startet in Kürze. Teilnahmelink befindet sich im Termin.",
    body: "Erinnerung an deinen bevorstehenden Termin:\n\nWeekly Sync\nBeginn: in 15 Minuten\nOrt: Microsoft Teams"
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
  if (!demo || !Array.isArray(demo.accounts) || !Array.isArray(demo.mails)) {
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
    provider: tpl.provider,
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
    webUrl: tpl.provider === "gmail" ? "https://mail.google.com/" : "https://outlook.live.com/mail/0/inbox",
    replies: []
  };

  demo.mails.unshift(newMail);
  await saveDemoState(demo);
  return newMail;
}
