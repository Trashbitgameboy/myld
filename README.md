# Myld – Multi-Account Gmail Checker

**Myld** ist eine schlanke Manifest-V3-Browser-Erweiterung für **Chrome, Edge und Brave** (reines HTML, CSS und JavaScript ohne Build-Schritt), die wie *Checker Plus for Gmail* funktioniert.

## Funktionen (Version 1)

- **Live-Ungelesen-Badge** direkt am Browser-Icon (alle aktiven Konten oder nur das gewählte Konto)
- **Multi-Account-Unterstützung** für beliebig viele **Gmail-Konten** gleichzeitig (mit eigener Konto-Farbe)
- **Schnellaktionen** im Popup: Als gelesen/ungelesen markieren, Stern, Archivieren & Löschen (inkl. *Rückgängig*-Leiste)
- **Lesen, Antworten & Neu verfassen** direkt im Popup, ohne Gmail im Tab öffnen zu müssen
- **Integrierter Demo-Modus** zum sofortigen Ausprobieren nach dem Laden der Erweiterung
- **Offizielle Google Gmail REST API (OAuth2)**

---

## 1. Erweiterung im Browser laden (ohne Build-Schritt)

1. Öffne im Browser die Erweiterungsseite:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
2. Aktiviere oben rechts den **Entwicklermodus** (*Developer mode*).
3. Klicke auf **Entpackte Erweiterung laden** (*Load unpacked*) und wähle diesen Ordner (`myld`) aus.
4. Pinne **Myld** in der Browser-Symbolleiste an – der integrierte Demo-Modus ist sofort einsatzbereit.

---

## 2. Echte Gmail-Konten verbinden (Google Cloud OAuth2)

1. Öffne die **Myld-Einstellungen** (Zahnrad-Icon im Popup → *Google OAuth2 & Gmail-Konten verwalten*) und kopiere oben die angezeigte **Redirect-URI** (`https://<extension-id>.chromiumapp.org/`).
2. Gehe zur [Google Cloud Console](https://console.cloud.google.com/) und erstelle ein neues Projekt (kostenlos).
3. Aktiviere unter **APIs & Dienste → Bibliothek** die **Gmail API**.
4. Konfiguriere unter **Google Auth-Plattform / OAuth-Zustimmungsbildschirm**:
   - Zielgruppe / Nutzertyp: **Extern** (*External*)
   - Füge unter **Zielgruppe → Testnutzer** (*Test users*) jede Gmail-Adresse hinzu, mit der du dich in Myld anmelden möchtest.
5. Erstelle unter **Google Auth-Plattform → Clients** (oder **APIs & Dienste → Anmeldedaten → OAuth-Client-ID**):
   - Anwendungstyp: **Webanwendung** (*Web application*)
   - Autorisierte Weiterleitungs-URIs: füge die kopierte `https://<extension-id>.chromiumapp.org/` URL ein.
6. Kopiere **Client-ID** (und optional **Client-Secret** für dauerhaften automatischen Token-Refresh im Hintergrund) in die Myld-Einstellungen, speichere und klicke auf **+ Gmail verbinden**.

> **Hinweis:** Du kannst **+ Gmail verbinden** beliebig oft klicken, um mehrere Gmail-Konten hinzuzufügen.

---

## Projektstruktur

```text
myld/
├── manifest.json              # Chrome / Edge / Brave Manifest V3
├── background/
│   └── service-worker.js      # Polling (chrome.alarms), Gmail-Router & Live-Badge
├── lib/
│   ├── storage.js             # Konten, Einstellungen & lokaler Mail-Cache
│   ├── oauth.js               # Google OAuth2 & PKCE
│   ├── gmail-api.js           # Gmail REST API v1 Client
│   └── mock-provider.js       # Integrierter Demo-Modus
├── popup/
│   ├── popup.html             # Posteingang, Detailansicht, Schnellantwort & Compose
│   ├── popup.css
│   └── popup.js
├── options/
│   ├── options.html           # Google OAuth2-Client-ID, Multi-Account-Verwaltung & Optionen
│   ├── options.css
│   └── options.js
└── icons/
    ├── icon.svg
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```
