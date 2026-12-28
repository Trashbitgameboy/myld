![Myld Banner](assets/banner.jpg)

# Myld – Multi-Account Gmail Checker

**Myld** ist eine schlanke Manifest-V3-Browser-Erweiterung für **Chrome, Edge und Brave** (reines HTML, CSS und JavaScript ohne Build-Schritt), gestaltet im gemeinsamen Design-System von **TabZettel**, **Tachyon** und **Flip the Bar**.

## Funktionen

- **Live-Ungelesen-Badge & Soundbenachrichtigung** direkt im Browser (inkl. 6 auf die Skins abgestimmter Töne, Auto-Skin-Modus und Lautstärkeregler)
- **Multi-Account-Unterstützung** für beliebig viele **Gmail-Konten** gleichzeitig
- **Schnellaktionen** im Popup: Als gelesen/ungelesen markieren, Stern, Archivieren & Löschen (inkl. *Rückgängig*-Leiste)
- **Lesen, Antworten & Neu verfassen** direkt im Popup – inkl. **klickbarer Links**, **sicherer HTML-Ansicht (Text/HTML-Umschalter)**, **Anhang-Download & -Versand**, **Voice-to-Text (Diktieren)** sowie **Google Gemini KI-Zusammenfassung & -Ausformulierung**
- **4 Skins & Hell/Dunkel-Modus:** *Klassisch* (Standard, Monospace), *Schwebend* (Geist), *Zettel* (Outfit, OKLCH) und *Fokus* (Schibsted Grotesk)
- **Offizielle Google Gmail REST API (OAuth2)**
- **Open Source** unter der [MIT-Lizenz](LICENSE) · [Datenschutzerklärung](PRIVACY.md)

---

## 1. Erweiterung im Browser laden (ohne Build-Schritt)

1. Öffne im Browser die Erweiterungsseite:
   - **Chrome:** `chrome://extensions`
   - **Edge:** `edge://extensions`
   - **Brave:** `brave://extensions`
2. Aktiviere oben rechts den **Entwicklermodus** (*Developer mode*).
3. Klicke auf **Entpackte Erweiterung laden** (*Load unpacked*) und wähle diesen Ordner (`myld`) aus.
4. Pinne **Myld** in der Browser-Symbolleiste an.

---

## 2. Gmail-Konten verbinden (Google Cloud OAuth2)

1. Öffne die **Myld-Einstellungen** (Zahnrad-Icon im Popup → *Google OAuth2 & Konten verwalten*) und kopiere oben die angezeigte **Redirect-URI** (`https://<extension-id>.chromiumapp.org/`).
2. Gehe zur [Google Cloud Console](https://console.cloud.google.com/) und erstelle ein neues Projekt (kostenlos).
3. Aktiviere unter **APIs & Dienste → Bibliothek** die **Gmail API**.
4. Konfiguriere unter **Google Auth-Plattform / OAuth-Zustimmungsbildschirm**:
   - Zielgruppe / Nutzertyp: **Extern** (*External*)
   - Füge unter **Zielgruppe → Testnutzer** (*Test users*) jede Gmail-Adresse hinzu, mit der du dich in Myld anmelden möchtest.
5. Erstelle unter **Google Auth-Plattform → Clients** (oder **APIs & Dienste → Anmeldedaten → OAuth-Client-ID**):
   - Anwendungstyp: **Webanwendung** (*Web application*)
   - Autorisierte Weiterleitungs-URIs: füge die kopierte `https://<extension-id>.chromiumapp.org/` URL ein.
6. Kopiere **Client-ID** (und optional **Client-Secret** für dauerhaften automatischen Token-Refresh im Hintergrund) in die Myld-Einstellungen, speichere und klicke auf **+ Gmail verbinden**.

---

## 3. Voice-to-Text & Gemini KI-Antworten (optional)

1. **Mikrofon freigeben:** Öffne die Myld-Einstellungen und klicke unter **KI-Antworten & Spracheingabe** einmal auf **🎙 Mikrofon freigeben**. Danach funktioniert das Diktieren in Antworten und beim Verfassen neuer E-Mails (`de-DE`).
2. **Gemini API-Key & Modell wählen:** Erstelle unter https://aistudio.google.com/apikey einen kostenlosen API-Key, trage ihn in den Myld-Einstellungen ein und wähle dein gewünschtes Gemini-Modell (Standard: `gemini-flash-latest`; über **↻ Modelle laden** kannst du jederzeit alle aktuell für deinen Key verfügbaren Modelle abrufen). Im Popup kannst du anschließend diktierte oder getippte Stichworte per **✨ Ausformulieren** (inkl. automatischem Betreff bei neuen E-Mails) fertig formulieren lassen.

---

## Projektstruktur

```text
myld/
├── manifest.json              # Chrome / Edge / Brave Manifest V3
├── skins.css                  # Gemeinsames Design-System (Klassisch, Schwebend, Zettel, Fokus)
├── fonts/                     # Lokale Schriftarten (Geist, Outfit, Schibsted Grotesk)
├── background/
│   └── service-worker.js      # Polling (chrome.alarms), Gmail- & Gemini-Router, Live-Badge
├── lib/
│   ├── storage.js             # Konten, Einstellungen & lokaler Mail-Cache
│   ├── oauth.js               # Google OAuth2 & PKCE
│   ├── gmail-api.js           # Gmail REST API v1 Client
│   ├── ai-api.js              # Google Gemini API Client (gemini-flash-latest + Modellabruf)
│   └── sounds.js              # Synthetisierte Web-Audio-Sounds passend zu den Skins
├── offscreen/
│   ├── audio.html             # MV3 Offscreen Audio Player
│   └── audio.js
├── popup/
│   ├── popup.html             # Posteingang, Detailansicht, Schnellantwort & Compose
│   ├── popup.css
│   └── popup.js
├── options/
│   ├── options.html           # Skins, Google OAuth2 & Gmail-Konten
│   ├── options.css
│   └── options.js
└── icons/
    ├── icon.svg
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```
