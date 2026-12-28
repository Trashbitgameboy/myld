# Privacy Policy / Datenschutzerklärung – Myld

*Last updated / Stand: December 2026*

---

## English

Myld is an open-source browser extension for checking and replying to Gmail accounts directly from your browser toolbar. Privacy and local data control are core design principles.

### Data Collection & Local Storage
- **No developer servers & no telemetry:** Myld does **not** operate any backend server, does **not** collect analytics or telemetry, and does **not** sell or share your data with the developer or third-party trackers.
- **Local storage only:** Your OAuth2 client configuration, OAuth2 tokens, optional Gemini API key, preferences (skin, theme, sound settings), and a local cache of recent inbox messages are stored exclusively in your browser profile's `chrome.storage.local`.

### External API Connections (Direct from Your Browser)
- **Google Gmail API & Google OAuth2** (`gmail.googleapis.com`, `oauth2.googleapis.com`, `www.googleapis.com`): Used directly from your browser with your own Google OAuth2 client ID to sign in, sync unread counts and inbox messages, download/send attachments, and perform email actions (mark read/unread, star, archive, trash, reply, send).
- **Google Gemini API** (`generativelanguage.googleapis.com`, optional): Only contacted when you explicitly configure your own Gemini API key and click an AI feature (**Summarize**, **AI Reply / Format**, or **Voice Dictation**). Audio recorded via microphone is sent directly to the Gemini API for transcription and is not stored by Myld.

### Permissions Used
- `storage`: Stores settings, connected account tokens, and recent inbox cache locally.
- `alarms`: Periodically syncs connected Gmail accounts in the background to update the unread badge and play optional incoming mail sounds.
- `identity`: Launches Google OAuth2 sign-in flows (`chrome.identity.launchWebAuthFlow`) for one or multiple Gmail accounts.
- `offscreen`: Plays synthesized Web Audio notification tones in the background when new unread emails arrive.
- **Microphone** (optional, user-granted): Only accessed while you actively record dictation inside the popup.

### User Control & Deletion
- You can pause or remove any connected Gmail account, delete your Gemini API key, or disable notification sounds at any time in Myld's settings.
- Uninstalling Myld immediately removes all locally stored tokens, keys, settings, and cached email data from your browser.

### Contact
Questions or issues can be reported on GitHub:
https://github.com/Trashbitgameboy/myld/issues

---

## Deutsch

Myld ist eine Open-Source-Browsererweiterung zum schnellen Prüfen, Lesen und Beantworten von Gmail-Konten direkt in der Browser-Leiste. Datenschutz und lokale Kontrolle über deine Daten stehen dabei im Mittelpunkt.

### Datenerhebung & lokale Speicherung
- **Keine eigenen Server & keine Telemetrie:** Myld betreibt **keinen** eigenen Server, erhebt **keine** Nutzungsstatistiken oder Telemetrie und verkauft oder teilt keinerlei Daten mit dem Entwickler oder Werbe-/Tracking-Drittanbietern.
- **Ausschließlich lokale Speicherung:** Deine OAuth2-Client-Daten, OAuth2-Tokens, dein optionaler Gemini API-Key, deine Einstellungen (Skin, Farbmodus, Eingangs-Ton) sowie ein lokaler Cache aktueller Posteingangs-Mails werden ausschließlich lokal in `chrome.storage.local` deines Browserprofils gespeichert.

### Externe API-Verbindungen (direkt aus deinem Browser)
- **Google Gmail API & Google OAuth2** (`gmail.googleapis.com`, `oauth2.googleapis.com`, `www.googleapis.com`): Wird direkt aus deinem Browser mit deiner eigenen Google OAuth2 Client-ID genutzt, um Konten anzumelden, Ungelesen-Zähler und E-Mails abzurufen, Anhänge herunterzuladen/zu versenden sowie Mail-Aktionen auszuführen (Gelesen/Ungelesen, Stern, Archivieren, Löschen, Antworten, Senden).
- **Google Gemini API** (`generativelanguage.googleapis.com`, optional): Wird ausschließlich dann angesprochen, wenn du deinen eigenen Gemini API-Key hinterlegt hast und aktiv auf eine KI- oder Diktier-Funktion klickst (**Zusammenfassen**, **KI-Antwort / Ausformulieren**, **Diktieren**). Aufgenommene Sprache wird zur Transkription direkt an die Gemini API gesendet und von Myld nicht gespeichert.

### Verwendete Berechtigungen
- `storage`: Speichert Einstellungen, Kontoverbindungen und den lokalen Mail-Cache.
- `alarms`: Synchronisiert verbundene Gmail-Konten regelmäßig im Hintergrund für das Ungelesen-Badge und optionale Eingangs-Töne.
- `identity`: Öffnet den offiziellen Google-OAuth2-Login (`chrome.identity.launchWebAuthFlow`) für ein oder mehrere Gmail-Konten.
- `offscreen`: Spielt synthetisierte Web-Audio-Benachrichtigungstöne im Hintergrund ab, wenn neue ungelesene E-Mails eintreffen.
- **Mikrofon** (optional, erst nach ausdrücklicher Freigabe): Wird ausschließlich während einer aktiv gestarteten Diktier-Aufnahme im Popup verwendet.

### Kontrolle & Löschung
- Du kannst verbundene Gmail-Konten jederzeit pausieren oder entfernen, deinen Gemini API-Key löschen oder Benachrichtigungstöne abschalten.
- Beim Deinstallieren von Myld werden sämtliche lokal gespeicherten Tokens, Schlüssel, Einstellungen und gecachten E-Mails sofort aus dem Browser entfernt.

### Kontakt
Fragen oder Hinweise können über GitHub gemeldet werden:
https://github.com/Trashbitgameboy/myld/issues
