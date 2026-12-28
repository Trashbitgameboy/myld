/**
 * Myld – Gmail REST API v1 Client
 * Unterstützt Abruf, Lesen, Markieren, Stern, Archivieren, Löschen, Undo, Antworten & Senden.
 */

const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

async function gmailFetch(accessToken, path, options = {}) {
  const resp = await fetch(`${GMAIL_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  if (resp.status === 401) {
    throw new Error("AUTH_EXPIRED");
  }

  if (resp.status === 204) {
    return null;
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `Gmail API Fehler (${resp.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchGmailProfile(accessToken) {
  const data = await gmailFetch(accessToken, "/profile");
  return {
    email: data.emailAddress
  };
}

/**
 * Ermittelt den Absendernamen des Kontos:
 * 1. Primär über Google UserInfo (bei vorhandenem profile-Scope)
 * 2. Fallback über den From-Header der zuletzt gesendeten Gmail-Nachricht (klappt auch ohne Re-Login)
 */
export async function fetchGoogleDisplayName(accessToken, accountEmail = "") {
  try {
    const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (resp.ok) {
      const info = await resp.json().catch(() => ({}));
      if (info?.name && String(info.name).trim()) {
        return String(info.name).trim();
      }
    }
  } catch {
    // Fallback über gesendete Mails nutzen
  }

  try {
    const sentList = await gmailFetch(accessToken, "/messages?labelIds=SENT&maxResults=1");
    const firstId = sentList?.messages?.[0]?.id;
    if (!firstId) return "";
    const msg = await gmailFetch(
      accessToken,
      `/messages/${encodeURIComponent(firstId)}?format=metadata&metadataHeaders=From`
    );
    const fromVal = getHeader(msg?.payload?.headers || [], "From");
    const { sender, senderEmail } = parseFromHeader(fromVal);
    if (
      sender &&
      sender.toLowerCase() !== senderEmail.toLowerCase() &&
      sender.toLowerCase() !== String(accountEmail || "").toLowerCase()
    ) {
      return sender;
    }
  } catch {
    // Ignorieren – Nutzer kann Namen jederzeit manuell in den Einstellungen setzen
  }

  return "";
}

function decodeBase64UrlUtf8(input) {
  if (!input) return "";
  try {
    const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return "";
  }
}

function encodeBase64UrlUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  const chunks = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  const chunks = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(""));
}

function wrapBase64(b64) {
  return String(b64 || "").replace(/(.{76})/g, "$1\r\n");
}

function encodeMimeHeader(value) {
  if (/^[\x20-\x7E]*$/.test(value)) {
    return value;
  }
  return `=?UTF-8?B?${btoa(unescape(encodeURIComponent(value)))}?=`;
}

function htmlToPlainText(html) {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractBodyAndAttachments(payload) {
  let plainText = "";
  let htmlText = "";
  const attachments = [];

  function walk(part) {
    if (!part) return;
    if (part.filename && part.body?.attachmentId) {
      attachments.push({
        id: part.body.attachmentId,
        name: part.filename,
        size: Number(part.body.size || 0),
        mimeType: part.mimeType || "application/octet-stream"
      });
    }
    if (part.mimeType === "text/plain" && part.body?.data && !plainText) {
      plainText = decodeBase64UrlUtf8(part.body.data);
    } else if (part.mimeType === "text/html" && part.body?.data && !htmlText) {
      htmlText = decodeBase64UrlUtf8(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      part.parts.forEach(walk);
    }
  }

  walk(payload);

  if (!plainText && payload?.body?.data) {
    const raw = decodeBase64UrlUtf8(payload.body.data);
    if (payload.mimeType === "text/html") {
      htmlText = htmlText || raw;
      plainText = htmlToPlainText(raw);
    } else {
      plainText = raw;
    }
  }

  // HTML-Body auf max. 180 KB pro Mail begrenzen, damit der lokale Cache kompakt bleibt
  const safeHtml = htmlText ? htmlText.slice(0, 180000) : "";

  return {
    body: (plainText || htmlToPlainText(htmlText)).trim(),
    bodyHtml: safeHtml,
    attachments
  };
}

function parseFromHeader(fromHeader) {
  const raw = (fromHeader || "").trim();
  const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    const name = match[1].replace(/^["']|["']$/g, "").trim();
    const email = match[2].trim();
    return {
      sender: name || email,
      senderEmail: email
    };
  }
  return {
    sender: raw || "Unbekannter Absender",
    senderEmail: raw
  };
}

function getHeader(headers, name) {
  const target = name.toLowerCase();
  const found = (headers || []).find((h) => (h.name || "").toLowerCase() === target);
  return found ? found.value : "";
}

function formatMailTimestamp(ms) {
  if (!ms) return "";
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return "Gestern";
  }

  return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
}

export async function fetchGmailInbox(accessToken, account, maxResults = 25) {
  const [labelInfo, listData] = await Promise.all([
    gmailFetch(accessToken, "/labels/INBOX"),
    gmailFetch(accessToken, `/messages?labelIds=INBOX&maxResults=${maxResults}`)
  ]);

  const messageRefs = listData.messages || [];
  const unreadCount = Number(labelInfo?.messagesUnread || 0);

  if (messageRefs.length === 0) {
    return { unreadCount, messages: [] };
  }

  // Details parallel abrufen (begrenzt auf maxResults <= 25)
  const details = await Promise.all(
    messageRefs.map((ref) => gmailFetch(accessToken, `/messages/${encodeURIComponent(ref.id)}?format=full`))
  );

  const messages = details.map((msg) => {
    const headers = msg.payload?.headers || [];
    const { sender, senderEmail } = parseFromHeader(getHeader(headers, "From"));
    const subject = getHeader(headers, "Subject") || "(Kein Betreff)";
    const messageIdHeader = getHeader(headers, "Message-ID");
    const internalDate = Number(msg.internalDate || Date.now());
    const labels = msg.labelIds || [];
    const { body, bodyHtml, attachments } = extractBodyAndAttachments(msg.payload);

    return {
      id: msg.id,
      threadId: msg.threadId,
      messageIdHeader,
      accountId: account.id,
      provider: "gmail",
      sender,
      senderEmail,
      subject,
      snippet: htmlToPlainText(msg.snippet || ""),
      body: body || htmlToPlainText(msg.snippet || ""),
      bodyHtml,
      timestamp: internalDate,
      time: formatMailTimestamp(internalDate),
      unread: labels.includes("UNREAD"),
      starred: labels.includes("STARRED"),
      hasAttachment: attachments.length > 0,
      attachments,
      webUrl: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account.email)}#inbox/${encodeURIComponent(msg.id)}`,
      replies: []
    };
  });

  messages.sort((a, b) => b.timestamp - a.timestamp);
  return { unreadCount, messages };
}

export async function setGmailReadState(accessToken, messageId, isUnread) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify(
      isUnread ? { addLabelIds: ["UNREAD"] } : { removeLabelIds: ["UNREAD"] }
    )
  });
}

