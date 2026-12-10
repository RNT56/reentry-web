import { parseRoute, routeParams } from "../app/router.js";
import { themePicker } from "./theme.js";
import { brandMark } from "./brand.js";
import { icon } from "./icons.js";
import { esc } from "./format.js";

export const authFooter = `<p class="auth-footer"><a href="/globe">Open Global Intelligence Globe ${icon("arrow")}</a> · <a href="/journal">Read the investment journal ${icon("arrow")}</a></p>`;

export function authIntent(hash) {
  const { page } = parseRoute(hash);
  const params = routeParams(hash);
  if (page === "globe")
    return "Sign in to map your personal portfolio onto the Global Intelligence Globe.";
  if (page === "journal" && params.has("article"))
    return "Sign in to take this edition into your private scenarios.";
  if (page === "politics")
    return "Sign in to continue to the disclosure record.";
  if (page === "explore" && params.has("symbol"))
    return (
      "Sign in to continue your research on " + esc(params.get("symbol")) + "."
    );
  return "";
}

export function authScreen({
  mode = "login",
  hash = "",
  registration = true,
  passkeys = false,
  journal = "",
  pending = false,
} = {}) {
  const home = !hash && mode === "login";
  const intent = authIntent(hash);
  return `<main class="auth-shell"${pending ? " data-initial-login" : ""}>${themePicker()}<div class="auth-brand">${brandMark()}reentry</div><section class="auth-card"><h1>${mode === "register" ? "Create account." : mode === "recover" ? "Recover account." : "Sign in"}</h1>${intent ? `<p class="sub">${intent}</p>` : ""}${mode === "login" ? `<button class="secondary passkey-login" id="passkey-login" ${!passkeys ? "disabled" : ""}>${icon("passkey")}<span>Continue with passkey</span></button><div class="auth-or">or use your password</div>` : ""}<form id="auth-form" method="post"><div class="field"><label for="username">Username</label><input id="username" name="username" enterkeyhint="next" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9_]{3,32}" minlength="3" maxlength="32" placeholder="Your username" required></div>${mode === "recover" ? '<div class="field"><label for="recovery-key">Recovery key</label><input id="recovery-key" name="recoveryKey" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" required></div>' : ""}<div class="field"><label for="password">${mode === "recover" ? "New password" : "Password"}</label><div class="password-field"><input id="password" name="password" type="password" enterkeyhint="go" autocomplete="${mode === "login" ? "current-password" : "new-password"}" minlength="${mode === "login" ? 1 : 12}" maxlength="128" placeholder="${mode === "login" ? "Your password" : "At least 12 characters"}" required><button type="button" id="show-password" aria-label="Show password" aria-pressed="false">${icon("eye")}</button></div></div><p class="error" id="auth-error" role="alert"></p><button class="primary auth-submit" type="submit"${pending ? " disabled" : ""}>${mode === "register" ? "Create account" : mode === "recover" ? "Recover account" : "Sign in"} ${icon("arrow")}</button></form><div class="auth-links">${mode === "login" ? `${registration ? '<button class="link" id="to-register">Create an account</button>' : ""}<button class="link" id="to-recover">Lost access?</button>` : '<button class="link" id="to-login">Back to sign in</button>'}</div></section>${home ? "" : authFooter}${home ? journal : ""}</main>`;
}
