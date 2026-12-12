// The element imports the renderer only when it enters the viewport.
// Save-Data and the per-page override skip the whole enhancement.
export function motionEnabled(search, saveData) {
  const flag = new URLSearchParams(search).get("motion");
  return flag === "1" || (flag !== "0" && !saveData);
}

export function motionStudy(scene) {
  if (
    typeof document === "undefined" ||
    !motionEnabled(location.search, navigator.connection?.saveData)
  )
    return null;
  const element = document.createElement("reentry-world");
  element.setAttribute("scene", scene);
  const entry = "/motion.js";
  import(entry).catch(() => element.remove());
  return element;
}
