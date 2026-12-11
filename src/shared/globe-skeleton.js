import { esc } from "./format.js";

let cachedAtlasPromise = null;

/**
 * Shared singleton preloader for the 50m Natural Earth world atlas topology.
 * Triggered early on both public and signed-in globe routes so the mesh data
 * downloads in parallel with the Three.js bundle and `/api/globe/overview`.
 */
export function preloadWorldAtlas() {
  if (!cachedAtlasPromise) {
    cachedAtlasPromise = fetch("/data/countries-50m.json", {
      credentials: "same-origin",
    })
      .then((r) => {
        if (!r.ok) throw Error("Could not load world atlas");
        return r.json();
      })
      .catch((err) => {
        cachedAtlasPromise = null;
        throw err;
      });
  }
  return cachedAtlasPromise;
}

/**
 * High-fidelity holographic orbital placeholder skeleton displayed seamlessly
 * from the very first millisecond of entering the Globe route until the live
 * WebGL 3D scene paints its initial populated frame.
 */
export function globeLoadingSkeleton(
  statusText = "Initializing 3D orbital stage…",
  progressPct = 22,
) {
  const pct = Math.max(8, Math.min(100, Number(progressPct) || 22));
  return `<div class="globe-loader loading-surface" id="globe-loader" role="status" aria-live="polite" aria-label="Loading Global Intelligence Globe">
    <div class="globe-loader-ambient" aria-hidden="true"></div>

    <div class="globe-loader-hud globe-loader-tl" aria-hidden="true">
      <span class="globe-skel-bar" style="--sw:184px;--sh:18px"></span>
      <span class="globe-skel-bar is-soft" style="--sw:236px;--sh:11px"></span>
      <div class="globe-skel-pills">
        <span class="globe-skel-pill" style="--sw:44px"></span>
        <span class="globe-skel-pill" style="--sw:44px"></span>
        <span class="globe-skel-pill" style="--sw:40px"></span>
        <span class="globe-skel-pill" style="--sw:56px"></span>
        <span class="globe-skel-pill" style="--sw:38px"></span>
      </div>
    </div>

    <div class="globe-loader-hud globe-loader-tr" aria-hidden="true">
      <span class="globe-skel-search"></span>
      <div class="globe-skel-pills is-end">
        <span class="globe-skel-pill" style="--sw:34px"></span>
        <span class="globe-skel-pill" style="--sw:54px"></span>
        <span class="globe-skel-pill" style="--sw:54px"></span>
        <span class="globe-skel-pill" style="--sw:56px"></span>
        <span class="globe-skel-pill" style="--sw:56px"></span>
        <span class="globe-skel-pill" style="--sw:58px"></span>
      </div>
    </div>

    <div class="globe-loader-hud globe-loader-bl" aria-hidden="true">
      <span class="globe-skel-bar is-soft" style="--sw:116px;--sh:10px"></span>
      <span class="globe-skel-bar" style="--sw:148px;--sh:30px"></span>
      <span class="globe-skel-bar is-soft" style="--sw:212px;--sh:10px"></span>
      <div class="globe-skel-rows">
        <span class="globe-skel-row"></span>
        <span class="globe-skel-row" style="--sw:88%"></span>
        <span class="globe-skel-row" style="--sw:76%"></span>
      </div>
    </div>

    <div class="globe-loader-core" aria-hidden="true">
      <div class="globe-loader-halo"></div>
      <div class="globe-loader-sphere">
        <svg class="globe-loader-svg" viewBox="0 0 360 360" fill="none" focusable="false">
          <defs>
            <radialGradient id="gl-sphere-shade" cx="38%" cy="32%" r="68%">
              <stop offset="0%" stop-color="#1d273c" stop-opacity="0.92"/>
              <stop offset="52%" stop-color="#0b0f19" stop-opacity="0.96"/>
              <stop offset="100%" stop-color="#040508" stop-opacity="1"/>
            </radialGradient>
            <linearGradient id="gl-rim-grad" x1="12%" y1="8%" x2="88%" y2="92%">
              <stop offset="0%" stop-color="#ffcf99" stop-opacity="0.52"/>
              <stop offset="45%" stop-color="#5ce1ff" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#ff7a45" stop-opacity="0.34"/>
            </linearGradient>
            <linearGradient id="gl-scan-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#5ce1ff" stop-opacity="0"/>
              <stop offset="50%" stop-color="#5ce1ff" stop-opacity="0.58"/>
              <stop offset="100%" stop-color="#5ce1ff" stop-opacity="0"/>
            </linearGradient>
            <clipPath id="gl-sphere-clip">
              <circle cx="180" cy="180" r="148"/>
            </clipPath>
          </defs>

          <circle class="globe-loader-orbit" cx="180" cy="180" r="168" stroke="rgba(140, 178, 224, 0.16)" stroke-width="1" stroke-dasharray="3 9"/>
          <circle class="globe-loader-orbit-rev" cx="180" cy="180" r="159" stroke="rgba(245, 163, 82, 0.14)" stroke-width="0.9" stroke-dasharray="18 28"/>

          <circle cx="180" cy="180" r="148" fill="url(#gl-sphere-shade)" stroke="url(#gl-rim-grad)" stroke-width="1.25"/>

          <g clip-path="url(#gl-sphere-clip)" class="globe-loader-grid">
            <ellipse cx="180" cy="180" rx="148" ry="22" stroke="rgba(166, 198, 236, 0.14)" stroke-width="0.85"/>
            <ellipse cx="180" cy="126" rx="137" ry="18" stroke="rgba(166, 198, 236, 0.1)" stroke-width="0.75"/>
            <ellipse cx="180" cy="234" rx="137" ry="18" stroke="rgba(166, 198, 236, 0.1)" stroke-width="0.75"/>
            <ellipse cx="180" cy="84" rx="106" ry="13" stroke="rgba(166, 198, 236, 0.08)" stroke-width="0.7"/>
            <ellipse cx="180" cy="276" rx="106" ry="13" stroke="rgba(166, 198, 236, 0.08)" stroke-width="0.7"/>

            <ellipse cx="180" cy="180" rx="34" ry="148" stroke="rgba(166, 198, 236, 0.11)" stroke-width="0.75"/>
            <ellipse cx="180" cy="180" rx="82" ry="148" stroke="rgba(166, 198, 236, 0.12)" stroke-width="0.8"/>
            <ellipse cx="180" cy="180" rx="122" ry="148" stroke="rgba(166, 198, 236, 0.09)" stroke-width="0.75"/>

            <path class="globe-loader-arc" d="M 88 144 Q 176 92 254 156" stroke="rgba(245, 163, 82, 0.42)" stroke-width="1.2" stroke-dasharray="4 6"/>
            <path class="globe-loader-arc is-alt" d="M 118 206 Q 196 154 274 176" stroke="rgba(92, 225, 255, 0.38)" stroke-width="1.1" stroke-dasharray="4 6"/>

            <g class="globe-loader-sweep">
              <ellipse cx="180" cy="180" rx="58" ry="148" stroke="url(#gl-scan-grad)" stroke-width="1.6"/>
            </g>

            <g class="globe-loader-beacons">
              <circle class="globe-loader-beacon" style="--bd:0s" cx="116" cy="144" r="3" fill="#4de8b4"/>
              <circle class="globe-loader-beacon" style="--bd:0.35s" cx="174" cy="134" r="3" fill="#5ce1ff"/>
              <circle class="globe-loader-beacon" style="--bd:0.7s" cx="212" cy="166" r="3.2" fill="#ff7b42"/>
              <circle class="globe-loader-beacon" style="--bd:1.05s" cx="258" cy="156" r="3" fill="#f5a352"/>
              <circle class="globe-loader-beacon" style="--bd:1.4s" cx="242" cy="198" r="2.8" fill="#5ce1ff"/>
            </g>
          </g>
        </svg>
        <div class="globe-loader-sheen"></div>
      </div>

      <div class="globe-loader-caption">
        <div class="globe-loader-status-row">
          <span class="globe-loader-dot"></span>
          <span class="globe-loader-text" data-globe-loader-status>${esc(statusText)}</span>
        </div>
        <div class="globe-loader-progress">
          <span class="globe-loader-progress-fill" data-globe-loader-progress style="--gl-pct:${pct}%"></span>
        </div>
      </div>
    </div>

    <div class="globe-loader-hud globe-loader-bc" aria-hidden="true">
      <span class="globe-skel-dock-pill" style="--sw:104px"></span>
      <span class="globe-skel-dock-pill" style="--sw:192px"></span>
      <span class="globe-skel-dock-pill" style="--sw:360px"></span>
    </div>

    <div class="globe-loader-hud globe-loader-br" aria-hidden="true">
      <span class="globe-skel-bar is-soft" style="--sw:148px;--sh:10px"></span>
      <span class="globe-skel-bar is-soft" style="--sw:210px;--sh:9px"></span>
    </div>
  </div>`;
}
