import { authScreen, authForm, authIntent } from "../../shared/auth-screen.js";
import { esc } from "../../shared/format.js";
import { request } from "../../shared/http.js";
import { icon } from "../../shared/ui.js";
import { homeTitle } from "../../shared/public-home.js";
import { motionStudy } from "../../shared/motion-study.js";
const browserSupportsWebAuthn = () =>
  typeof globalThis.PublicKeyCredential === "function";
let publicJournal;
export function showAuth(onAuthenticated, registration = true) {
  const app = document.querySelector("#app");
  publicJournal ||= app.querySelector("[data-public-journal]");
  const hash = location.hash;
  const passkeys = browserSupportsWebAuthn();
  const hydrate = app.querySelector("[data-initial-login]");
  if (hydrate) {
    hydrate.removeAttribute("data-initial-login");
    if (registration !== !!hydrate.querySelector("#to-register")) {
      hydrate.querySelector(".auth-card").innerHTML = authForm({
        hash,
        registration,
        passkeys,
      });
    } else {
      hydrate.querySelector(".auth-intent").innerHTML = authIntent(hash);
      hydrate.querySelector(".auth-submit").disabled = false;
      hydrate.querySelector("#passkey-login").hidden = !passkeys;
    }
  } else {
    app.innerHTML = authScreen({ hash, registration, passkeys });
    if (publicJournal)
      app.querySelector("[data-public-journal]").replaceWith(publicJournal);
  }
  const content = app.querySelector(".auth-content");
  const card = content.querySelector(".auth-card");
  const world = motionStudy("hill");
  if (world) content.append(world);
  function openMode(mode, first = false) {
    document.title =
      mode === "login" && !hash
        ? homeTitle
        : (mode === "register"
            ? "Create account"
            : mode === "recover"
              ? "Recover account"
              : "Sign in") + " · Reentry";
    if (!first) {
      const username = card.querySelector("#username").value;
      card.innerHTML = authForm({ mode, hash, registration, passkeys });
      card.querySelector("#username").value = username;
      card.querySelector("#username").focus({ preventScroll: true });
    }
    bindAuthForm(card, mode, onAuthenticated, openMode);
  }
  openMode("login", true);
}

