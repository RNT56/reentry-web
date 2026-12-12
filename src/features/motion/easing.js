export const clamp = (x) => Math.min(1, Math.max(0, x));
export function ease(x) {
  const v = clamp(x);
  return v * v * (3 - 2 * v);
}
