import test from "node:test";
import assert from "node:assert/strict";
import {
  authForm,
  authScreen,
  retryScreen,
} from "../src/shared/auth-screen.js";
import { journalEntrance } from "../src/shared/public-home.js";

test("account modes share one entry layout, theme and public navigation", () => {
  const layouts = new Set();
  for (const mode of ["login", "register", "recover"]) {
    const html = authScreen({ mode });
    assert.equal(html.match(/<form\b/g)?.length, 1);
    assert.equal(html.match(/type="submit"/g)?.length, 1);
    assert.equal(html.match(/data-theme-picker/g)?.length, 1);
    assert.equal(html.match(/data-public-journal/g)?.length, 1);
    assert.match(html, /aria-labelledby="auth-title"/);
    assert.match(html, /autocomplete="username"/);
    assert.match(html, /id="auth-error" role="alert"/);
    layouts.add(html.replace(authForm({ mode }), ""));
  }
  assert.equal(layouts.size, 1);
});

test("registration and recovery expose the appropriate credentials and actions", () => {
  const login = authForm({ passkeys: true });
  assert.match(login, /autocomplete="current-password"/);
  assert.match(login, /id="to-login" aria-pressed="true"/);
  assert.match(login, /id="passkey-login"/);
  assert.doesNotMatch(login, /id="passkey-login"[^>]*hidden/);
  assert.match(authForm(), /id="passkey-login"[^>]*hidden/);
  const signup = authForm({ mode: "register" });
  assert.match(signup, /id="to-register" aria-pressed="true"/);
  assert.match(signup, /aria-describedby="username-hint"/);
  assert.doesNotMatch(signup, /id="recovery-key"|id="passkey-login"/);
  const reset = authForm({ mode: "recover", registration: false });
  assert.match(reset, /id="recovery-key"[^>]+required/);
  assert.match(reset, /Back to sign in/);
  for (const form of [signup, reset]) {
    assert.match(form, /autocomplete="new-password" minlength="12"/);
    assert.match(form, /aria-describedby="password-hint"/);
  }
  assert.equal(
    authForm({ mode: "register", registration: false }),
    authForm({ registration: false }),
  );
  assert.doesNotMatch(
    authForm({ registration: false }),
    /to-register|Create account/,
  );
});

test("server entry waits for hydration and escapes deep links and public story titles", () => {
  const html = authScreen({
    pending: true,
    hash: "#/explore?symbol=%3Cimg%3E",
    journal: journalEntrance({ slug: "x/y", title: "A <script> & B" }),
  });
  assert.match(html, /data-initial-login/);
  assert.match(html, /type="submit" disabled/);
  assert.match(html, /Continue your research on &lt;img&gt;/);
  assert.match(html, /x%2Fy/);
  assert.match(html, /A &lt;script&gt; &amp; B/);
  assert.doesNotMatch(html, /<script>|<img>/);
});

test("interrupted startup and workspace views offer safe, relevant recovery actions", () => {
  const start = retryScreen("<unexpected>");
  assert.match(start, /role="alert">&lt;unexpected&gt;/);
  assert.match(start, /id="retry-start"/);
  assert.doesNotMatch(start, /auth-form|export-view/);
  const workspace = retryScreen("Try again", true);
  for (const id of ["retry-view", "home-view", "export-view"])
    assert.ok(workspace.includes('id="' + id + '"'));
});
