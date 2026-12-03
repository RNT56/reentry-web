import { initialRoute } from "./app/router.js";
import { prepareDestination } from "./app/route-modules.js";
import { showAuth } from "./features/identity/session.js";
import { esc } from "./shared/format.js";
import { request } from "./shared/http.js";
import { installTheme, themePicker } from "./shared/theme.js";
import { mountViewport } from "./shared/viewport.js";

const app = document.querySelector("#app");
installTheme();
mountViewport(app);
let signedIn, styles;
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
  prepareDestination(initialRoute(user, newAccount), user);
  const [workspace, portfolio] = await Promise.all([
    import("./app/workspace.js"),
    request("/api/portfolio", "GET", undefined, { ownerId: user.id }),
    workspaceStyles(),
  ]);
  signedIn ||= workspace.startWorkspace(boot);
  await signedIn(user, newAccount, portfolio);
}
async function boot(session) {
  const fromDocument = !!session;
  try {
    session ||= await request("/api/auth/me");
    if (session.user) await enter(session.user);
    else showAuth(enter, session.registration);
  } catch (error) {
    if (fromDocument && [401, 409].includes(error.status)) return boot();
    app.innerHTML = `<main class="auth-shell">${themePicker()}<section class="auth-card"><h1>Connection paused.</h1><p class="sub">${esc(error.message)}</p><button class="primary" id="retry-start">Retry</button></section></main>`;
    app.querySelector("#retry-start").onclick = () => boot();
  }
}
const initial = app.dataset.session && JSON.parse(app.dataset.session);
delete app.dataset.session;
boot(app.hasAttribute("data-confirm-session") ? null : initial);
