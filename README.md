# Myld – Multi-Account Mail Checker (Gmail & Outlook)

**Myld** ist eine schlanke Manifest-V3-Browser-Erweiterung für **Chrome, Edge und Brave** (reines HTML, CSS und JavaScript ohne Build-Schritt), die wie *Checker Plus for Gmail* funktioniert – zusätzlich mit nativer Unterstützung für **Outlook / Microsoft 365**.

## Funktionen (Version 1)

- **Live-Ungelesen-Badge** direkt am Browser-Icon (alle aktiven Konten oder nur das gewählte Konto)
- **Multi-Account-Unterstützung** für beliebig viele **Gmail-** und **Outlook-Konten** gleichzeitig
- **Schnellaktionen** im Popup: Als gelesen/ungelesen markieren, Stern/Markierung, Archivieren & Löschen (inkl. *Rückgängig*-Leiste)
- **Lesen, Antworten & Neu verfassen** direkt im Popup, ohne Gmail oder Outlook im Tab öffnen zu müssen
- **Integrierter Demo-Modus** zum sofortigen Ausprobieren nach dem Laden der Erweiterung
- **Offizielle APIs**: Google Gmail REST API (OAuth2) und Microsoft Graph API (OAuth2 + PKCE)

---

## 1. Erweiterung im Browser laden (ohne Build-Schritt)

1. Öffne im Browser die Erweiterungsseite:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
2. Aktiviere oben rechts den **Entwicklermodus** (*Developer mode*).
3. Klicke auf **Entpackte Erweiterung laden** (*Load unpacked*) und wähle diesen Ordner (`myld-extension`) aus.
4. Pinne **Myld** in der Browser-Symbolleiste an – der integrierte Demo-Modus ist sofort einsatzbereit.

---

## 2. Echte Gmail-Konten verbinden (Google Cloud OAuth2)

1. Öffne die **Myld-Einstellungen** (Zahnrad-Icon im Popup → *OAuth2-Client-IDs & Konten verwalten*) und kopiere oben die angezeigte **Redirect-URI** (`https://<extension-id>.chromiumapp.org/`).
2. Gehe zur [Google Cloud Console](https://console.cloud.google.com/) und erstelle ein neues Projekt (kostenlos).
3. Aktiviere unter **APIs & Dienste → Bibliothek** die **Gmail API**.
4. Konfiguriere unter **APIs & Dienste → OAuth-Zustimmungsbildschirm**:
   - Nutzertyp: **Extern**
   - Füge deine eigene(n) Gmail-Adresse(n) unter **Testnutzer** hinzu.
   - Scopes: `https://www.googleapis.com/auth/gmail.modify` und `https://www.googleapis.com/auth/gmail.send`.
5. Erstelle unter **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**:
   - Anwendungstyp: **Webanwendung**
   - Autorisierte Weiterleitungs-URIs: füge die kopierte `https://<extension-id>.chromiumapp.org/` URL ein.
6. Kopiere **Client-ID** (und optional **Client-Secret** für dauerhaften automatischen Token-Refresh im Hintergrund) in die Myld-Einstellungen, speichere und klicke auf **+ Gmail verbinden**.

> **Hinweis:** Du kannst **+ Gmail verbinden** beliebig oft klicken, um mehrere Gmail-Konten hinzuzufügen.

---

## 3. Echte Outlook-Konten verbinden (Microsoft Entra ID / Graph API)

1. Öffne das [Microsoft Entra Admin Center](https://entra.microsoft.com/) (oder Azure Portal → **App-Registrierungen**) und klicke auf **Neue Registrierung**.
2. Name z. B. `Myld`, unterstützte Kontotypen: **Konten in einem beliebigen Organisationsverzeichnis und persönliche Microsoft-Konten** (ermöglicht `outlook.de`, `outlook.com`, `hotmail.com` und Microsoft 365).
3. Redirect-URI: Plattform **Single-Page-Anwendung (SPA)** wählen und die kopierte `https://<extension-id>.chromiumapp.org/` URL eintragen.
4. Unter **API-Berechtigungen → Berechtigung hinzufügen → Microsoft Graph → Delegierte Berechtigungen** folgende Rechte hinzufügen:
   - `User.Read`
   - `Mail.ReadWrite`
   - `Mail.Send`
   - `offline_access`
5. Kopiere die **Anwendungs-ID (Client-ID)** von der Übersichtsseite in die Myld-Einstellungen (Mandanten-ID auf `common` lassen), speichere und klicke auf **+ Outlook verbinden**.

---

## Projektstruktur

```text
myld-extension/
├── manifest.json              # Chrome / Edge / Brave Manifest V3
├── background/
│   └── service-worker.js      # Polling (chrome.alarms), API-Router & Live-Badge
├── lib/
│   ├── storage.js             # Konten, Einstellungen & lokaler Mail-Cache
│   ├── oauth.js               # OAuth2 & PKCE für Google und Microsoft
│   ├── gmail-api.js           # Gmail REST API v1 Client
│   ├── outlook-api.js         # Microsoft Graph API v1.0 Client
│   └── mock-provider.js       # Integrierter Demo-Modus
├── popup/
│   ├── popup.html             # Posteingang, Detailansicht, Schnellantwort & Compose
│   ├── popup.css
│   └── popup.js
├── options/
│   ├── options.html           # OAuth2-Client-IDs, Multi-Account-Verwaltung & Optionen
│   ├── options.css
│   └── options.js
└── icons/
    ├── icon.svg
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```