export async function setGmailStarState(accessToken, messageId, isStarred) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify(
      isStarred ? { addLabelIds: ["STARRED"] } : { removeLabelIds: ["STARRED"] }
    )
  });
}

export async function archiveGmailMessage(accessToken, messageId) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify({ removeLabelIds: ["INBOX"] })
  });
  return { newMessageId: messageId };
}

export async function unarchiveGmailMessage(accessToken, messageId) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify({ addLabelIds: ["INBOX"] })
  });
}

export async function trashGmailMessage(accessToken, messageId) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: "POST"
  });
  return { newMessageId: messageId };
}

export async function untrashGmailMessage(accessToken, messageId) {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/untrash`, {
    method: "POST"
  });
}

export async function fetchGmailAttachment(accessToken, messageId, attachmentId) {
  const data = await gmailFetch(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
  );
  const rawUrlB64 = String(data?.data || "");
  const stdB64 = rawUrlB64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = stdB64 + "=".repeat((4 - (stdB64.length % 4)) % 4);
  return { dataBase64: padded };
}

export async function sendGmailMessage(
  accessToken,
  { fromName = "", fromEmail = "", to, subject, text, threadId = null, inReplyTo = null, attachments = [] }
) {
  const headers = [];
  if (fromEmail) {
    const cleanName = String(fromName || "").trim();
    headers.push(cleanName ? `From: ${encodeMimeHeader(cleanName)} <${fromEmail}>` : `From: ${fromEmail}`);
  }
  headers.push(`To: ${to}`, `Subject: ${encodeMimeHeader(subject)}`, "MIME-Version: 1.0");
  if (inReplyTo) {
    headers.push(`In-Reply-To: ${inReplyTo}`);
    headers.push(`References: ${inReplyTo}`);
  }

  let mimeMessage = "";
  if (Array.isArray(attachments) && attachments.length > 0) {
    const boundary = `myld-mixed-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

    const parts = [
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(encodeBase64Utf8(text || ""))
    ];

    for (const att of attachments) {
      const safeName = encodeMimeHeader(String(att.name || "anhang").replace(/[\r\n"]/g, "_"));
      const safeMime = String(att.mimeType || "application/octet-stream").replace(/[\r\n;]/g, "");
      parts.push(
        `--${boundary}`,
        `Content-Type: ${safeMime}; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        "Content-Transfer-Encoding: base64",
        "",
        wrapBase64(att.dataBase64 || "")
      );
    }

    parts.push(`--${boundary}--`, "");
    mimeMessage = `${headers.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`;
  } else {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    mimeMessage = `${headers.join("\r\n")}\r\n\r\n${text || ""}`;
  }

  const raw = encodeBase64UrlUtf8(mimeMessage);
  const payload = threadId ? { raw, threadId } : { raw };

  await gmailFetch(accessToken, "/messages/send", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}
