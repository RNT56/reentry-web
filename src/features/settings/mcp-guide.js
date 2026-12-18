import { esc } from "../../shared/format.js";
import { icon, toast } from "../../shared/ui.js";

const accessModes = {
  account: {
    name: "reentry-account",
    path: "/mcp/account",
    description:
      "Give your agent read-only access to your holdings, saved research, and the Reentry Journal.",
    prompt: "Which of my holdings have been covered in the Reentry Journal?",
  },
  journal: {
    name: "reentry",
    path: "/mcp",
    description:
      "Let your agent search and read published Reentry Journal articles. No sign-in needed.",
    prompt: "Find the latest Reentry Journal article and link its sources.",
  },
};

const clients = {
  codex: {
    label: "Codex",
    command: (name, url) => `codex mcp add ${name} --url ${url}`,
    account:
      "Approve read access in your browser. If sign-in doesn’t open, run <code>codex mcp login reentry-account --scopes reentry.read</code>.",
  },
  claude: {
    label: "Claude Code",
    command: (name, url) =>
      `claude mcp add --transport http --scope user ${name} ${url}`,
    account:
      "In Claude Code, open <code>/mcp</code>, choose <code>reentry-account</code>, and authenticate to approve read access.",
  },
  antigravity: {
    label: "Antigravity",
    file: "~/.gemini/config/mcp_config.json",
    urlKey: "serverUrl",
    account:
      "Open Customizations → Installed → MCP Servers and choose Authenticate for <code>reentry-account</code>. Approve read access in your browser.",
    journal:
      "In Customizations → Installed → MCP Servers, check that <code>reentry</code> is connected.",
  },
  cursor: {
    label: "Cursor",
    file: "~/.cursor/mcp.json",
    urlKey: "url",
    account:
      "Enable <code>reentry-account</code> in Cursor’s MCP settings, then sign in to Reentry and approve read access.",
    journal: "Enable <code>reentry</code> in Cursor’s MCP settings.",
  },
};

export function mcpSetup(clientId, access, origin) {
  const client = clients[clientId];
  const { name, path } = accessModes[access];
  const url = new URL(path, origin).href;
  return {
    caption: client.file
      ? `Merge into <code>${client.file.replaceAll("/", "/<wbr>")}</code>`
      : "Run in your terminal",
    snippet: client.command
      ? client.command(name, url)
      : JSON.stringify(
          { mcpServers: { [name]: { [client.urlKey]: url } } },
          null,
          2,
        ),
    followUp: client[access] || "",
  };
}

export function mountMcpGuide(root) {
  const entries = Object.entries(clients);
  root.innerHTML = `
    <header class="mcp-intro">
      <h2 id="mcp-title">Reentry MCP</h2>
      <p data-mcp-description></p>
      <div class="mcp-access"><select data-native aria-label="Reentry MCP access"><option value="account">My account</option><option value="journal">Public Journal</option></select></div>
    </header>
    <div class="mcp-instructions">
      <div class="mcp-tabs" role="tablist" aria-label="Agent harness">
        ${entries.map(([id, client], index) => `<button type="button" id="mcp-tab-${id}" role="tab" aria-controls="mcp-panel-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${client.label}</button>`).join("")}
      </div>
      ${entries.map(([id], index) => `<div id="mcp-panel-${id}" role="tabpanel" aria-labelledby="mcp-tab-${id}" ${index ? "hidden" : ""}></div>`).join("")}
      <div class="mcp-example">
        <span>Try in a new chat</span>
        <button type="button" data-copy="prompt" aria-labelledby="copy-prompt-label mcp-prompt"><span class="sr-only" id="copy-prompt-label">Copy example prompt</span><q id="mcp-prompt"></q>${icon("copy")}</button>
      </div>
    </div>`;
  const access = root.querySelector("select");
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  function showSetup() {
    const mode = access.value;
    root.querySelector("[data-mcp-description]").textContent =
      accessModes[mode].description;
    root.querySelector("#mcp-prompt").textContent = accessModes[mode].prompt;
    entries.forEach(([id, client], index) => {
      const { caption, snippet, followUp } = mcpSetup(
        id,
        mode,
        location.origin,
      );
      panels[index].innerHTML = `
        <div class="mcp-snippet">
          <div class="mcp-snippet-head"><span>${caption}</span><button type="button" data-copy="setup" aria-label="Copy ${client.label} setup">${icon("copy")} Copy</button></div>
          <pre><code>${esc(snippet)}</code></pre>
        </div>
        ${followUp ? `<p class="mcp-follow-up">${followUp}</p>` : ""}`;
    });
  }
  access.onchange = showSetup;
  showSetup();

  function selectTab(selected) {
    tabs.forEach((tab, index) => {
      const active = tab === selected;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[index].hidden = !active;
    });
  }
  const tablist = root.querySelector('[role="tablist"]');
  tablist.onclick = (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  };
  tablist.onkeydown = (event) => {
    const index = tabs.indexOf(event.target);
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  };
  root.onclick = async (event) => {
    const button = event.target.closest("[data-copy]");
    if (!button) return;
    const prompt = button.dataset.copy === "prompt";
    const source = prompt
      ? button.querySelector("q")
      : button.closest(".mcp-snippet").querySelector("pre code");
    const value = source.textContent;
    try {
      await navigator.clipboard.writeText(value);
      toast(prompt ? "Example prompt copied." : "Setup copied.");
    } catch {
      if (
        !source.isConnected ||
        source.closest("[hidden]") ||
        source.textContent !== value
      )
        return;
      window.getSelection()?.selectAllChildren(source);
      toast("Text selected. Use your device’s Copy command.");
    }
  };
}