function bindAuthForm(card, mode, onAuthenticated, openMode) {
  const $ = (s) => card.querySelector(s);
  function setBusy(busy) {
    card.setAttribute("aria-busy", String(busy));
    for (const button of card.querySelectorAll("button"))
      button.disabled = busy;
  }
  const password = $("#password"),
    toggle = $("#show-password");
  for (const selector of ["#username", "#recovery-key"]) {
    const input = $(selector);
    if (input)
      input.onkeydown = (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        ((selector === "#username" && $("#recovery-key")) || password).focus();
      };
  }
  toggle.onpointerdown = (event) => {
    // Keep an active software keyboard and caret while revealing the password.
    if (document.activeElement === password) event.preventDefault();
  };
  toggle.onclick = () => {
    const editing = document.activeElement === password;
    const selection = [
      password.selectionStart,
      password.selectionEnd,
      password.selectionDirection,
    ];
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    if (editing) {
      password.focus({ preventScroll: true });
      password.setSelectionRange(...selection);
    }
    $("#show-password").innerHTML = icon(visible ? "eyeOff" : "eye");
    $("#show-password").setAttribute("aria-pressed", String(visible));
    $("#show-password").setAttribute(
      "aria-label",
      visible ? "Hide password" : "Show password",
    );
  };
  for (const m of ["login", "register", "recover"])
    if ($("#to-" + m))
      $("#to-" + m).onclick = () => {
        if (m !== mode) openMode(m);
      };
  $("#auth-form").onsubmit = async (e) => {
    e.preventDefault();
    if (card.getAttribute("aria-busy") === "true") return;
    setBusy(true);
    $("#auth-error").textContent = "";
    try {
      const data = await request(
        "/api/auth/" + mode,
        "POST",
        Object.fromEntries(new FormData(e.target)),
      );
      if (data.recoveryKey)
        showRecovery(card, data.recoveryKey, () =>
          onAuthenticated(data.user, true),
        );
      else await onAuthenticated(data.user, false);
    } catch (err) {
      $("#auth-error").textContent = err.message;
      setBusy(false);
    }
  };
  if ($("#passkey-login"))
    $("#passkey-login").onclick = async () => {
      setBusy(true);
      $("#auth-error").textContent = "";
      try {
        const [optionsJSON, { startAuthentication }] = await Promise.all([
          request("/api/auth/passkeys/login-options", "POST", {}),
          import("@simplewebauthn/browser"),
        ]);
        const credential = await startAuthentication({ optionsJSON }),
          data = await request("/api/auth/passkeys/login", "POST", {
            credential,
          });
        await onAuthenticated(data.user, false);
      } catch (e) {
        $("#auth-error").textContent = passkeyMessage(e);
        setBusy(false);
      }
    };
}
function passkeyMessage(e) {
  return e.name === "NotAllowedError"
    ? "Passkey cancelled. Try again or use your password."
    : e.message || "Passkey unavailable on this device.";
}
function showRecovery(card, key, done) {
  document.title = "Save recovery key · Reentry";
  card.removeAttribute("aria-busy");
  card.classList.add("recovery-card");
  card.innerHTML = `<h1 id="auth-title" tabindex="-1">Save your recovery key</h1><p class="sub">This key appears only once. Store it privately to recover access to your account.</p><code class="recovery-key">${esc(key)}</code><button class="secondary" id="download-key">${icon("download")} Download recovery key</button><label class="check-row"><input type="checkbox" id="key-saved"> I’ve saved my recovery key</label><button class="primary auth-submit" id="continue-key" disabled>Continue ${icon("arrowRight")}</button>`;
  card.querySelector("h1").focus();
  document.querySelector("#download-key").onclick = () =>
    download(
      "reentry-recovery-key.txt",
      `Reentry recovery key\n\n${key}\n\nKeep this private. It can reset your password and revoke passkeys.\n`,
    );
  document.querySelector("#key-saved").onchange = (e) =>
    (document.querySelector("#continue-key").disabled = !e.target.checked);
  document.querySelector("#continue-key").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await done();
    } catch (error) {
      let status = button.parentElement.querySelector('[role="alert"]');
      if (!status) {
        status = document.createElement("p");
        status.setAttribute("role", "alert");
        button.before(status);
      }
      status.textContent = error.message;
      button.disabled = false;
    }
  };
}
export function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function accountCard(user) {
  return `<section class="panel settings-card account-card"><div class="account-heading"><span class="account-avatar">${esc(user.username[0].toUpperCase())}</span><div><h2>${esc(user.username)}</h2></div></div><div class="account-actions"><button class="secondary" id="passkeys"><span class="account-action-label">${icon("passkey")} Passkeys</span>${icon("arrow")}</button><button class="secondary" id="change-password"><span class="account-action-label">${icon("lock")} Change password</span>${icon("arrow")}</button><button class="secondary" id="sign-out">Sign out ${icon("logout")}</button><div class="account-session-actions"><button class="link" id="sign-out-all">Sign out all devices</button><p class="account-helper">Ends every signed-in session, including this device.</p></div></div></section>`;
}
export function bindAccount({ modal, close, toast, onLogout }) {
  document.querySelector("#sign-out").onclick = () => onLogout(false);
  document.querySelector("#sign-out-all").onclick = () => {
    modal(`<h2>Sign out on all devices?</h2>
      <p class="account-helper">This ends every session, including this one. You’ll need to sign in again on each device.</p>
      <div class="actions"><button type="button" class="secondary" data-keep-sessions>Cancel</button>
      <button type="button" class="secondary" data-end-sessions>Sign out all devices</button></div>`);
    document.querySelector("[data-keep-sessions]").onclick = close;
    document.querySelector("[data-end-sessions]").onclick = () => {
      close();
      onLogout(true);
    };
  };
  document.querySelector("#change-password").onclick = () => {
    modal(
      `<h2>Change password</h2><p class="account-helper" id="password-effect">Saving a new password signs out your other sessions.</p><form id="password-form"><div class="field"><label for="current-password">Current password</label><input id="current-password" name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required></div><div class="field"><label for="new-password">New password</label><input id="new-password" name="password" aria-describedby="password-effect" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></div><p class="error" id="pw-error" role="alert"></p><div class="actions"><button class="primary">Save password</button></div></form>`,
    );
    document.querySelector("#password-form").onsubmit = async (e) => {
      e.preventDefault();
      const b = e.target.querySelector("button");
      b.disabled = true;
      try {
        await request(
          "/api/auth/password",
          "POST",
          Object.fromEntries(new FormData(e.target)),
        );
        close();
        toast("Password updated. Other sessions signed out.");
      } catch (err) {
        document.querySelector("#pw-error").textContent = err.message;
        b.disabled = false;
      }
    };
  };
  document.querySelector("#passkeys").onclick = () =>
    openPasskeys({ modal, close, toast });
}
export async function openPasskeys({ modal, close, toast }) {
  let data;
  try {
    data = await request("/api/auth/passkeys");
  } catch (e) {
    toast(e.message);
    return;
  }
  modal(
    `<h2>Your passkeys</h2><div class="passkey-list">${data.passkeys.map((k) => `<div class="row lot-row"><div><b>${esc(k.name)}</b><span class="small">Added ${new Date(k.created_at).toLocaleDateString()}</span></div><button class="link" data-key-remove="${esc(k.id)}">Remove</button></div>`).join("") || '<p class="note">No passkeys</p>'}</div><div class="field"><label for="passkey-name">Passkey name</label><input id="passkey-name" maxlength="60" value="My device"></div><div id="passkey-error" class="error" role="alert"></div><div class="actions"><button class="primary" id="add-passkey" ${!browserSupportsWebAuthn() ? "disabled" : ""}>${icon("passkey")} Add passkey ${icon("arrow")}</button></div>`,
  );
  const reverify = (retry) => {
    close();
    modal(
      `<h2>Verify it’s you</h2><p class="account-helper">Enter your password to manage passkeys.</p><form id="reauth"><label for="verify-password">Password</label><input id="verify-password" name="password" type="password" autocomplete="current-password" required><p id="reauth-error" class="error" role="alert"></p><div class="actions"><button class="primary">Continue</button></div></form>`,
    );
    document.querySelector("#reauth").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await request(
          "/api/auth/verify-password",
          "POST",
          Object.fromEntries(new FormData(e.target)),
        );
        close();
        await retry();
      } catch (err) {
        document.querySelector("#reauth-error").textContent = err.message;
      }
    };
  };
  document.querySelector("#add-passkey").onclick = async () => {
    const b = document.querySelector("#add-passkey"),
      name = document.querySelector("#passkey-name").value;
    b.disabled = true;
    try {
      const [optionsJSON, { startRegistration }] = await Promise.all([
        request("/api/auth/passkeys/register-options", "POST", {}),
        import("@simplewebauthn/browser"),
      ]);
      const credential = await startRegistration({ optionsJSON });
      await request("/api/auth/passkeys/register", "POST", {
        credential,
        name,
      });
      close();
      toast("Passkey added.");
      await openPasskeys({ modal, close, toast });
    } catch (e) {
      if (e.status === 403) {
        reverify(() => openPasskeys({ modal, close, toast }));
        return;
      }
      document.querySelector("#passkey-error").textContent = passkeyMessage(e);
      b.disabled = false;
    }
  };
  document.querySelectorAll("[data-key-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.keyRemove;
        close();
        modal(
          `<h2>Remove this passkey?</h2><p class="account-helper">${esc(data.passkeys.find((key) => key.id === id)?.name || "This passkey")} will stop signing in to this account.</p><p class="error" id="remove-key-error"></p><div class="actions"><button class="secondary" id="keep-key">Keep</button><button class="danger" id="remove-key">Remove</button></div>`,
        );
        document.querySelector("#keep-key").onclick = () => {
          close();
          openPasskeys({ modal, close, toast });
        };
        document.querySelector("#remove-key").onclick = async () => {
          try {
            await request(
              "/api/auth/passkeys/" + encodeURIComponent(id),
              "DELETE",
            );
            close();
            openPasskeys({ modal, close, toast });
          } catch (e) {
            if (e.status === 403) {
              reverify(() => openPasskeys({ modal, close, toast }));
              return;
            }
            document.querySelector("#remove-key-error").textContent = e.message;
          }
        };
      }),
  );
}
