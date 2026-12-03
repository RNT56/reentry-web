import { test } from "node:test";
import assert from "node:assert/strict";
import {
  backupCounts,
  createSettings,
} from "../src/features/settings/controller.js";
import { ownerException } from "../src/features/admin/workspace.js";
import { accountCard } from "../src/features/identity/session.js";
import { mcpSetup } from "../src/features/settings/mcp-guide.js";

test("each MCP client uses the selected same-origin endpoint and access level", () => {
  const origin = "https://reentry.pavé.tech";
  for (const [mode, name, path] of [
    ["account", "reentry-account", "/mcp/account"],
    ["journal", "reentry", "/mcp"],
  ]) {
    const url = "https://reentry.xn--pav-dma.tech" + path;
    for (const [client, key] of [
      ["cursor", "url"],
      ["antigravity", "serverUrl"],
    ]) {
      const { snippet } = mcpSetup(client, mode, origin);
      assert.deepEqual(JSON.parse(snippet), {
        mcpServers: { [name]: { [key]: url } },
      });
    }
    assert.equal(
      mcpSetup("codex", mode, origin).snippet,
      `codex mcp add ${name} --url ${url}`,
    );
    assert.equal(
      mcpSetup("claude", mode, origin).snippet,
      `claude mcp add --transport http --scope user ${name} ${url}`,
    );
    for (const client of ["codex", "claude", "antigravity", "cursor"]) {
      const { followUp } = mcpSetup(client, mode, origin);
      if (mode === "account") assert.match(followUp, /read access/);
      else
        assert.doesNotMatch(
          followUp,
          /authenticate|sign.in|login|reentry-account/i,
        );
      assert.doesNotMatch(followUp, /reentry\.publish/);
    }
  }
});

test("backup replacement summaries include purchases and open buybacks", () => {
  assert.equal(
    backupCounts({
      holdings: [{ lots: [{}, {}] }, { lots: [{}] }],
      sales: [{ status: "waiting" }, { status: "complete" }],
    }),
    "2 holdings · 3 purchases · 2 sales · 1 open buyback",
  );
});

test("calculation defaults show effective values and an explicitly associated editor", () => {
  const model = {
    currentUser: { id: "reader" },
    state: {
      settings: { rate: 26.375, sellFee: 4.9, buyFee: 0.99, whole: false },
    },
  };
  const { settings } = createSettings(model, {});
  const html = settings("defaults");
  assert.match(html, /data-effective-defaults/);
  assert.match(html, /26\.375%/);
  assert.match(html, /Fractional shares/);
  assert.match(html, /<summary>Edit calculation defaults<\/summary>/);
  for (const id of [
    "tax-preset",
    "rate",
    "default-sf",
    "default-bf",
    "whole",
  ]) {
    assert.ok(html.includes(`for="${id}"`));
    assert.ok(html.includes(`id="${id}"`));
  }
  assert.match(html, /data-settings-save/);
  assert.match(html, /data-settings-retry hidden/);
});

test("owner exceptions lead to the relevant available control", () => {
  const baseline = {
    controls: { aiPaused: false },
    runtime: { worker: true, vault: true },
    ledger: { uncertain: 0 },
    jobs: {},
  };
  assert.equal(ownerException(baseline).title, "Queue clear");
  assert.equal(
    ownerException({ ...baseline, controls: { aiPaused: true } }).target,
    "dispatch",
  );
  assert.equal(
    ownerException({ ...baseline, runtime: { worker: false } }).target,
    "runtime",
  );
  assert.equal(
    ownerException({ ...baseline, ledger: { uncertain: 2 } }).action,
    "Inspect ledger totals",
  );
  assert.equal(
    ownerException({ ...baseline, jobs: { failed: 1 } }).target,
    "research",
  );
  assert.equal(
    ownerException({ ...baseline, jobs: { queued: 3, running: 2 } }).target,
    "queue",
  );
});

test("account identity escapes names and exposes the all-device sign-out consequence", () => {
  const html = accountCard({ username: "<reader>" });
  assert.ok(html.includes("&lt;reader&gt;"));
  assert.ok(
    html.includes("Ends every signed-in session, including this device."),
  );
});
