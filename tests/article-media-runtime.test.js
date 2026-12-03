import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMedia, validateMedia } from "../src/domain/article-media.js";
import { installArticleMedia } from "../src/shared/article-media-runtime.js";

const youtube = { type: "youtube", videoId: "dQw4w9WgXcQ", start: 20 };

test("YouTube placeholders explain the connection before offering a localized load action", () => {
  for (const language of ["en", "de"]) {
    const html = renderMedia(youtube, { language });
    assert.doesNotMatch(html, /<iframe|youtube-nocookie\.com|autoplay/);
    assert.match(html, /<div class="media-video-player" hidden>/);
    assert.match(html, /IP.address|IP-Adresse/);
    assert.match(html, /technical request data|technische Anfragedaten/);
    assert.ok(
      html.includes(
        language === "de"
          ? 'href="/datenschutz"'
          : 'href="/datenschutz?lang=en"',
      ),
    );
    assert.ok(
      html.includes(
        language === "de" ? "YouTube-Video laden" : "Load YouTube video",
      ),
    );
    assert.ok(
      html.includes(
        language === "de"
          ? "YouTube-Player entfernen"
          : "Remove YouTube player",
      ),
    );
  }
});

test("YouTube activation creates one iframe and removing it restores the explicit choice", () => {
  const listeners = new Map();
  const root = {
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name) => listeners.delete(name),
  };
  for (const language of ["en", "de"]) {
    const created = [];
    const focused = [];
    const consent = { hidden: false };
    const player = { hidden: true };
    const frameArea = {
      children: [],
      replaceChildren(...children) {
        this.children = children;
      },
    };
    const nodes = {
      ".media-video-consent": consent,
      ".media-video-player": player,
      ".media-video-frame": frameArea,
      "[data-play-youtube]": { focus: () => focused.push("load") },
      "[data-stop-youtube]": { focus: () => focused.push("remove") },
    };
    const video = {
      dataset: { videoLanguage: language },
      querySelector: (selector) => nodes[selector],
    };
    const figure = {
      dataset: { articleMedia: JSON.stringify(validateMedia(youtube)) },
      closest: () => null,
      querySelector: () => video,
      ownerDocument: {
        createElement(tag) {
          const element = { tag };
          created.push(element);
          return element;
        },
      },
    };
    const click = (action) =>
      listeners.get("click")({
        target: {
          closest: (selector) =>
            selector === "figure[data-article-media]"
              ? figure
              : selector === `[data-${action}-youtube]`
                ? nodes[selector]
                : null,
        },
      });
    const dispose = installArticleMedia(root);
    assert.deepEqual(created, []);
    click("unrelated");
    assert.deepEqual(created, []);
    click("play");
    assert.equal(created.length, 1);
    assert.equal(created[0].tag, "iframe");
    assert.equal(
      created[0].src,
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=20&playsinline=1",
    );
    assert.equal(
      created[0].title,
      language === "de" ? "YouTube-Video" : "YouTube video",
    );
    assert.equal(consent.hidden, true);
    assert.equal(player.hidden, false);
    assert.equal(frameArea.children.length, 1);
    assert.equal(focused.at(-1), "remove");
    click("play");
    assert.equal(created.length, 1);
    click("stop");
    assert.deepEqual(frameArea.children, []);
    assert.equal(consent.hidden, false);
    assert.equal(player.hidden, true);
    assert.equal(focused.at(-1), "load");
    click("play");
    assert.equal(created.length, 2);
    dispose();
    assert.equal(listeners.size, 0);
  }
});
