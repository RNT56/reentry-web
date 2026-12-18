import { request } from "../../shared/http.js";
import { esc } from "../../shared/format.js";
import { modal, close, icon } from "../../shared/ui.js";

const portraits = {
  oge_donald_trump: "/people/donald-trump.jpg",
  oge_kevin_warsh: "/people/kevin-warsh.png",
  oge_scott_kupor: "/people/scott-kupor.jpg",
};
export const chamber = (v) =>
  ({ house: "House", senate: "Senate", executive: "Executive" })[v] || "";
export const party = (v) =>
  ({ D: "Democrat", R: "Republican", I: "Independent" })[v] || "";
export function avatar(p, large = false) {
  const name = p.name || p.member,
    portrait = p.portrait || portraits[p.memberId || p.id];
  return `<span class="political-avatar ${large ? "large" : ""}" aria-hidden="true"><span>${esc(
    name
      .split(/\s+/)
      .map((s) => s[0])
      .filter(Boolean)
      .slice(0, 2)
      .join(""),
  )}</span>${portrait ? `<img src="${esc(portrait)}" alt="" draggable="false" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}</span>`;
}

// Keep the full sorted result available while mounting only the cards being browsed.
export function showPeople(
  list,
  people,
  card,
  { horizontal = false, initial = 24 } = {},
) {
  let count = 0;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "secondary people-more";
  more.textContent = "More people";
  if (horizontal) more.tabIndex = -1;
  list.replaceChildren(more);
  function append(amount, focus = false) {
    const next = people.slice(count, count + amount);
    if (!next.length) return;
    const previous = more.previousElementSibling;
    more.insertAdjacentHTML("beforebegin", next.map(card).join(""));
    count += next.length;
    more.hidden = count >= people.length;
    if (focus)
      (previous?.nextElementSibling || list.firstElementChild)?.focus();
  }
  more.onclick = () => append(24, true);
  list.onscroll = () => {
    if (more.hidden) return;
    const remaining = horizontal
      ? list.scrollWidth - list.scrollLeft - list.clientWidth
      : list.scrollHeight - list.scrollTop - list.clientHeight;
    if (remaining < 200) append(24);
  };
  append(initial);
  return {
    reveal(index) {
      if (index >= count) append(Math.max(24, index - count + 1));
    },
  };
}
export function matchesPerson(person, query) {
  const values = [
    person.name,
    person.state,
    chamber(person.chamber),
    party(person.party),
    person.office,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => values.includes(word));
}

export async function choosePolitician({ onSelect, isAlive = () => true }) {
  const { people } = await request("/api/politics/people");
  if (!isAlive() || document.querySelector("dialog[open]")) return;
  modal(
    `<h2>People <span class="muted">${people.length}</span></h2><div class="politician-directory"><div class="politician-directory-search">${icon("research")}<input type="search" aria-label="Find a politician" placeholder="Name, state or chamber" autocomplete="off"></div><div class="politician-directory-rows"></div><span class="politician-directory-count" role="status"></span></div>`,
  );
  const dialog = document.querySelector("#modal"),
    list = dialog.querySelector(".politician-directory-rows"),
    search = dialog.querySelector("input");
  function draw() {
    const matches = people.filter((person) =>
      matchesPerson(person, search.value),
    );
    if (matches.length)
      showPeople(
        list,
        matches,
        (p) =>
          `<button class="politician-directory-row" data-person-id="${esc(p.id)}">${avatar(p)}<span><strong>${esc(p.name)}</strong><small>${esc(chamber(p.chamber))}${p.state ? " · " + esc(p.state) : ""}${p.party ? " · " + esc(p.party) : ""}</small></span><span class="politician-directory-activity"><b>${(p.count || 0).toLocaleString()}</b><small>in feed</small></span>${icon("arrow")}</button>`,
      );
    else {
      list.onscroll = null;
      list.innerHTML = '<div class="capitol-empty">No matching people</div>';
    }
    dialog.querySelector(".politician-directory-count").textContent =
      `${matches.length} ${matches.length === 1 ? "person" : "people"}`;
    list.scrollTop = 0;
  }
  list.addEventListener(
    "error",
    (event) => {
      if (event.target.tagName === "IMG") event.target.hidden = true;
    },
    true,
  );
  search.oninput = draw;
  search.onkeydown = (event) => {
    if (event.isComposing) return;
    const first = list.querySelector("[data-person-id]");
    if (!first) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      first.focus();
    } else if (event.key === "Enter" && search.value.trim()) {
      event.preventDefault();
      first.click();
    }
  };
  list.onkeydown = (event) => {
    const row = event.target.closest("button");
    if (!row || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const to =
      event.key === "ArrowUp"
        ? row.previousElementSibling || search
        : row.nextElementSibling;
    if (to && !to.hidden) to.focus();
  };
  list.onclick = (e) => {
    const button = e.target.closest("[data-person-id]");
    if (!button || !isAlive()) return;
    close();
    onSelect(button.dataset.personId);
  };
  draw();
}
