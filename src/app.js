import { initialRoute, routeParams, workspaceURL } from "./app/router.js";
import { loadRoute, prepareDestination } from "./app/route-modules.js";
import { showAuth } from "./features/identity/session.js";
import { retryScreen } from "./shared/auth-screen.js";
import {
  globeLoadingSkeleton,
  preloadWorldAtlas,
} from "./shared/globe-skeleton.js";
import { request } from "./shared/http.js";
import { installTheme, themePicker } from "./shared/theme.js";
import { icon, logo } from "./shared/ui.js";
import { mountWebApp } from "./shared/web-app.js";
import { mountViewport } from "./shared/viewport.js";

const app = document.querySelector("#app");
installTheme();
mountViewport(app);
mountWebApp();
let signedIn,
  styles,
  activeUser = null,
  lastSession = null,
  publicGlobe = null,
  publicGlobeToken = 0;

function isPublicGlobeHash(hash = location.hash) {
  return /^#\/?globe(?:$|\?)/.test(hash || "");
}

function destroyPublicGlobe() {
  publicGlobeToken++;
  publicGlobe?.destroy?.();
  publicGlobe = null;
}

function workspaceStyles() {
  const href = app.dataset.workspaceCss || "/style.css";
  if (
    [...document.styleSheets].some(
      (sheet) => sheet.href === new URL(href, location.href).href,
    )
  )
    return;
  return (styles ||= new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      styles = null;
      reject(Error("Workspace styles could not be loaded."));
    };
    document.head.append(link);
  }));
}

async function enter(user, newAccount = false) {
  destroyPublicGlobe();
  activeUser = user;
  prepareDestination(initialRoute(user, newAccount), user);
  const [workspace, portfolio] = await Promise.all([
    import("./app/workspace.js"),
    request("/api/portfolio", "GET", undefined, { ownerId: user.id }),
    workspaceStyles(),
  ]);
  signedIn ||= workspace.startWorkspace(boot);
  await signedIn(user, newAccount, portfolio);
}

function openGuestAuth(session = lastSession) {
  destroyPublicGlobe();
  showAuth(enter, session?.registration ?? true);
}

async function enterPublicGlobe(session = lastSession) {
  const token = ++publicGlobeToken;
  publicGlobe?.destroy?.();
  publicGlobe = null;
  document.title = "Globe · Reentry";

  const renderPublicShell = () => {
    app.innerHTML = `<div class="shell" data-view="globe">
      <a class="workspace-skip" href="#workspace-content">Skip to globe</a>
      <header class="app-header">
        <a class="brand" href="#/globe" aria-label="Reentry Global Intelligence">${logo()}<span>reentry</span></a>
        <nav class="nav" aria-label="Public navigation">
          <a href="#/globe" class="active" aria-current="page"><i class="nav-selection" aria-hidden="true"></i>${icon("globe")}<span>Globe</span></a>
          <a href="/journal">${icon("journal")}<span>Journal</span></a>
          <a href="/buyback-calculator">${icon("portfolio")}<span>Buybacks</span></a>
        </nav>
        <div class="header-right">
          ${themePicker()}
          <button type="button" class="account-username" id="public-globe-signin" aria-label="Sign in to map your portfolio">${icon("sliders")}<span>Sign in</span></button>
        </div>
      </header>
      <main id="workspace-content" tabindex="-1" class="workspace-main">
        <section id="globe-workspace" class="globe-workspace">${globeLoadingSkeleton("Loading 3D observatory…", 24)}</section>
      </main>
    </div>`;
    const signInBtn = app.querySelector("#public-globe-signin");
    if (signInBtn) signInBtn.onclick = () => openGuestAuth(session);
  };

  try {
    // Kick off styles, Three.js globe chunk, live overview, and 50m world atlas in parallel
    const routePromise = loadRoute("globe");
    // A style error or early navigation can supersede this import.
    routePromise.catch(() => {});
    const overviewPromise = request("/api/globe/overview").catch(() => null);
    preloadWorldAtlas().catch(() => {});

    await workspaceStyles();
    if (token !== publicGlobeToken || activeUser) return;
    // Mount the real shared header + high-fidelity globe skeleton immediately
    renderPublicShell();

    const [{ mountGlobe }, initialPage] = await Promise.all([
      routePromise,
      overviewPromise,
    ]);
    if (token !== publicGlobeToken || activeUser) return;
    const writeContext = (page, values = {}, { replace = true } = {}) => {
      const next = workspaceURL(page, values);
      if (location.hash === next) return;
      if (replace) history.replaceState(history.state, "", next);
      else location.hash = next;
    };
    publicGlobe = mountGlobe(app.querySelector("#globe-workspace"), {
      initialPage,
      params: routeParams(location.hash),
      writeContext,
      authenticated: false,
      onSignIn: () => openGuestAuth(session),
    });
  } catch (error) {
    if (token !== publicGlobeToken || activeUser) return;
    app.innerHTML = retryScreen(error.message);
    app.querySelector("#retry-start").onclick = () => enterPublicGlobe(session);
  }
}

// Keep the public link usable without JavaScript and avoid a second document
// and session check when entering the Globe from the account screen.
app.addEventListener("click", (event) => {
  if (
    activeUser ||
    !lastSession ||
    event.defaultPrevented ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !event.target.closest?.('[data-public-journal] a[href="/globe"]')
  )
    return;
  event.preventDefault();
  if (isPublicGlobeHash()) enterPublicGlobe(lastSession);
  else location.hash = "#/globe";
});

window.addEventListener("hashchange", () => {
  if (activeUser || !lastSession) return;
  if (isPublicGlobeHash(location.hash)) {
    if (!publicGlobe) enterPublicGlobe(lastSession);
  } else if (publicGlobe || app.querySelector("#auth-form, #globe-workspace")) {
    openGuestAuth(lastSession);
  }
});

async function boot(session) {
  const fromDocument = !!session;
  activeUser = null;
  try {
    session ||= await request("/api/auth/me");
    lastSession = session;
    if (session.user) await enter(session.user);
    else if (isPublicGlobeHash(location.hash)) await enterPublicGlobe(session);
    else {
      destroyPublicGlobe();
      showAuth(enter, session.registration);
    }
  } catch (error) {
    if (fromDocument && [401, 409].includes(error.status)) return boot();
    app.innerHTML = retryScreen(error.message);
    app.querySelector("#retry-start").onclick = () => boot();
  }
}
const initial = app.dataset.session && JSON.parse(app.dataset.session);
delete app.dataset.session;
boot(app.hasAttribute("data-confirm-session") ? null : initial);
