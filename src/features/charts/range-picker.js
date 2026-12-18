// On narrow plots a native picker exposes the same intervals without
// scrolling a toolbar. The range buttons own loading, sync and validation.
export function mountRangePicker(root, kind) {
  const ranges = root.querySelector(`.${kind}-ranges`);
  if (!ranges) return () => {};
  const buttons = [...ranges.querySelectorAll("button")];
  const picker = document.createElement("select");
  picker.className = "chart-range-picker";
  picker.setAttribute("data-native", "");
  picker.setAttribute("aria-label", "Chart time range");
  for (const button of buttons) {
    const interval = button.getAttribute(`data-${kind}-range`);
    picker.add(new Option(button.textContent, interval));
  }
  picker.onchange = () => buttons[picker.selectedIndex]?.click();
  ranges.after(picker);
  return (range, disabled) => {
    picker.disabled = disabled;
    if (picker.value !== range) picker.value = range;
  };
}
