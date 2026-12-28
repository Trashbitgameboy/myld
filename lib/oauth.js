/**
 * Myld – OAuth2-Helfer für mehrere Gmail- (Google) und Outlook-Konten (Microsoft Graph)
 * über chrome.identity.launchWebAuthFlow (kompatibel mit Chrome, Edge und Brave).
 */

import { upsertAccount } from "./storage.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send"
].join(" ");

const MICROSOFT_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "Mail.ReadWrite",
  "Mail.Send"
].join(" ");

export function getRedirectUri() {
  return chrome.identity.getRedirectURL();
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function generatePkce() {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);

  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const challenge = base64UrlEncode(new Uint8Array(digest));

  return { verifier, challenge };
}

function generateState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

function launchAuth(url, interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow({ url, interactive }, (redirectUrl) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!redirectUrl) {
        reject(new Error("Anmeldung wurde abgebrochen."));
        return;
      }
      resolve(redirectUrl);
    });
  });
}

function parseCallbackParams(redirectUrl) {
  const url = new URL(redirectUrl);
  const queryParams = new URLSearchParams(url.search);
  const hashParams = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  return {
    get(key) {
      return queryParams.get(key) ?? hashParams.get(key);
    }
  };
}

/**
 * Verbindet ein Google-/Gmail-Konto.
 * - Mit Client Secret: Authorization Code + PKCE (liefert dauerhaften Refresh-Token).
 * - Ohne Client Secret: Token-Flow (funktioniert direkt mit Client-ID, stiller Refresh).
 */
export async function connectGoogleAccount(settings) {
  const clientId = (settings.googleClientId || "").trim();
  const clientSecret = (settings.googleClientSecret || "").trim();

  if (!clientId) {
    throw new Error("Bitte hinterlege zuerst deine Google OAuth2 Client-ID in den Einstellungen.");
  }

  const redirectUri = getRedirectUri();
  const state = generateState();

  if (clientSecret) {
    const pkce = await generatePkce();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES,
      access_type: "offline",
      prompt: "consent select_account",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      state
    });

    const callbackUrl = await launchAuth(`${GOOGLE_AUTH_URL}?${params.toString()}`, true);
    const cb = parseCallbackParams(callbackUrl);

    if (cb.get("error")) {
      throw new Error(`Google-Anmeldung fehlgeschlagen: ${cb.get("error")}`);
    }
    if (cb.get("state") !== state) {
      throw new Error("Ungültiger OAuth-State bei Google-Anmeldung.");
    }

    const code = cb.get("code");
    if (!code) {
      throw new Error("Kein Autorisierungscode von Google erhalten.");
    }

    const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: pkce.verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri
      })
    });

    const tokenData = await tokenResp.json();
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || "Google Token-Tausch fehlgeschlagen.");
    }

    return {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000
    };
  }

  // Fallback ohne Client Secret: OAuth2 Token Flow
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "token",
    scope: GOOGLE_SCOPES,
    prompt: "select_account",
    state
  });

  const callbackUrl = await launchAuth(`${GOOGLE_AUTH_URL}?${params.toString()}`, true);
  const cb = parseCallbackParams(callbackUrl);

  if (cb.get("error")) {
    throw new Error(`Google-Anmeldung fehlgeschlagen: ${cb.get("error")}`);
  }
  if (cb.get("state") !== state) {
    throw new Error("Ungültiger OAuth-State bei Google-Anmeldung.");
  }

  const accessToken = cb.get("access_token");
  if (!accessToken) {
    throw new Error("Kein Access-Token von Google erhalten.");
  }

  return {
    accessToken,
    refreshToken: null,
    expiresAt: Date.now() + (Number(cb.get("expires_in")) || 3600) * 1000
  };
}

/**
 * Verbindet ein Outlook- / Microsoft-365-Konto via Authorization Code + PKCE (SPA-Client, kein Secret nötig).
 */
