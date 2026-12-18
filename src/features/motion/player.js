import { createStage } from "./stage.js";

const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
export function player(canvas, { renderState, onPick, onDraw, onLost } = {}) {
  const stage = createStage(canvas);
  const aborter = new AbortController();
  const options = { signal: aborter.signal };
  const frame = canvas.parentElement;
  let model,
    preparing,
    angle = 0,
    tilt = 0,
    zoom = 1,
    drag,
    visible = false,
    playing = false,
    previous,
    raf,
    elapsed = 0;
  let animationTime = 0,
    transitionEnd = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function request() {
    if (!raf && visible && model && !document.hidden)
      raf = requestAnimationFrame(draw);
  }
  function draw(now) {
    raf = 0;
    if (!visible || document.hidden || !model) return;
    const dt =
      previous === undefined ? 0 : Math.min(0.086, (now - previous) / 1000);
    previous = now;
    if (playing) elapsed += dt;
    animationTime += dt;
    const state = renderState?.(elapsed, animationTime) || {};
    const drift = !reduced.matches ? Math.sin(elapsed * 0.39) * 0.049 : 0;
    stage.render(elapsed, { angle: angle + drift, tilt, zoom, ...state });
    onDraw?.(stage, model);
    if (playing || animationTime < transitionEnd) request();
  }
  function resize() {
    const w = frame.clientWidth,
      h = frame.clientHeight;
    if (w && h) stage.resize(w, h);
    request();
  }
  const size = new ResizeObserver(resize);
  size.observe(frame);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    previous = undefined;
    request();
  });
  observer.observe(frame);
  document.addEventListener(
    "visibilitychange",
    () => {
      previous = undefined;
      request();
    },
    options,
  );
  canvas.addEventListener(
    "webglcontextlost",
    (event) => {
      event.preventDefault();
      visible = false;
      onLost?.();
    },
    options,
  );
  canvas.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        turn(event.key === "ArrowLeft" ? -0.22 : 0.22, 0);
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.key === "Home") {
        reset();
        event.preventDefault();
      }
    },
    options,
  );
  function turn(x, y) {
    angle += x;
    tilt = clamp(tilt + y, -0.26, 0.42);
    request();
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (drag?.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (!drag.rotating && Math.hypot(dx, dy) < 5) return;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, rotating: true };
      turn(-dx * 0.008, e.pointerType === "touch" ? 0 : dy * 0.005);
    },
    options,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (drag?.id !== e.pointerId || drag.rotating || !onPick) return;
      const b = canvas.getBoundingClientRect();
      const id = stage.pick(
        (e.clientX - b.left) / b.width,
        (e.clientY - b.top) / b.height,
      );
      if (id !== undefined) onPick(id);
    },
    options,
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      drag = undefined;
    },
    options,
  );
  function reset() {
    angle = tilt = 0;
    zoom = 1;
    request();
  }
  return {
    show(next, start = 0, idle) {
      model = undefined;
      preparing = next;
      elapsed = start;
      previous = undefined;
      stage.show(next);
      resize();
      const reveal = () => {
        if (preparing !== next) return;
        preparing = undefined;
        model = next;
        reset();
      };
      if (!idle) return reveal();
      return idle()
        .then(() => preparing === next && stage.prepare())
        .then(reveal);
    },
    play(value) {
      if (value === playing) return;
      playing = value;
      previous = undefined;
      request();
    },
    turn,
    reset,
    zoom(by) {
      zoom = clamp(zoom * by, 0.65, 2.4);
      request();
    },
    seek(t) {
      elapsed = t;
      request();
    },
    get time() {
      return elapsed;
    },
    get clock() {
      return animationTime;
    },
    redraw(seconds = 0) {
      transitionEnd = Math.max(transitionEnd, animationTime + seconds);
      request();
    },
    destroy() {
      model = preparing = null;
      cancelAnimationFrame(raf);
      size.disconnect();
      observer.disconnect();
      aborter.abort();
      stage.destroy();
    },
  };
}
