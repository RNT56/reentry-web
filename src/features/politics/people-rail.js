import { counted, esc, number } from "../../shared/format.js";
import { icon } from "../../shared/ui.js";
import { scrollBehavior } from "../../shared/motion.js";
import { avatar, chamber, showPeople } from "./people.js";

export function personButton(person) {
  const { id, name, state, count = 0, buys = 0, sells = 0 } = person;
  const tone = (name.charCodeAt(0) + name.charCodeAt(name.length - 1)) % 4;
  const details = [chamber(person.chamber), state, person.party]
    .filter(Boolean)
    .join(" · ");
  const activity = counted(count, "disclosure");
  const breakdown = [
    counted(buys, "buy"),
    counted(sells, "sale"),
    count > buys + sells && number(count - buys - sells) + " other",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<button type="button" class="politician-card" data-tone="${tone}" data-person="${esc(id)}" tabindex="-1"
      ${count ? `aria-description="${esc(breakdown)}" data-tooltip="${esc(breakdown)}"` : ""}>
    ${avatar(person, true)}
    <span class="politician-caption">
      <strong>${esc(name)}</strong>
      <span>${esc(details)}</span>
      <span class="politician-activity">${esc(activity)}</span>
    </span>
  </button>`;
}

export function railHeader(total) {
  return `<div class="capitol-section-title">
    <h2 id="capitol-people-heading">People <span>${number(total)}</span></h2>
    <div class="people-tools">
      <button class="link" data-people aria-haspopup="dialog">All people ${icon("arrow")}</button>
      <div class="people-paging" hidden>
        <button type="button" aria-label="Previous people" aria-controls="capitol-rail" data-page="-1">${icon("arrowLeft")}</button>
        <button type="button" aria-label="Next people" aria-controls="capitol-rail" data-page="1">${icon("arrowRight")}</button>
      </div>
    </div>
  </div><div class="politician-rail" id="capitol-rail" role="group" aria-labelledby="capitol-people-heading"></div>`;
}

// Leave touch scrolling native and distinguish a mouse drag from a profile click.
function enableMouseDrag(list) {
  let start,
    dragged = false;
  list.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    dragged = false;
    start = { id: event.pointerId, x: event.clientX, left: list.scrollLeft };
  });
  list.addEventListener("pointermove", (event) => {
    if (event.pointerId !== start?.id) return;
    if (!(event.buttons & 1)) return finish(event);
    const distance = start.x - event.clientX;
    if (!dragged) {
      if (Math.abs(distance) < 6 || list.clientWidth >= list.scrollWidth)
        return;
      list.setPointerCapture(start.id);
      list.classList.add("is-dragging");
      dragged = true;
    }
    list.scrollLeft = start.left + distance;
  });
  function finish(event) {
    if (event.pointerId !== start?.id) return;
    start = null;
    list.classList.remove("is-dragging");
  }
  list.addEventListener("pointerleave", (event) => {
    if (!dragged) finish(event);
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    list.addEventListener(name, finish);
  list.addEventListener(
    "click",
    (event) => {
      if (dragged && event.detail) {
        event.preventDefault();
        event.stopPropagation();
        dragged = false;
      }
    },
    true,
  );
}

// Keep one tab stop in the row, even when the directory has hundreds of people.
export function mountPeopleRail(section, members, previous) {
  section.innerHTML = railHeader(members.length);
  const list = section.querySelector(".politician-rail");
  const controls = section.querySelector(".people-paging");
  const [back, next] = controls.querySelectorAll("button");
  const index = Math.max(
    0,
    members.findIndex((person) => person.id === previous?.id),
  );
  const { reveal } = showPeople(list, members, personButton, {
    horizontal: true,
    initial: Math.max(24, index + 10),
  });
  const cards = list.getElementsByClassName("politician-card");
  let current = cards[index],
    firstId = current.dataset.person;
  enableMouseDrag(list);

  function tabStop(card) {
    if (!card || card === current) return;
    current.tabIndex = -1;
    current = card;
    current.tabIndex = 0;
  }
  function step() {
    return cards.length > 1
      ? cards[1].getBoundingClientRect().left -
          cards[0].getBoundingClientRect().left
      : cards[0].offsetWidth;
  }
  function update() {
    if (!list.clientWidth) return;
    const first =
      cards[Math.max(0, Math.round(list.scrollLeft / step()))] || cards[0];
    firstId = first.dataset.person;
    const end = list.scrollWidth - list.clientWidth;
    controls.hidden = end <= 1;
    back.disabled = list.scrollLeft <= 1;
    next.disabled = list.scrollLeft >= end - 1;
    if (!list.contains(document.activeElement)) tabStop(first);
  }
  function page(direction) {
    const size = step();
    const visible = Math.max(
      1,
      Math.round((list.clientWidth + size - cards[0].offsetWidth) / size),
    );
    list.scrollBy({
      left: direction * visible * size,
      behavior: scrollBehavior(),
    });
  }
  back.onclick = () => page(-1);
  next.onclick = () => page(1);
  list.addEventListener("scroll", update, { passive: true });
  list.addEventListener("focusin", (event) =>
    tabStop(event.target.closest("[data-person]")),
  );
  list.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const card = event.target.closest("[data-person]");
    if (!card) return;
    const at = Array.prototype.indexOf.call(cards, card);
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const target = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: members.length - 1,
    }[event.key];
    event.preventDefault();
    if (target < 0 || target >= members.length) return;
    reveal(target);
    const item = cards[target];
    tabStop(item);
    item.focus({ preventScroll: true });
    item.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: scrollBehavior(),
    });
  };
  current.tabIndex = 0;
  if (index) list.scrollTo({ left: index * step(), behavior: "instant" });
  update();
  const observer = new ResizeObserver(update);
  observer.observe(list);
  return {
    position() {
      return { id: firstId };
    },
    destroy() {
      observer.disconnect();
    },
  };
}
