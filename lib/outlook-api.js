/**
 * Myld – Microsoft Graph API v1.0 Client für Outlook / Microsoft 365
 * Unterstützt Abruf, Lesen, Markieren, Stern (Flag), Archivieren, Löschen, Undo, Antworten & Senden.
 */

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

async function graphFetch(accessToken, path, options = {}) {
  const resp = await fetch(`${GRAPH_BASE}${path}`, {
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

  if (resp.status === 202 || resp.status === 204) {
    return null;
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `Microsoft Graph Fehler (${resp.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchOutlookProfile(accessToken) {
  const data = await graphFetch(accessToken, "/me?$select=displayName,mail,userPrincipalName");
  return {
    email: data.mail || data.userPrincipalName,
    displayName: data.displayName || ""
  };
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

export async function fetchOutlookInbox(accessToken, account, maxResults = 25) {
  const select = [
    "id",
    "subject",
    "from",
    "bodyPreview",
    "body",
    "receivedDateTime",
    "isRead",
    "flag",
    "hasAttachments",
    "webLink",
    "conversationId"
  ].join(",");

  const [folderInfo, listData] = await Promise.all([
    graphFetch(accessToken, "/me/mailFolders/inbox?$select=unreadItemCount"),
    graphFetch(
      accessToken,
      `/me/mailFolders/inbox/messages?$top=${maxResults}&$orderby=receivedDateTime%20desc&$select=${select}`
    )
  ]);

  const unreadCount = Number(folderInfo?.unreadItemCount || 0);
  const rawMessages = listData?.value || [];

  const messages = rawMessages.map((msg) => {
    const senderName = msg.from?.emailAddress?.name || msg.from?.emailAddress?.address || "Unbekannter Absender";
    const senderEmail = msg.from?.emailAddress?.address || "";
    const timestamp = msg.receivedDateTime ? Date.parse(msg.receivedDateTime) : Date.now();
    const rawBody = msg.body?.content || msg.bodyPreview || "";
    const cleanBody =
      (msg.body?.contentType || "").toLowerCase() === "html"
        ? htmlToPlainText(rawBody)
        : rawBody.trim();

    return {
      id: msg.id,
      threadId: msg.conversationId || msg.id,
      accountId: account.id,
      provider: "outlook",
      sender: senderName,
      senderEmail,
      subject: msg.subject || "(Kein Betreff)",
      snippet: (msg.bodyPreview || "").trim(),
      body: cleanBody || (msg.bodyPreview || "").trim(),
      timestamp,
      time: formatMailTimestamp(timestamp),
      unread: !msg.isRead,
      starred: msg.flag?.flagStatus === "flagged",
      hasAttachment: Boolean(msg.hasAttachments),
      attachments: [],
      webUrl: msg.webLink || "https://outlook.live.com/mail/0/inbox",
      replies: []
    };
  });

  messages.sort((a, b) => b.timestamp - a.timestamp);
  return { unreadCount, messages };
}

export async function setOutlookReadState(accessToken, messageId, isUnread) {
  await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    body: JSON.stringify({ isRead: !isUnread })
  });
}

export async function setOutlookStarState(accessToken, messageId, isStarred) {
  await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    body: JSON.stringify({
      flag: { flagStatus: isStarred ? "flagged" : "notFlagged" }
    })
  });
}

export async function archiveOutlookMessage(accessToken, messageId) {
  const moved = await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}/move`, {
    method: "POST",
    body: JSON.stringify({ destinationId: "archive" })
  });
  return { newMessageId: moved?.id || messageId };
}

export async function restoreOutlookMessageToInbox(accessToken, messageId) {
  const moved = await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}/move`, {
    method: "POST",
    body: JSON.stringify({ destinationId: "inbox" })
  });
  return { newMessageId: moved?.id || messageId };
}

export async function deleteOutlookMessage(accessToken, messageId) {
  const moved = await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}/move`, {
    method: "POST",
    body: JSON.stringify({ destinationId: "deleteditems" })
  });
  return { newMessageId: moved?.id || messageId };
}

export async function replyOutlookMessage(accessToken, messageId, text) {
  await graphFetch(accessToken, `/me/messages/${encodeURIComponent(messageId)}/reply`, {
    method: "POST",
    body: JSON.stringify({ comment: text })
  });
}

export async function sendOutlookMessage(accessToken, { to, subject, text }) {
  await graphFetch(accessToken, "/me/sendMail", {
    method: "POST",
    body: JSON.stringify({
      message: {
        subject,
        body: {
          contentType: "Text",
          content: text
        },
        toRecipients: [
          {
            emailAddress: { address: to }
          }
        ]
      },
      saveToSentItems: true
    })
  });
}
