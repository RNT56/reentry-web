import * as T from "three";
import { workshop, random, tau, ease, motes } from "./model.js";

export function hill() {
  const { group, mesh, box, cylinder, rod, finish, light, torus, glow, ball } =
    workshop();
  const root = new T.Group(),
    rng = random(9),
    base = group(root);
  const chalk = "#fffbeb",
    iron = "#40606a",
    deep = "#192f39",
    cedar = "#80522f",
    orange = "#ff6031";
  const water = finish("#4cc4c5", 0.24, 0.19),
    moss = "#9ac968",
    grass = "#76af5d",
    rock = "#97a595";
  const glass = finish("#186072", 0.61, 0.14),
    leaves = ["#277751", "#3e9555", "#196a56", "#649f4e"];
  const anim = [];
  const riverTime = { value: 0 };
  water.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = riverTime;
    shader.vertexShader =
      "varying vec3 river;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nriver=(modelMatrix*vec4(position,1.)).xyz;",
      );
    shader.fragmentShader =
      "varying vec3 river; uniform float seconds;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        float u=river.z-seconds*.52;
        float wave=sin(river.x*6.+1.8*sin(u*3.1)+u*17.);
        float crosswave=cos(river.x*16.-u*23.+wave*.9);
        float crest=pow(max(0.,wave*crosswave),5.);
        diffuseColor.rgb*=mix(vec3(.06,.32,.54),vec3(.39,1.,1.16),smoothstep(-.46,.0,river.y));
        diffuseColor.rgb+=vec3(.51,.68,.59)*crest*smoothstep(-.05,0.,river.y);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*vec3(.024*wave,0.,.042*crosswave));`,
        );
  };
  function ledge(x, z, w, d, y) {
    box(base, w, y + 0.676, d, x, (y - 0.676) / 2 - 0.14, z, rock, 0.214);
    box(base, w + 0.025, 0.335, d + 0.025, x, y - 0.194, z, "#618b52", 0.149);
    box(
      base,
      w + 0.064,
      0.22,
      d + 0.064,
      x,
      y - 0.111,
      z,
      y > 1 ? moss : grass,
      0.106,
    );
  }
  // Layered basalt and a narrow freshwater gorge.
  box(base, 10.717, 0.529, 9.369, 0, -0.741, 0, "#304d55", 0.18);
  box(base, 10.687, 0.524, 9.348, 0, -0.259, 0, water, 0.118);
  ledge(-3.997, -0.004, 2.65, 9.244, 0.766);
  ledge(-3.94, -2.61, 2.78, 4.026, 1.58);
  ledge(2.024, -0.78, 6.634, 7.615, 1.21);
  ledge(2.059, -2.137, 6.556, 4.891, 2.392);
  ledge(4.093, 3.664, 2.404, 1.935, 0.464);
  ledge(-2.056, -2.434, 2.284, 4.313, 1.376);
  box(base, 1.69, 0.184, 4.336, -1.993, 1.381, -2.417, water, 0.08);
  for (let i = 0; i < 17; i++) {
    const x = -2.626 + 0.081 * i;
    const c = i % 4 ? "#95efe6" : "#edfff8";
    box(base, 0.09, 1.403, 0.213, x, 0.74, -0.24 + rng() * 0.06, c, 0.044);
    const fall = group(root, x, 0, -0.114);
    box(fall, 0.029, 0.278, 0.023, 0, 0, 0, chalk);
    const foam = ball(fall, 0.073, 0, 0, 0.148, chalk, 1);
    const p = rng();
    anim.push((t) => {
      const v = (t * 1.381 + p) % 1;
      fall.position.y = 1.343 - 1.24 * v * v;
      foam.position.set(0, 0.098 - fall.position.y, 0.133 + v * 0.39);
      foam.scale.setScalar(0.112 * Math.sin(Math.PI * v));
    });
  }
  for (let i = 0; i < 79; i++) {
    const x = rng() * 3.88 - 1.11;
    const y = 1.081 * rng() - 0.035;
    const z = 2.997 + 0.291 * rng();
    ball(
      base,
      0.17 + 0.18 * rng(),
      x,
      y,
      z,
      rng() > 0.57 ? "#79897f" : "#b3b69e",
      0,
    ).scale.y = 0.23;
  }
  for (let i = 0; i < 37; i++) {
    const x = rng() * 1.229 - 2.565,
      z = 0.177 + rng() * 4.19;
    const ripple = group(root, x, 0.011, z);
    box(ripple, 0.166 + rng() * 0.218, 0.017, 0.024, 0, 0, 0, "#afffe9");
    anim.push((t) => (ripple.scale.x = 0.64 + 0.34 * Math.cos(2 * t + i)));
  }
  for (let i = 0; i < 10; i++) {
    const x = rng() * 3.91 - 1.083,
      z = 3.62 + rng() * 0.701;
    ball(base, 0.281 * rng() + 0.09, x, 0.023, z, i % 2 ? rock : "#829688", 1);
  }
  // Seams, wildflowers and the ridge trail.
  for (const [x, z, n, y] of [
    [5.354, -4.257, 20, 1.327],
    [5.344, -4.239, 32, 0.619],
    [-1.312, 0.121, 11, 0.74],
  ]) {
    for (let i = 0; i < n; i++)
      box(
        base,
        0.034,
        0.077 + rng() * 0.16,
        0.197,
        x,
        y + 0.026 * Math.sin(i * 0.62),
        z + 0.21 * i,
        i % 5 ? "#79897f" : "#b3b69e",
      );
  }
  for (const [x, y, z] of [
    [4.034, 1.208, 1.781],
    [-3.486, 0.764, 3.396],
    [-4.266, 0.764, 0.686],
    [0.064, 1.21, 2.556],
    [3.907, 2.39, -1.082],
    [4.443, 0.468, 3.858],
  ]) {
    for (let i = 0; i < 16; i++) {
      const u = x + rng() * 0.919 - 0.45,
        v = z + rng() * 0.81 - 0.4;
      cylinder(base, 0.012, 0.162, u, y + 0.081, v, "#426841", 0.011, 5);
      ball(base, 0.052, u, y + 0.186, v, i % 3 ? "#ffc244" : chalk, 0);
    }
  }
  for (let i = 0; i < 12; i++) {
    const z = -3.722 + 0.326 * i;
    cylinder(base, 0.028, 0.31, 4.412, 2.533, z, chalk, 0.028, 8);
    if (i < 11)
      rod(base, [4.412, 2.649, z], [4.412, 2.649, z + 0.326], 0.035, cedar);
  }
  function pine(x, y, z, h) {
    const c = leaves[Math.floor(rng() * leaves.length)];
    cylinder(
      base,
      h * 0.051,
      h * 0.49,
      x,
      y + h * 0.234,
      z,
      cedar,
      h * 0.042,
      7,
    );
    for (let i = 0; i < 3; i++) {
      const r = h * (0.277 - i * 0.048);
      cylinder(
        base,
        r,
        h * 0.489,
        x,
        y + h * (0.473 + i * 0.161),
        z,
        c,
        0.013,
        8,
      ).rotation.y = i * 0.4;
    }
  }
  for (let i = 0; i < 10; i++)
    pine(-0.917 + 0.632 * i, 2.384, -4.169, 1.02 + rng() * 1.056);
  for (let i = 0; i < 5; i++) {
    pine(-4.81, 1.58, -4.032 + i * 0.689, 0.77 + rng() * 0.83);
    pine(-4.86, 0.766, 0.144 + i * 0.902, 0.662 + rng() * 0.934);
    pine(4.849, 2.396, -3.279 + i * 0.699, 0.941 + rng() * 0.687);
  }
  for (const [x, y, z, h] of [
    [-3.116, 1.58, -2.096, 1.051],
    [-3.296, 1.58, -3.58, 1.27],
    [-3.653, 0.764, 0.383, 0.842],
    [-3.117, 0.761, 3.896, 0.891],
    [-3.985, 0.763, 3.589, 1.301],
    [-0.747, 1.21, 1.211, 0.741],
    [-0.51, 1.21, 2.38, 1.31],
    [3.366, 0.46, 4.027, 1.34],
    [4.14, 0.46, 3.612, 1.03],
    [4.84, 0.46, 3.92, 0.641],
    [4.745, 1.21, 1.985, 1.41],
    [3.886, 1.21, 2.316, 0.936],
    [4.22, 1.21, 0.92, 0.865],
  ])
    pine(x, y, z, h);
  for (let i = 0; i < 7; i++) {
    box(
      base,
      0.814,
      0.175,
      0.273,
      0.751,
      2.341 - i * 0.159,
      0.306 + 0.228 * i,
      rock,
      0.029,
    );
    box(
      base,
      0.841,
      0.075,
      0.273,
      0.751,
      2.421 - i * 0.159,
      0.306 + 0.228 * i,
      "#f1dab0",
      0.022,
    );
  }
  for (let i = 0; i < 12; i++) {
    const x = -2.862 + i * 0.147;
    box(base, 0.133, 0.107, 0.812, x, 1.024, 2.041, cedar, 0.023);
  }
  for (const z of [1.71, 2.374]) {
    for (const x of [-2.734, -1.329])
      cylinder(base, 0.045, 1.472, x, 0.743, z, cedar);
    rod(base, [-2.778, 1.475, z], [-1.246, 1.475, z], 0.032, chalk);
  }

  // Observation pavilion with a glazed corner and roof panels.
  const lab = group(root, 2.597, 1.227, 1.413);
  box(lab, 2.246, 1.137, 1.732, 0, 0.552, 0, chalk, 0.08);
  box(lab, 2.307, 0.574, 1.754, 0, 0.622, 0, glass, 0.064);
  for (let i = 0; i < 6; i++)
    box(lab, 0.044, 0.627, 1.78, -1.021 + i * 0.403, 0.597, 0, chalk);
  for (let i = 0; i < 4; i++)
    box(lab, 2.331, 0.62, 0.045, 0, 0.604, -0.764 + i * 0.483, chalk);
  box(lab, 2.501, 0.147, 1.994, 0, 1.133, 0, iron, 0.042);
  for (let i = 0; i < 4; i++) {
    const panel = group(lab, -0.835 + 0.564 * i, 1.332, 0);
    panel.rotation.x = 0.173;
    box(panel, 0.535, 0.061, 1.42, 0, 0, 0, "#275574", 0.023);
    for (let j = 0; j < 6; j++)
      box(panel, 0.511, 0.014, 0.025, 0, 0.037, 0.578 - j * 0.224, "#6493a5");
  }
  box(lab, 0.352, 0.854, 0.098, -0.017, 0.427, 0.912, orange, 0.018);

  // The receiving dish is one revolved parabola with an enamel lip,
  // backing ribs and a suspended feed horn. The gimbal tracks in two axes.
  const dish = group(root, 0.935, 2.394, -1.864);
  cylinder(dish, 1.51, 0.213, 0, 0.118, 0, chalk);
  cylinder(dish, 1.267, 0.32, 0, 0.376, 0, iron);
  cylinder(dish, 0.809, 0.991, 0, 0.962, 0, chalk, 0.454);
  cylinder(dish, 0.709, 0.234, 0, 1.387, 0, orange);
  const turntable = group(dish, 0, 1.422, 0);
  for (const s of [-1, 1]) {
    box(turntable, 0.237, 1.482, 0.436, 0.69 * s, 0.704, 0, iron, 0.076);
    cylinder(turntable, 0.311, 0.335, s * 0.714, 1.395, 0, chalk).rotation.z =
      Math.PI / 2;
    cylinder(turntable, 0.169, 0.383, s * 0.723, 1.395, 0, orange).rotation.z =
      Math.PI / 2;
  }
  const pivot = group(turntable, 0, 1.395, 0);
  cylinder(pivot, 0.334, 0.42, 0, 0.084, 0, iron);
  const bowl = group(pivot, 0, 0.31, 0);
  const points = Array.from({ length: 20 }, (_, i) => {
    const x = i * 0.112;
    return new T.Vector2(x, 0.186 * x * x);
  });
  mesh(
    bowl,
    new T.LatheGeometry(points, 88),
    0,
    0,
    0,
    finish(chalk, 0.113, 0.43, { side: T.DoubleSide }),
  );
  torus(bowl, 2.126, 0.049, 0, 0.842, 0, iron);
  torus(bowl, 2.07, 0.041, 0, 0.815, 0, chalk);
  for (let i = 0; i < 16; i++) {
    const arm = group(bowl);
    arm.rotation.y = (tau * i) / 16;
    for (let j = 0; j < 4; j++) {
      const x = j * 0.53;
      rod(
        arm,
        [x, 0.186 * x * x - 0.018, 0],
        [x + 0.53, 0.186 * (x + 0.53) ** 2 - 0.018, 0],
        0.025,
        steelColor(i),
      );
    }
    if (i % 4 === 0)
      rod(arm, [1.926, 0.707, 0], [0.122, 1.721, 0], 0.034, iron);
  }
  function steelColor(i) {
    return i % 2 ? "#9fb5bb" : "#718788";
  }
  cylinder(bowl, 0.274, 0.388, 0, 1.768, 0, orange, 0.199);
  cylinder(bowl, 0.208, 0.127, 0, 1.994, 0, deep, 0.172);
  cylinder(bowl, 0.139, 0.043, 0, 2.067, 0, light("#ffe178", 2));
  glow(bowl, 0.942, 0, 2.132, 0, "#ffbe5e", 0.46);
  const waves = [];
  for (let i = 0; i < 3; i++) {
    const line = new T.MeshBasicMaterial({
      color: "#10a88d",
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    waves.push(torus(bowl, 1, 0.023, 0, 2.6, 0, line));
  }
  anim.push((t) => {
    turntable.rotation.y = 1.504 + 0.448 * Math.sin(0.53 * t);
    pivot.rotation.x = 0.996 + 0.192 * Math.cos(0.642 * t);
    waves.forEach((v, i) => {
      const f = (t * 0.378 + i / 3) % 1;
      v.position.y = 2.18 + f * 2.35;
      v.scale.setScalar(0.176 + 0.998 * f);
      v.material.opacity = 0.8 * Math.sin(f * Math.PI);
    });
  });
  // Repeater mast and aerial tramway.
  const mast = group(root, 3.539, 2.393, -2.686);
  cylinder(mast, 0.604, 0.219, 0, 0.107, 0, iron);
  for (let i = 0; i < 4; i++) {
    const face = group(mast);
    face.rotation.y = (i * tau) / 4;
    for (let k = 0; k < 6; k++) {
      const a = 0.374 - k * 0.051,
        b = a - 0.051,
        y = 0.169 + k * 0.682;
      rod(face, [a, y, a], [b, y + 0.682, b], 0.043, k % 2 ? chalk : orange);
      rod(face, [-a, y, a], [b, y + 0.682, b], 0.026, k % 2 ? chalk : orange);
      rod(face, [-a, y, a], [a, y, a], 0.03, iron);
    }
  }
  rod(mast, [0, 4.218, 0], [0, 5.037, 0], 0.03, iron);
  cylinder(mast, 0.201, 0.772, 0, 4.079, 0, chalk, 0.144);
  ball(mast, 0.077, 0, 5.049, 0, light(orange, 2));
  const blink = glow(mast, 1.407, 0, 5.049, 0, "#ff5424", 1);
  anim.push(
    (t) => (blink.material.opacity = 0.97 * Math.pow(Math.sin(t * 2.257), 8)),
  );
  for (const [x, y, z] of [
    [-4.044, 0.766, 2.202],
    [-0.446, 2.384, -0.793],
  ]) {
    box(base, 0.888, 0.14, 0.83, x, y + 0.066, z, iron);
    cylinder(base, 0.127, 2.109, x, y + 1.073, z, iron);
    box(base, 0.939, 0.173, 0.621, x, y + 2.123, z, orange, 0.052);
  }
  const a = new T.Vector3(-4.044, 2.981, 2.202),
    b = new T.Vector3(-0.446, 4.606, -0.793);
  rod(base, a.toArray(), b.toArray(), 0.028, deep);
  const tram = group(root);
  rod(tram, [0, 0, 0], [0, -0.624, 0], 0.031, deep);
  box(tram, 0.787, 0.685, 0.665, 0, -0.959, 0, orange, 0.103);
  box(tram, 0.802, 0.351, 0.679, 0, -0.902, 0, glass, 0.062);
  box(tram, 0.846, 0.097, 0.716, 0, -0.645, 0, chalk, 0.041);
  box(tram, 0.039, 0.398, 0.699, 0, -0.913, 0, orange);
  tram.rotation.y = 0.689;
  anim.push((t) => {
    tram.position.lerpVectors(
      a,
      b,
      0.19 + 0.607 * ease(0.5 + 0.5 * Math.sin(t * 0.599)),
    );
    tram.rotation.z = 0.058 * Math.sin(t * 2.44);
  });
  // Swifts wheel on separate arcs above the western slope.
  for (let i = 0; i < 3; i++) {
    const swift = group(root),
      wings = [];
    for (const s of [-1, 1]) {
      const wing = group(swift);
      rod(wing, [0, 0, 0], [s * 0.17, 0.084, 0], 0.024, iron);
      rod(wing, [s * 0.17, 0.084, 0], [s * 0.31, 0.029, 0.049], 0.017, iron);
      wings.push(wing);
    }
    anim.push((t) => {
      const a = 0.43 * t + i * 0.55;
      swift.position.set(
        -2.844 + 1.694 * Math.cos(a),
        4.835 + 0.27 * Math.cos(t + i) + i * 0.224,
        0.922 + 2.484 * Math.sin(a),
      );
      swift.rotation.y = -a;
      wings[0].rotation.z = 0.43 * Math.sin(6.6 * t + i);
      wings[1].rotation.z = -wings[0].rotation.z;
    });
  }
  // Pools of light follow the trail to the observatory. A single light in
  // the gorge catches the falling spray, a second travels with the tram.
  const trail = finish("#ffce88", 0.12, 0.21, { emissive: "#ffa63e" });
  const guides = [];
  for (const [x, y, z] of [
    [-2.73, 1.48, 2.38],
    [-1.33, 1.48, 2.38],
    [-4.046, 0.76, 2.82],
    [2.16, 1.2, 2.52],
    [2.94, 1.2, 2.52],
    [4.42, 2.63, -3.69],
    [4.42, 2.63, -0.21],
    [-0.16, 2.39, -2.91],
  ]) {
    cylinder(base, 0.043, 0.262, x, y + 0.127, z, deep, 0.043, 8);
    cylinder(base, 0.049, 0.107, x, y + 0.313, z, trail);
    cylinder(base, 0.073, 0.035, x, y + 0.381, z, iron);
    guides.push(glow(root, 1.2, x, y + 0.319, z, "#ff941e"));
  }
  for (let i = 0; i < 7; i++) {
    const z = 0.448 + i * 0.228;
    box(base, 0.735, 0.019, 0.016, 0.751, 2.433 - i * 0.159, z, trail);
  }
  const cascade = new T.PointLight("#42f6ff", 0, 3.54);
  cascade.position.set(-1.88, 0.8, 0.42);
  const cabin = new T.PointLight("#ffb057", 0, 4.84);
  cabin.position.set(0, 0.82, 1.256);
  lab.add(cabin);
  root.add(cascade);
  const lantern = glow(tram, 1.36, 0, -1.24, 0.317, "#ffc962");
  const receiver = new T.PointLight("#7defff", 0, 3.8);
  receiver.position.set(0, 1.412, 0);
  bowl.add(receiver);
  const underlight = new T.PointLight("#ff9d41", 0, 3.7);
  underlight.position.y = -1.435;
  tram.add(underlight);
  glass.emissive.set("#ffb44d");
  const duskColor = new T.Color("#4fffe5"),
    daylight = new T.Color("#139b79");
  const spray = motes(root, 48, "#bbfffd", 1.58);
  const fireflies = motes(root, 72, "#ffce56", 3.9);
  const drift = Array.from({ length: 72 }, () => [rng(), rng(), rng(), rng()]);
  // Clusters of bent blades and exposed sandstone in the cut sides.
  for (const [x, y, z] of [
    [-4, 0.76, 3.89],
    [4, 1.21, 2.41],
    [3, 2.39, -3.1],
    [-3.4, 1.58, -1.47],
    [4.18, 0.46, 4.22],
    [-0.472, 1.21, 2.606],
  ]) {
    for (let i = 0; i < 42; i++) {
      const tuft = cylinder(
        base,
        0.039,
        0.08 + 0.17 * rng(),
        x + 1.4 * rng() - 0.7,
        y + 0.057,
        z + 0.66 * rng() - 0.33,
        i % 2 ? "#5d9243" : "#9dcb57",
        0.001,
        4,
      );
      tuft.rotation.z = rng() - 0.5;
    }
  }
  for (const [x, z, width, h] of [
    [-4, 4.616, 2.25, 0.42],
    [4.09, 4.637, 2.0, 0.22],
    [2.043, 3.026, 6.21, 0.95],
  ]) {
    for (let i = 0; i < 30; i++) {
      const slab = ball(
        base,
        0.19,
        x + (rng() - 0.5) * width,
        h * rng() - 0.037,
        z,
        rng() > 0.45 ? "#a59f88" : "#637b75",
        0,
      );
      slab.scale.set(
        0.12 + 0.26 * rng(),
        0.053 + 0.091 * rng(),
        0.065 + 0.06 * rng(),
      );
    }
  }
  return {
    root,
    size: [15.523, 13.786],
    center: 2.488,
    elevation: 0.494,
    yaw: 0.705,
    update(t, { dusk = 0 }) {
      riverTime.value = t;
      cascade.intensity = 0.22 + 2.35 * dusk;
      receiver.intensity = dusk * (2.84 + 0.81 * Math.sin(t * 2.375));
      cabin.intensity = 2.93 * dusk;
      underlight.intensity = 1.84 * dusk;
      lantern.material.opacity = 0.09 + 0.81 * dusk;
      glass.emissiveIntensity = dusk * 1.23;
      trail.emissiveIntensity = 0.31 + dusk * 3;
      guides.forEach((g) => (g.material.opacity = 0.09 + dusk * 0.86));
      waves.forEach((w) =>
        w.material.color.copy(daylight).lerp(duskColor, dusk),
      );
      drift.forEach(([a, b, c, p], i) => {
        const q = t * (0.49 + c * 0.84) + tau * p;
        const f = (t * (1.15 + b) + p) % 1;
        if (i < 48)
          spray(
            i,
            -2.63 + 1.35 * a + 0.21 * f * Math.sin(i),
            0.046 + f * (1 - f) * 1.6 * c,
            0.067 + f * (0.425 + b * 0.43),
            0.31 * (1 - f * f),
          );
        const flash = Math.max(0, Math.sin(q * 1.61)) ** 2;
        const y = a < 0.38 ? 0.86 : b < 0.45 ? 2.54 : 1.34;
        fireflies(
          i,
          -4.95 + 9.9 * a + 0.46 * Math.sin(q),
          y + 1.62 * c + 0.23 * Math.cos(q),
          -4.1 + b * 8.46 + 0.4 * Math.cos(q),
          (0.14 + 0.53 * dusk) * flash,
        );
      });
      anim.forEach((action) => action(t));
    },
  };
}
