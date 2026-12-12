import * as T from "three";
import { workshop, texture, tau, ease, motes } from "./model.js";

export function mint() {
  const { group, box, cylinder, pipe, finish, light, torus, glow, decal } =
    workshop();
  const root = new T.Group();
  const steel = finish("#b8c6c1", 0.81, 0.238),
    brass = finish("#e99b38", 0.71, 0.295);
  const gold = finish("#ffcc50", 0.62, 0.24),
    sunny = finish("#ffde75", 0.34, 0.32);
  const porcelain = finish("#fff5db", 0.09, 0.31),
    pine = finish("#0d5749", 0.31, 0.32);
  const jade = finish("#18a87c", 0.3, 0.24),
    black = finish("#1c3639", 0.41, 0.4);
  const red = finish("#f15c32", 0.19, 0.25),
    bright = light("#a4ffc6", 2);
  const glass = finish("#9afae2", 0.17, 0.071, {
    transparent: true,
    opacity: 0.187,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const base = group(root);

  function foot(x, y, z, w, h, d) {
    box(base, w, h, d, x, y, z, pine, 0.16);
    box(base, w + 0.03, 0.07, d + 0.03, x, y + h / 2 - 0.121, z, brass, 0.028);
    box(
      base,
      w - 0.135,
      0.126,
      d - 0.135,
      x,
      y + h / 2 + 0.011,
      z,
      porcelain,
      0.053,
    );
  }
  foot(0, 0.034, 0, 12.41, 0.67, 6.079);
  box(base, 11.94, 0.09, 5.639, 0, 0.437, 0, "#cad5c4", 0.04);
  for (const s of [-1, 1])
    for (const k of [-1, 1]) {
      const x = s * 5.734,
        z = k * 2.568;
      cylinder(base, 0.133, 0.035, x, 0.49, z, steel);
      box(base, 0.174, 0.017, 0.024, x, 0.51, z, black).rotation.y = 0.786;
    }
  for (const x of [-4.94, -2.14, 0.2, 2.4, 4.87]) {
    for (const z of [-0.61, 0.91]) {
      box(base, 0.364, 0.786, 0.32, x, 0.784, z, pine, 0.046);
      box(base, 0.539, 0.131, 0.553, x, 0.55, z, steel, 0.025);
    }
  }
  // Chain bed, rollers and brass hubs.
  box(base, 10.94, 0.394, 1.738, 0, 1.183, 0.15, black, 0.093);
  for (let i = 0; i < 36; i++) {
    const x = i * 0.302 - 5.287;
    cylinder(base, 0.13, 1.859, x, 1.31, 0.15, steel, 0.13, 16).rotation.x =
      Math.PI / 2;
    cylinder(base, 0.055, 2.009, x, 1.31, 0.15, brass, 0.055, 12).rotation.x =
      Math.PI / 2;
  }
  for (const z of [-0.793, 1.093]) {
    box(base, 10.89, 0.353, 0.176, 0, 1.236, z, pine, 0.077);
    box(base, 10.683, 0.045, 0.176, 0, 1.104, z, brass);
    for (let i = 0; i < 8; i++) {
      const arrow = group(base, i * 0.37 - 3.85, 1.292, z + 0.094);
      for (const s of [-1, 1])
        box(
          arrow,
          0.17,
          0.047,
          0.03,
          s === 1 ? 0 : 0.001,
          0.047 * s,
          0,
          porcelain,
        ).rotation.z = -s * 0.667;
    }
  }
  const euro = texture((ctx, w, h) => {
    ctx.font = "bold 300px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#a8681b";
    ctx.fillText("€", w / 2, h * 0.54);
  });
  function coin(p, x, y, z) {
    const c = group(p, x, y, z);
    cylinder(c, 0.603, 0.148, 0, 0, 0, gold, 0.603, 48);
    cylinder(c, 0.547, 0.018, 0, 0.071, 0, sunny, 0.547, 48);
    torus(c, 0.546, 0.027, 0, 0.08, 0, brass);
    decal(c, 1.03, 1.03, 0, 0.084, 0, euro, true);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * tau;
      box(
        c,
        0.024,
        0.113,
        0.025,
        0.6 * Math.cos(a),
        0,
        0.6 * Math.sin(a),
        brass,
      );
    }
    return c;
  }
  function tile(p, x, y, z, extra = false) {
    const token = group(p, x, y, z);
    box(token, 1.184, 0.151, 1.184, 0, 0, 0, extra ? gold : jade, 0.061);
    box(token, 1.03, 0.024, 1.03, 0, 0.075, 0, extra ? sunny : pine, 0.011);
    for (let i = 0; i < 3; i++)
      box(
        token,
        0.112,
        0.02,
        0.243 + i * 0.175,
        (i - 1) * 0.233,
        0.094,
        0.19 - i * 0.088,
        porcelain,
        0.008,
      );
    box(token, 0.38, 0.034, 0.018, 0, 0, 0.592, extra ? pine : sunny);
    return token;
  }
  // Coins feed from a transparent magazine through the bottom of the sleeve.
  const hopper = group(root, -4.764, 1.56, 0.15);
  for (const s of [-1, 1])
    for (const k of [-1, 1]) {
      cylinder(hopper, 0.048, 2.37, s * 0.61, 1.026, k * 0.61, brass);
    }
  cylinder(hopper, 0.817, 2.196, 0, 1.256, 0, glass);
  cylinder(hopper, 0.866, 0.225, 0, 0.337, 0, pine);
  cylinder(hopper, 0.878, 0.064, 0, 0.456, 0, brass);
  cylinder(hopper, 0.881, 0.123, 0, 2.28, 0, brass);
  cylinder(hopper, 0.759, 0.191, 0, 2.446, 0, porcelain, 0.605);
  cylinder(hopper, 0.223, 0.118, 0, 2.597, 0, pine);
  const column = group(hopper);
  for (let i = 0; i < 10; i++) coin(column, 0, 0.21 + i * 0.186, 0);
  const incoming = [0, 1, 2].map(() => coin(root, 0, 1.529, 0.15));
  const outgoing = [0, 1, 2].map(() => tile(root, 0, 1.53, 0.15));

  // Reciprocating press. The eccentric and the piston use the same phase.
  const press = group(root, 0, 0, 0.15);
  for (const s of [-1, 1])
    for (const k of [-1, 1]) {
      const x = s * 1.152,
        z = k * 1.313;
      cylinder(press, 0.168, 3.722, x, 2.34, z, steel);
      for (const y of [0.91, 3.594]) {
        cylinder(press, 0.255, 0.814, x, y, z, pine);
        cylinder(press, 0.272, 0.081, x, y + 0.33, z, brass);
      }
      cylinder(press, 0.348, 0.162, x, 0.553, z, brass);
    }
  box(press, 3.317, 0.915, 3.367, 0, 4.248, 0, pine, 0.173);
  box(press, 3.288, 0.097, 3.306, 0, 4.534, 0, brass, 0.047);
  box(press, 3.125, 0.325, 3.224, 0, 4.693, 0, porcelain, 0.133);
  for (const s of [-1, 1]) {
    for (let j = 0; j < 7; j++)
      box(
        press,
        0.045,
        0.252,
        0.088,
        1.657 * s,
        4.17,
        (j - 3) * 0.258,
        black,
        0.021,
      );
  }
  cylinder(press, 0.666, 0.354, 0, 3.771, 0, brass);
  const die = group(press);
  cylinder(die, 0.35, 1.993, 0, 1.183, 0, steel);
  cylinder(die, 0.656, 0.264, 0, 0.281, 0, pine);
  box(die, 1.662, 0.225, 1.686, 0, 0.124, 0, brass, 0.061);
  const bearing = group(press, 0, 4.859, 0);
  cylinder(bearing, 0.85, 0.247, 0, 0, 0, pine);
  cylinder(bearing, 0.678, 0.076, 0, 0.138, 0, brass);
  cylinder(bearing, 0.514, 0.237, 0, 0.247, 0, steel);
  cylinder(bearing, 0.229, 0.051, 0, 0.381, 0, black);
  const rotor = group(press, 0, 4.29, 1.785);
  // Meshed 28 and 14 tooth wheels share the same pitch and a 2:1 ratio.
  const pinion = group(press, 1.206, 4.29, 1.785);
  cylinder(pinion, 0.375, 0.148, 0, 0, 0, steel, 0.375, 40).rotation.x =
    Math.PI / 2;
  cylinder(pinion, 0.259, 0.162, 0, 0, 0, pine).rotation.x = Math.PI / 2;
  cylinder(pinion, 0.115, 0.196, 0, 0, 0, brass, 0.115, 6).rotation.x =
    Math.PI / 2;
  for (const [wheel, n] of [
    [rotor, 28],
    [pinion, 14],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n;
      const r = (n * 1.206) / 42;
      box(
        wheel,
        0.082,
        0.127,
        0.121,
        r * Math.sin(a),
        r * Math.cos(a),
        0,
        brass,
        0.014,
      ).rotation.z = -a;
    }
  }
  for (const [r, z, c] of [
    [0.766, 0, brass],
    [0.649, 0.055, black],
    [0.198, 0.161, gold],
  ]) {
    cylinder(rotor, r, 0.151, 0, 0, z, c, r, 48).rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 6; i++)
    box(rotor, 1.275, 0.064, 0.089, 0, 0, 0.131, brass, 0.018).rotation.z =
      (i * tau) / 12;
  torus(rotor, 0.494, 0.048, 0, 0, 0.181, jade).rotation.x = 0;
  cylinder(rotor, 0.092, 0.146, 0, 0.494, 0.249, porcelain).rotation.x =
    Math.PI / 2;
  box(press, 0.374, 0.141, 0.04, -1.238, 4.18, 1.688, bright, 0.019);
  glow(press, 1.04, -1.238, 4.18, 1.719, "#3cff83", 0.27);
  // A separate copper return runs from the press down to the deduction tray.
  foot(-2.817, 0.701, 2.143, 2.961, 0.39, 1.206);
  box(base, 2.644, 0.116, 0.886, -2.817, 0.999, 2.143, black, 0.055);
  pipe(
    press,
    [
      [-1.42, 3.919, 1.186],
      [-1.91, 3.919, 1.186],
      [-2.219, 3.842, 1.35],
      [-2.449, 3.424, 1.934],
      [-2.478, 2.981, 2.001],
      [-2.478, 2.65, 2.001],
    ],
    0.227,
    brass,
    0.51,
  );
  cylinder(base, 0.309, 0.249, -2.478, 2.634, 2.151, red);
  for (let i = 0; i < 3; i++) {
    const x = -3.614 + i * 0.692;
    for (let j = 0; j < 3 + i; j++)
      cylinder(
        base,
        0.295,
        0.118,
        x,
        1.12 + j * 0.132,
        2.147,
        j % 2 ? brass : gold,
      );
  }
  const returnCoin = coin(root, -2.478, 0, 2.151);
  returnCoin.scale.setScalar(0.43);
  // One tablet per five shares. The additional tablets are gold.
  const stack = group(root, 4.671, 1.449, 0.15);
  const blocks = [];
  for (let i = 0; i < 22; i++) {
    const piece = tile(stack, 0, 0.077 + i * 0.126, 0, i >= 20);
    piece.scale.y = 0.81;
    blocks.push(piece);
  }
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) {
      const x = 4.671 + s * 0.647,
        z = 0.15 + k * 0.652;
      cylinder(base, 0.053, 3.164, x, 2.932, z, brass);
      cylinder(base, 0.098, 0.193, x, 4.504, z, pine);
    }
  }
  for (const x of [-3.627, 3.609]) {
    const p = group(root, x, 0, -1.96);
    cylinder(p, 0.463, 0.206, 0, 0.595, 0, black);
    cylinder(p, 0.32, 1.769, 0, 1.582, 0, jade);
    for (let j = 0; j < 4; j++)
      cylinder(p, 0.357, 0.146, 0, 1.066 + j * 0.451, 0, brass);
    pipe(
      root,
      [
        [x, 2.42, -1.96],
        [x, 3.59, -1.96],
        [x * 0.92, 3.987, -1.93],
        [x * 0.74, 4.083, -1.92],
        [x * 0.33, 4.083, -1.21],
      ],
      0.127,
      brass,
      0.67,
    );
  }
  // An analogue quantity dial echoes the selected target.
  foot(2.612, 0.936, 2.051, 2.189, 0.879, 1.263);
  const gauge = group(root, 2.59, 1.725, 2.289);
  gauge.rotation.x = -0.565;
  for (const [r, z, c] of [
    [0.867, 0, pine],
    [0.786, 0.131, brass],
    [0.676, 0.214, porcelain],
  ])
    cylinder(gauge, r, 0.172, 0, 0, z, c, r, 64).rotation.x = Math.PI / 2;
  for (let i = 0; i < 11; i++) {
    const a = 1.31 - (2.62 * i) / 10;
    box(
      gauge,
      0.035,
      i % 5 ? 0.092 : 0.162,
      0.02,
      -0.524 * Math.sin(a),
      0.524 * Math.cos(a),
      0.309,
      i === 10 ? red : black,
    ).rotation.z = a;
  }
  const dial = texture(
    (ctx, w, h) => {
      ctx.textAlign = "center";
      ctx.font = "bold 60px monospace";
      ctx.fillStyle = "#274642";
      ctx.fillText("100   105   110", w / 2, h * 0.67);
    },
    640,
    120,
  );
  decal(gauge, 0.923, 0.173, 0, -0.249, 0.306, dial);
  const sparkle = glow(die, 2.079, 0, 0.052, 0.804, "#ffa329", 0.7);
  const pressLamp = new T.PointLight("#ffc35f", 1, 2.463);
  pressLamp.position.set(0, 2.194, 0.88);
  root.add(pressLamp);
  const needle = group(gauge, 0, 0, 0.346);
  const sparks = motes(root, 48, "#ffbe42", 5.2);
  const guides = motes(root, 12, "#67ffb5", 2.84);
  const bellows = group(press, 0, 3.546, 0);
  for (let i = 0; i < 8; i++)
    cylinder(
      bellows,
      0.413,
      0.062,
      0,
      -0.071 - i * 0.125,
      0,
      i % 2 ? steel : brass,
    );
  // A ruled rail behind the tiles gives each five-share increment a mark.
  box(base, 0.194, 2.966, 0.094, 5.51, 2.968, 0.761, pine, 0.027);
  for (let i = 0; i <= 22; i++)
    box(
      base,
      i % 5 ? 0.092 : 0.17,
      0.022,
      0.015,
      5.51,
      1.473 + i * 0.126,
      0.812,
      i >= 20 ? sunny : porcelain,
    );
  box(needle, 0.058, 0.547, 0.045, 0, 0.207, 0, red, 0.02);
  cylinder(needle, 0.101, 0.063, 0, 0, 0.029, black).rotation.x = Math.PI / 2;

  return {
    root,
    size: [14.94, 10.25],
    center: 1.757,
    yaw: 0.499,
    elevation: 0.507,
    update(t, { extra = 5 }) {
      const f = (t / 2) % 1;
      const transfer = ease((f - 0.295) / 0.669);
      rotor.rotation.z = f * tau;
      pinion.rotation.z = -f * tau * 2;
      die.position.y = 2.844 - 1.228 * (0.5 + 0.5 * Math.cos(tau * f)) ** 2.5;
      bellows.scale.y = 3.155 - die.position.y;
      for (let i = 0; i < 48; i++) {
        const age = Math.min(1, f * (2.94 + (i % 6) * 0.31));
        const a = i * 2.39996;
        const r = 0.69 + age * (0.73 + 0.19 * (i % 4));
        const lift = age * (1 - age) * (1 + (i % 7) * 0.441);
        sparks(
          i,
          Math.sin(a) * r,
          1.634 + lift - 0.537 * age,
          0.15 + Math.cos(a) * r,
          0.39 * (1 - age) ** 2,
        );
      }
      for (let i = 0; i < 12; i++) {
        const u = (i / 12 + transfer * 0.5) % 1;
        guides(
          i,
          -4.731 + u * 9.462,
          1.353,
          1.19,
          0.334 * Math.sin(u * Math.PI),
        );
      }
      sparkle.material.opacity = 0.95 * Math.exp(-f * 23);
      pressLamp.intensity = 2.59 * Math.exp(-f * 19) + 0.44;
      column.position.y = -0.183 * transfer;
      for (let i = 0; i < 3; i++) {
        const a = incoming[i],
          b = outgoing[i];
        a.position.x = -4.671 + (i + transfer) * 1.557;
        b.position.x = (i + transfer) * 1.557;
        b.scale.x = b.scale.z = i === 2 ? 1 - ease((f - 0.671) / 0.28) : 1;
      }
      const fall = (f * 2) % 1;
      returnCoin.position.y = 2.497 - 0.953 * fall * fall;
      returnCoin.rotation.z = 3.14 * fall;
      blocks.forEach((v, i) => {
        const fraction = Math.min(1, Math.max(0, 20 + extra / 5 - i));
        v.visible = fraction > 0;
        v.scale.y = 0.81 * fraction;
        v.position.y = 0.077 + i * 0.126 - (1 - fraction) * 0.063;
      });
      needle.rotation.z = 1.31 - extra * 0.262;
    },
  };
}
