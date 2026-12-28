/**
 * Myld – Google Gemini API Client für KI-Antworten & Ausformulierung diktierter Stichworte.
 */

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

const TONE_INSTRUCTIONS = {
  locker: "Locker, freundlich und natürlich (Du-Form, sofern die empfangene E-Mail nicht ausdrücklich formell siezt).",
  professionell: "Höflich, klar und geschäftsmäßig (Sie-Form, sofern die empfangene E-Mail nicht ausdrücklich duzt).",
  kurz: "Sehr knapp, direkt auf den Punkt in 1 bis 3 Sätzen, trotzdem freundlich."
};

export async function generateGeminiReply({
  apiKey,
  sender,
  subject,
  mailBody,
  notes,
  tone = "locker"
}) {
  const key = (apiKey || "").trim();
  if (!key) {
    throw new Error("NO_GEMINI_KEY");
  }

  const trimmedNotes = (notes || "").trim();
  const safeBody = String(mailBody || "").slice(0, 3200);
  const toneGuide = TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS.locker;

  const taskLine = trimmedNotes
    ? `Formuliere die folgenden diktierten/notierten Stichworte des Nutzers als fertige E-Mail-Antwort aus:\n"""\n${trimmedNotes}\n"""`
    : "Erstelle einen passenden, hilfreichen Antwort-Entwurf auf die empfangene E-Mail.";

  const prompt = [
    "Du bist ein E-Mail-Assistent für das Browser-Add-on Myld.",
    "Antworte in derselben Sprache wie die empfangene E-Mail (Standard: Deutsch).",
    `Tonfall: ${toneGuide}`,
    "Gib NUR den reinen Nachrichtentext der Antwort aus – ohne Betreffzeile, ohne Markdown-Formatierung, ohne Anführungszeichen und ohne Erklärungen davor oder danach.",
    "",
    "Empfangene E-Mail:",
    `Absender: ${sender || "Unbekannt"}`,
    `Betreff: ${subject || "(Kein Betreff)"}`,
    `Inhalt:\n"""\n${safeBody}\n"""`,
    "",
    taskLine
  ].join("\n");

  const resp = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        temperature: 0.45,
        maxOutputTokens: 512
      }
    })
  });

  const data = await resp.json().catch(() => ({}));

  if (!resp.ok) {
    if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
      throw new Error("Gemini API-Key ungültig oder ohne Berechtigung. Bitte in den Einstellungen prüfen.");
    }
    if (resp.status === 429) {
      throw new Error("Gemini-Kontingent kurzzeitig erreicht – bitte gleich noch einmal versuchen.");
    }
    const apiMsg = data?.error?.message || `Gemini API Fehler (${resp.status})`;
    throw new Error(apiMsg);
  }

  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini hat keinen Antworttext zurückgegeben.");
  }

  return text;
}
