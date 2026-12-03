import { dataCSV, validateMedia } from "../domain/article-media.js";
export function installArticleMedia(root = document) {
  const click = (event) => {
    const figure = event.target.closest("figure[data-article-media]");
    if (!figure || figure.closest(".writing-media-node")) return;
    let media;
    try {
      media = validateMedia(JSON.parse(figure.dataset.articleMedia));
    } catch {
      return;
    }
    if (media.type === "youtube") {
      const video = figure.querySelector(".media-video");
      const consent = video.querySelector(".media-video-consent");
      const player = video.querySelector(".media-video-player");
      const frameArea = video.querySelector(".media-video-frame");
      if (event.target.closest("[data-play-youtube]") && player.hidden) {
        const frame = figure.ownerDocument.createElement("iframe");
        frame.title =
          media.title ||
          (video.dataset.videoLanguage === "de"
            ? "YouTube-Video"
            : "YouTube video");
        frame.src = `https://www.youtube-nocookie.com/embed/${media.videoId}?start=${media.start}&playsinline=1`;
        frame.allow =
          "accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen";
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        frame.allowFullscreen = true;
        frameArea.replaceChildren(frame);
        consent.hidden = true;
        player.hidden = false;
        video.querySelector("[data-stop-youtube]").focus();
      }
      if (event.target.closest("[data-stop-youtube]")) {
        frameArea.replaceChildren();
        player.hidden = true;
        consent.hidden = false;
        video.querySelector("[data-play-youtube]").focus();
      }
    }
    if (event.target.closest("[data-download-media]") && media.columns) {
      // Spreadsheet formula-like labels are exported as literal text.
      const safe = {
        ...media,
        columns: media.columns.map((c) => (/^[=+@-]/.test(c) ? "'" + c : c)),
        rows: media.rows.map((r) =>
          r.map((c) =>
            typeof c === "string" && /^[=+@-]/.test(c) ? "'" + c : c,
          ),
        ),
      };
      const url = URL.createObjectURL(
        new Blob([dataCSV(safe)], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download =
        (media.title || "article-data")
          .replace(/[^a-z0-9_-]+/gi, "-")
          .slice(0, 80) + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  root.addEventListener("click", click);
  return () => root.removeEventListener("click", click);
}
