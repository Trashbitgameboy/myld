/**
 * Myld – Google Gemini API Client
 * Unterstützt Antworten, neue E-Mails (inkl. automatischem Betreff) und Live-Modellabruf.
 */

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";

const TONE_INSTRUCTIONS = {
  locker: "Locker, freundlich und natürlich (Du-Form, sofern die empfangene E-Mail nicht ausdrücklich formell siezt).",
  professionell: "Höflich, klar und geschäftsmäßig (Sie-Form, sofern die empfangene E-Mail nicht ausdrücklich duzt).",
  kurz: "Sehr knapp, direkt auf den Punkt in 1 bis 3 Sätzen, trotzdem freundlich."
};

function sanitizeModelId(model) {
  const cleaned = String(model || DEFAULT_GEMINI_MODEL)
    .trim()
    .replace(/^models\//i, "");
  return cleaned || DEFAULT_GEMINI_MODEL;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestGeminiOnce({ key, modelId, contentParts, generationConfig }) {
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: contentParts
        }
      ],
      generationConfig
    })
  });
  const data = await resp.json().catch(() => ({}));
  return { resp, data };
}

async function callGemini({ apiKey, model, prompt, parts = null, responseMimeType = null }) {
  const key = (apiKey || "").trim();
  if (!key) {
    throw new Error("NO_GEMINI_KEY");
  }

  const primaryModel = sanitizeModelId(model);
  const fallbackModel =
    primaryModel === "gemini-flash-lite-latest" ? "gemini-flash-latest" : "gemini-flash-lite-latest";

  const generationConfig = {
    temperature: 0.45,
    maxOutputTokens: 2048
  };
  if (responseMimeType) {
    generationConfig.responseMimeType = responseMimeType;
  }

  const contentParts = Array.isArray(parts) ? parts : [{ text: prompt }];

  const attempts = [
    { modelId: primaryModel, delayMs: 0 },
    { modelId: primaryModel, delayMs: 900 },
    { modelId: fallbackModel, delayMs: 300 }
  ];

  let lastResp = null;
  let lastData = null;
  let lastModelId = primaryModel;

  for (const step of attempts) {
    if (step.delayMs > 0) {
      await sleep(step.delayMs);
    }

    lastModelId = step.modelId;
    const { resp, data } = await requestGeminiOnce({
      key,
      modelId: step.modelId,
      contentParts,
      generationConfig
    });
    lastResp = resp;
    lastData = data;

    if (resp.ok) {
      const text = (data?.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (!text) {
        throw new Error("Gemini hat keinen Antworttext zurückgegeben.");
      }
      return text;
    }

    // Nur bei temporärer Überlastung (503/429) oder fehlendem Primärmodell (404) erneut/Fallback versuchen
    const retryable = resp.status === 503 || resp.status === 429 || (resp.status === 404 && step.modelId !== fallbackModel);
    if (!retryable) {
      break;
    }
  }

  if (lastResp?.status === 400 || lastResp?.status === 401 || lastResp?.status === 403) {
    throw new Error(
      lastData?.error?.message ||
        "Gemini API-Key ungültig oder Modell ohne Berechtigung. Bitte in den Einstellungen prüfen."
    );
  }
  if (lastResp?.status === 404) {
    throw new Error(
      `Modell „${lastModelId}“ nicht verfügbar – bitte in den Einstellungen ein anderes Modell laden/wählen.`
    );
  }
  if (lastResp?.status === 503) {
    throw new Error("Gemini ist gerade kurzzeitig ausgelastet (503) – bitte gleich noch einmal klicken.");
  }
  if (lastResp?.status === 429) {
    throw new Error("Gemini-Kontingent kurzzeitig erreicht – bitte gleich noch einmal versuchen.");
  }
  const apiMsg = lastData?.error?.message || `Gemini API Fehler (${lastResp?.status || "unbekannt"})`;
  throw new Error(apiMsg);
}

export async function generateGeminiReply({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  sender,
  subject,
  mailBody,
  notes,
  tone = "locker"
}) {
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

  return callGemini({ apiKey, model, prompt });
}

function parseSubjectAndBody(rawText) {
  const cleaned = String(rawText || "")
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // Bevorzugtes Klartext-Format: BETREFF: ... \n---\n Nachricht
  const match = cleaned.match(/^(?:BETREFF|SUBJECT)\s*:\s*(.+?)\r?\n(?:\s*---+\s*\r?\n)?\s*([\s\S]*)$/i);
  if (match) {
    return {
      subject: match[1].trim().replace(/^["']|["']$/g, ""),
      body: match[2].trim()
    };
  }

  return { subject: "", body: cleaned };
}

export async function generateGeminiCompose({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  to = "",
  subject = "",
  notes = "",
  tone = "locker"
}) {
  const trimmedNotes = (notes || "").trim();
  const trimmedSubject = (subject || "").trim();
  if (!trimmedNotes && !trimmedSubject) {
    throw new Error("Bitte diktiere oder tippe zuerst kurze Stichworte oder einen Betreff.");
  }

  const toneGuide = TONE_INSTRUCTIONS[tone] || TONE_INSTRUCTIONS.locker;

  if (!trimmedSubject) {
    const prompt = [
      "Du bist ein E-Mail-Assistent für das Browser-Add-on Myld.",
      "Verfasse auf Deutsch (oder in der Sprache der Stichworte) eine vollständige, klar strukturierte E-Mail inkl. kurzem passendem Betreff.",
      `Tonfall: ${toneGuide}`,
      to ? `Empfänger: ${to}` : "",
      `Stichworte des Nutzers:\n"""\n${trimmedNotes}\n"""`,
      "",
      "Halte dich exakt an dieses Klartext-Format (ohne JSON, ohne Markdown, ohne Erklärungen):",
      "BETREFF: <Kurzer Betreff>",
      "---",
      "<Vollständiger Nachrichtentext>"
    ]
      .filter(Boolean)
      .join("\n");

    const raw = await callGemini({
      apiKey,
      model,
      prompt
    });

    return parseSubjectAndBody(raw);
  }

  const prompt = [
    "Du bist ein E-Mail-Assistent für das Browser-Add-on Myld.",
    "Verfasse auf Deutsch (oder in der Sprache der Stichworte) eine fertige, klar strukturierte E-Mail.",
    `Tonfall: ${toneGuide}`,
    "Gib NUR den reinen Nachrichtentext aus – ohne Betreffzeile, ohne Markdown und ohne Erklärungen.",
    to ? `Empfänger: ${to}` : "",
    `Betreff: ${trimmedSubject}`,
    trimmedNotes
      ? `Stichworte des Nutzers:\n"""\n${trimmedNotes}\n"""`
      : "Erstelle einen passenden, kurzen E-Mail-Entwurf zu diesem Betreff."
  ]
    .filter(Boolean)
    .join("\n");

  const body = await callGemini({ apiKey, model, prompt });
  return { subject: trimmedSubject, body };
}

export async function transcribeAudioWithGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  audioBase64,
  mimeType = "audio/webm"
}) {
  if (!audioBase64) {
    throw new Error("Keine Audiodaten aufgenommen.");
  }

  const cleanMime = String(mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const prompt =
    "Transkribiere diese Sprachaufnahme wortgetreu in der gesprochenen Sprache (Standard: Deutsch) mit sauberer Zeichensetzung. Gib ausschließlich den transkribierten Text zurück – ohne Anführungszeichen, ohne Zeitstempel und ohne Erklärungen. Falls nichts Verständliches gesprochen wurde, gib einen leeren Text zurück.";

  return callGemini({
    apiKey,
    model,
    parts: [
      { text: prompt },
      {
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64
        }
      }
    ]
  });
}

export async function listGeminiModels(apiKey) {
  const key = (apiKey || "").trim();
  if (!key) {
    throw new Error("NO_GEMINI_KEY");
  }

  const resp = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
    headers: { "x-goog-api-key": key }
  });
  const data = await resp.json().catch(() => ({}));

  if (!resp.ok) {
    throw new Error(data?.error?.message || `Modelle konnten nicht geladen werden (${resp.status}).`);
  }

  const models = (data.models || [])
    .filter(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent") &&
        String(m.name || "").includes("gemini")
    )
    .map((m) => ({
      id: String(m.name).replace(/^models\//, ""),
      displayName: m.displayName || String(m.name).replace(/^models\//, "")
    }));

  // Neueste / Flash-Modelle bevorzugt nach oben sortieren
  models.sort((a, b) => b.id.localeCompare(a.id));
  return models;
}