export async function connectMicrosoftAccount(settings) {
  const clientId = (settings.microsoftClientId || "").trim();
  const tenant = (settings.microsoftTenantId || "common").trim() || "common";

  if (!clientId) {
    throw new Error("Bitte hinterlege zuerst deine Microsoft Entra Client-ID in den Einstellungen.");
  }

  const redirectUri = getRedirectUri();
  const state = generateState();
  const pkce = await generatePkce();

  const authBase = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`;
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: MICROSOFT_SCOPES,
    prompt: "select_account",
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
    state
  });

  const callbackUrl = await launchAuth(`${authBase}?${params.toString()}`, true);
  const cb = parseCallbackParams(callbackUrl);

  if (cb.get("error")) {
    throw new Error(cb.get("error_description") || `Microsoft-Anmeldung fehlgeschlagen: ${cb.get("error")}`);
  }
  if (cb.get("state") !== state) {
    throw new Error("Ungültiger OAuth-State bei Microsoft-Anmeldung.");
  }

  const code = cb.get("code");
  if (!code) {
    throw new Error("Kein Autorisierungscode von Microsoft erhalten.");
  }

  const tokenResp = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: pkce.verifier,
      scope: MICROSOFT_SCOPES
    })
  });

  const tokenData = await tokenResp.json();
  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || "Microsoft Token-Tausch fehlgeschlagen.");
  }

  return {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || null,
    expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000
  };
}

async function refreshGoogleToken(account, settings) {
  const clientId = (settings.googleClientId || "").trim();
  const clientSecret = (settings.googleClientSecret || "").trim();

  if (account.refreshToken && clientId && clientSecret) {
    const resp = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: account.refreshToken,
        grant_type: "refresh_token"
      })
    });

    const data = await resp.json();
    if (!resp.ok || !data.access_token) {
      throw new Error("AUTH_EXPIRED");
    }

    const updated = {
      ...account,
      accessToken: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      authError: null
    };
    await upsertAccount(updated);
    return updated.accessToken;
  }

  // Versuch eines stillen Token-Refreshes ohne UI
  if (clientId) {
    try {
      const redirectUri = getRedirectUri();
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "token",
        scope: GOOGLE_SCOPES,
        prompt: "none",
        login_hint: account.email
      });
      const callbackUrl = await launchAuth(`${GOOGLE_AUTH_URL}?${params.toString()}`, false);
      const cb = parseCallbackParams(callbackUrl);
      const accessToken = cb.get("access_token");
      if (accessToken) {
        const updated = {
          ...account,
          accessToken,
          expiresAt: Date.now() + (Number(cb.get("expires_in")) || 3600) * 1000,
          authError: null
        };
        await upsertAccount(updated);
        return updated.accessToken;
      }
    } catch {
      // Stiller Refresh nicht möglich -> Nutzer muss neu anmelden
    }
  }

  throw new Error("AUTH_EXPIRED");
}

async function refreshMicrosoftToken(account, settings) {
  const clientId = (settings.microsoftClientId || "").trim();
  const tenant = (settings.microsoftTenantId || "common").trim() || "common";

  if (!account.refreshToken || !clientId) {
    throw new Error("AUTH_EXPIRED");
  }

  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
  const resp = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: account.refreshToken,
      scope: MICROSOFT_SCOPES
    })
  });

  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error("AUTH_EXPIRED");
  }

  const updated = {
    ...account,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || account.refreshToken,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    authError: null
  };
  await upsertAccount(updated);
  return updated.accessToken;
}

/**
 * Stellt sicher, dass für das angegebene Konto ein gültiger Access-Token vorliegt.
 */
export async function ensureValidAccessToken(account, settings) {
  const bufferMs = 60 * 1000;
  if (account.accessToken && account.expiresAt && account.expiresAt > Date.now() + bufferMs) {
    return account.accessToken;
  }

  if (account.provider === "gmail") {
    return refreshGoogleToken(account, settings);
  }
  if (account.provider === "outlook") {
    return refreshMicrosoftToken(account, settings);
  }
  throw new Error(`Unbekannter Provider: ${account.provider}`);
}
