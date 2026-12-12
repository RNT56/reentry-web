import { sectors } from "../../src/features/heatmaps/catalog.js";
// One snapshot per column. All returns are invented for the motion study.
const examples = [
  [3.84, 2.1, 1.32, -1.34, 2.88],
  [2.26, 3.21, 1.52, 2.45, 3.74],
  [-2.16, -1.23, 0.56, 1.56, 2.26],
  [1.32, 0.8, 2.5, -1.15, -1.24],
  [0.95, 1.85, 2.65, 0.78, 1.56],
  [-3.16, 1.83, -2.16, -2.58, -1.72],
  [1.93, 2.47, -1.87, 1.35, 2.18],
  [-0.86, 0.52, 1.79, -0.67, -1.92],
  [1.17, -1.25, 0.78, 0.62, 0.44],
  [-1.74, -0.87, -1.13, 1.48, 0.93],
  [0.58, 0.91, -0.76, -0.85, 1.64],
];
export const basket = sectors.map((sector, i) => ({
  ...sector,
  returns: examples[i],
}));
