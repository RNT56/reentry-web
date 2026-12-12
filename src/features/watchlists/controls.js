import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { modal, close, icon } from "../../shared/ui.js";

export function watchlistBar(lists, selected) {
  return `<div class="watchlist-bar"><label class="watchlist-switch"><span class="eyebrow">Watchlist</span><select data-watchlist-select aria-label="Research watchlist"><option value="all" ${!selected ? "selected" : ""}>All assets</option>${lists.map((l) => `<option value="${esc(l.id)}" ${l.id === selected ? "selected" : ""}>${esc(l.name)} · ${l.symbols.length}</option>`).join("")}</select></label><div class="watchlist-actions"><button class="link" data-watchlist-manage title="Manage watchlists" aria-label="Manage watchlists">${icon("sliders")}<span>Manage</span></button><button class="link" data-watchlist-create title="New watchlist" aria-label="New watchlist">${icon("plus")}<span>New list</span></button></div></div>`;
}

export async function editWatchlists({
  selectedId = null,
  create = false,
  onChange = () => {},
  ownerId,
} = {}) {
  let state = await request("/api/watchlists");
  function draw(editId = null) {
    const item = state.lists.find((l) => l.id === editId);
    modal(
      `<h2>${item ? "Edit watchlist" : "Watchlists"}</h2><p class="small">Lists group your Research assets. Deleting a list removes its memberships.</p><div class="watchlist-manager">${!editId ? state.lists.map((l) => `<button class="watchlist-row" data-edit-list="${esc(l.id)}"><span>${esc(l.name)}</span><small>${l.symbols.length} assets</small>${icon("arrow")}</button>`).join("") : ""}</div><form id="watchlist-form"><div class="field"><label for="watchlist-name">${item ? "Name" : "New watchlist"}</label><input id="watchlist-name" name="name" value="${esc(item?.name || "")}" placeholder="Semiconductors" required maxlength="40" autocomplete="off"></div><div class="actions">${item ? '<button type="button" class="link" data-delete-list>Delete list</button>' : ""}<button class="primary">${item ? "Update" : "Create list"}</button></div><p class="form-error" role="alert" hidden></p></form>`,
    );
    const dialog = document.querySelector("#modal");
    dialog
      .querySelectorAll("[data-edit-list]")
      .forEach((b) => (b.onclick = () => draw(b.dataset.editList)));
    const fail = (e) => {
      const n = dialog.querySelector(".form-error");
      n.hidden = false;
      n.textContent = e.message;
    };
    dialog.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const b = e.submitter;
      b.disabled = true;
      try {
        const result = await request(
          item ? "/api/watchlists/" + item.id : "/api/watchlists",
          item ? "PATCH" : "POST",
          {
            name: dialog.querySelector("input").value,
            ...(item ? { revision: item.revision } : {}),
          },
          { ownerId },
        );
        close();
        await onChange(item ? selectedId : result.id);
      } catch (error) {
        fail(error);
        b.disabled = false;
      }
    };
    const remove = dialog.querySelector("[data-delete-list]");
    if (remove)
      remove.onclick = async () => {
        if (remove.dataset.confirm !== "yes") {
          remove.dataset.confirm = "yes";
          remove.textContent = "Delete this list?";
          return;
        }
        remove.disabled = true;
        try {
          await request(
            "/api/watchlists/" + item.id,
            "DELETE",
            { revision: item.revision },
            { ownerId },
          );
          close();
          await onChange(item.id === selectedId ? null : selectedId);
        } catch (e) {
          fail(e);
          remove.disabled = false;
        }
      };
  }
  draw(create ? null : selectedId);
}

export async function chooseWatchlists(
  asset,
  { onChange = () => {}, ownerId, signal } = {},
) {
  const symbol = esc(asset.symbol);
  modal(`<h2>${symbol} <span class="muted">/ Watchlists</span></h2>
    <div class="watchlist-manager" aria-live="polite">Loading watchlists…</div>
    <form id="quick-list" hidden><div class="field"><label for="quick-list-name">New watchlist</label><input id="quick-list-name" name="name" required maxlength="40" autocomplete="off" placeholder="List name"></div>
    <div class="actions"><button class="primary">Create and add ${symbol}</button></div></form>
    <p role="status" class="small" data-list-status></p>`);
  const dialog = document.querySelector("#modal"),
    manager = dialog.querySelector(".watchlist-manager"),
    form = dialog.querySelector("form"),
    status = dialog.querySelector("[data-list-status]");
  const assign = (id) =>
    request(
      "/api/research/assets/" + encodeURIComponent(asset.symbol),
      "PUT",
      {
        name: asset.name || asset.symbol,
        automatic: false,
        intervalHours: 24,
        watchlistId: id,
        assetType: asset.assetType,
        isin: asset.isin,
      },
      { ownerId },
    );
  let lists;
  try {
    ({ lists } = await request("/api/watchlists", "GET", undefined, {
      ownerId,
      signal,
    }));
  } catch (error) {
    manager.textContent = error.message;
    return;
  }
  if (!manager.isConnected || !dialog.open || signal?.aborted) return;
  function paint() {
    manager.innerHTML = lists.map(row).join("");
  }
  function row(l) {
    const included = l.symbols.includes(asset.symbol);
    return `<button class="watchlist-row" data-list-id="${esc(l.id)}" aria-pressed="${included}"><span>${esc(l.name)}</span><small>${l.symbols.length}</small><span class="watchlist-check">${icon(included ? "check" : "plus")}</span></button>`;
  }
  paint();
  form.hidden = false;
  if (!lists.length) form.elements.name.focus();
  async function toggle(list, button) {
    const add = !list.symbols.includes(asset.symbol);
    button.disabled = true;
    status.textContent = "";
    try {
      if (add) await assign(list.id);
      else
        await request(
          "/api/watchlists/" +
            list.id +
            "/assets/" +
            encodeURIComponent(asset.symbol),
          "DELETE",
          undefined,
          { ownerId },
        );
      if (add) list.symbols.push(asset.symbol);
      else list.symbols = list.symbols.filter((s) => s !== asset.symbol);
      button.setAttribute("aria-pressed", String(add));
      button.querySelector(".watchlist-check").innerHTML = icon(
        add ? "check" : "plus",
      );
      button.querySelector("small").textContent = list.symbols.length;
      status.textContent =
        asset.symbol + (add ? " added to " : " removed from ") + list.name;
      await onChange();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  manager.onclick = (e) => {
    const button = e.target.closest("[data-list-id]");
    if (button)
      toggle(
        lists.find((l) => l.id === button.dataset.listId),
        button,
      );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = form.querySelector("button");
    if (submit.disabled) return;
    submit.disabled = true;
    const name = form.elements.name.value.trim();
    try {
      const { id } = await request(
        "/api/watchlists",
        "POST",
        { name },
        { ownerId },
      );
      const list = { id, name, symbols: [] };
      lists.push(list);
      form.reset();
      manager.insertAdjacentHTML("beforeend", row(list));
      await toggle(list, manager.lastElementChild);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
}
