import { parseRoute, routeParams } from "../app/router.js";
import { themePicker } from "./theme.js";
import { brandMark } from "./brand.js";
import { icon } from "./icons.js";
import { esc } from "./format.js";

import { journalEntrance } from "./public-home.js";

export function authIntent(hash) {
  const { page } = parseRoute(hash);
  const params = routeParams(hash);
  if (page === "globe") return "Connect your portfolio to the Globe.";
  if (page === "journal" && params.has("article"))
    return "Continue to your private scenarios.";
  if (page === "politics") return "Continue to the disclosure record.";
  if (page === "explore" && params.has("symbol"))
    return "Continue your research on " + esc(params.get("symbol")) + ".";
  return "";
}

export function authForm({
  mode = "login",
  registration = true,
  hash = "",
  passkeys = false,
  pending = false,
} = {}) {
  const signup = registration && mode === "register";
  const reset = mode === "recover";
  const login = !signup && !reset;
  const title = reset
    ? "Recover account"
    : signup
      ? "Create account"
      : "Sign in";
  const intent = reset
    ? "Enter your recovery key and choose a new password."
    : authIntent(hash);
  return `<h1 id="auth-title" ${registration && !reset ? 'class="sr-only"' : ""}>${title}</h1>
    ${
      registration && !reset
        ? `<div class="auth-switch" role="group" aria-label="Account access">
      <button type="button" id="to-login" aria-pressed="${login}">Sign in</button>
      <button type="button" id="to-register" aria-pressed="${signup}">Create account</button>
    </div>`
        : ""
    }
    <p class="auth-intent">${intent}</p>
    <form id="auth-form" method="post">
      <div class="field">
        <div class="auth-field-label"><label for="username">Username</label>${signup ? '<span class="auth-hint" id="username-hint">3–32 letters, numbers or _</span>' : ""}</div>
        <input id="username" name="username" enterkeyhint="next" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9_]{3,32}" minlength="3" maxlength="32" ${signup ? 'aria-describedby="username-hint"' : ""} required>
      </div>
      ${
        reset
          ? `<div class="field"><label for="recovery-key">Recovery key</label>
        <input id="recovery-key" name="recoveryKey" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" required></div>`
          : ""
      }
      <div class="field">
        <div class="auth-password-label"><label for="password">${reset ? "New password" : "Password"}</label>
          ${login ? '<button type="button" class="link" id="to-recover">Lost access?</button>' : '<span class="auth-hint" id="password-hint">At least 12 characters</span>'}</div>
        <div class="password-field">
          <input id="password" name="password" type="password" enterkeyhint="go" autocomplete="${login ? "current-password" : "new-password"}" minlength="${login ? 1 : 12}" maxlength="128" ${login ? "" : 'aria-describedby="password-hint"'} required>
          <button type="button" id="show-password" aria-label="Show password" aria-pressed="false">${icon("eye")}</button>
        </div>
      </div>
      <p class="error" id="auth-error" role="alert"></p>
      <button class="primary auth-submit" type="submit"${pending ? " disabled" : ""}>${title} ${icon("arrowRight")}</button>
    </form>
    ${login ? `<button class="secondary passkey-login" id="passkey-login" type="button" ${passkeys ? "" : "hidden"}>${icon("passkey")} Continue with passkey</button>` : ""}
    ${reset ? `<button class="link" type="button" id="to-login">${icon("arrowLeft")} Back to sign in</button>` : ""}`;
}

export function authScreen(options = {}) {
  return entryLayout(authForm(options), options);
}

export function retryScreen(message, workspace = false) {
  return entryLayout(
    `<h1 id="auth-title">${workspace ? "This view couldn’t load" : "Connection paused"}</h1>
      <p class="sub" role="alert">${esc(message)}</p>
      <button class="primary" id="${workspace ? "retry-view" : "retry-start"}">Retry</button>
      ${workspace ? '<div class="retry-actions"><button class="secondary" id="home-view">Portfolio</button><button class="secondary" id="export-view">Export data</button></div>' : ""}`,
  );
}

function entryLayout(content, { pending, journal } = {}) {
  return `<main class="auth-shell auth-entry"${pending ? " data-initial-login" : ""}>
    <header class="auth-head">
      <div class="auth-brand">${brandMark()}reentry</div>
      ${themePicker()}
    </header>
    <div class="auth-content">
      <section class="auth-card" aria-labelledby="auth-title">${content}</section>
    </div>
    ${journal || journalEntrance()}
  </main>`;
}
