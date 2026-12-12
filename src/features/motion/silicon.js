import * as T from "three";
import { reentryMarkPaths } from "../../shared/brand.js";
import { workshop, random, texture, tau, ease, motes } from "./model.js";

function signature() {
  return texture((ctx, w, h) => {
    ctx.translate(0.5 * w, 0.5 * h);
    ctx.rotate(-0.64);
    ctx.translate(-0.39 * w, -0.37 * h);
    ctx.scale((w * 0.75) / 64, (h * 0.75) / 64);
    const paths = new DOMParser().parseFromString(
      "<svg>" + reentryMarkPaths + "</svg>",
      "image/svg+xml",
    );
    const shades = ["#8a671f", "#ffdb7c", "#ffeab0", "#fff5d5", "#e3b558"];
    paths.querySelectorAll("path").forEach((el, i) => {
      const p = new Path2D(el.getAttribute("d"));
      ctx.fillStyle = ctx.strokeStyle = shades[i];
      if (el.hasAttribute("stroke")) ctx.stroke(p);
      else ctx.fill(p);
    });
  });
}

export function silicon() {
  const { group, box, cylinder, rod, finish, light, torus, glow, decal, ball } =
    workshop();
  const root = new T.Group(),
    rng = random(57);
  const gold = finish("#ffbc53", 0.8, 0.26),
    copper = finish("#e79a50", 0.6, 0.27);
  const dark = finish("#0e2225", 0.65, 0.3),
    black = finish("#111a1d", 0.33, 0.46),
    silver = finish("#b1c8c0", 0.78, 0.24);
  const jade = finish("#0b5c53", 0.53, 0.32),
    mint = light("#4affbc", 2),
    signal = light("#c8fff3", 3);
  const contact = finish("#26928a", 0.51, 0.22);
  const shell = finish("#77fce9", 0.31, 0.1, {
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const base = group(root);
  box(base, 9.44, 0.38, 9.44, 0, -0.415, 0, dark, 0.16);
  box(base, 9.4, 0.036, 9.4, 0, -0.204, 0, copper, 0.016);
  box(base, 9.43, 0.155, 9.43, 0, -0.094, 0, jade, 0.061);
  box(base, 9.3, 0.047, 9.3, 0, -0.015, 0, "#063c37", 0.022);
  const substrate = group(root),
    die = group(root),
    lens = group(root),
    lid = group(root);
  const paths = [];
  for (let i = 0; i < 4; i++) {
    const side = group(base);
    side.rotation.y = (Math.PI * i) / 2;
    const edge = group(substrate);
    edge.rotation.y = side.rotation.y;
    // Bus lanes leave the socket, fan out in pairs and end at plated vias.
    for (let j = 0; j < 31; j++) {
      const n = j - 15;
      const a = 0.126 * n,
        b = 0.214 * n;
      const turn = 2.48 + (15 - Math.abs(n)) * 0.043;
      const stop = 4.26 - rng() * 0.49;
      const points = [
        [a, 0.043, 2.1],
        [a, 0.043, turn],
        [b, 0.043, turn + Math.abs(a - b)],
        [b, 0.043, stop],
      ];
      const color = j % 5 === 1 ? gold : contact;
      const path = new T.CurvePath();
      for (let k = 1; k < points.length; k++) {
        if (points[k][2] === points[k - 1][2]) continue;
        rod(side, points[k - 1], points[k], 0.019, color, 6);
        path.add(
          new T.LineCurve3(
            new T.Vector3(...points[k - 1]),
            new T.Vector3(...points[k]),
          ),
        );
      }
      cylinder(side, 0.058, 0.022, b, 0.039, stop, gold, 0.058, 12);
      cylinder(side, 0.029, 0.026, b, 0.045, stop, black, 0.029, 12);
      if (j % 3 === 0) {
        const pulse = group(side);
        cylinder(
          pulse,
          0.046,
          0.048,
          0,
          0,
          0,
          j % 2 ? mint : signal,
          0.046,
          10,
        );
        glow(pulse, 0.56, 0, 0.053, 0, "#27ffaf", 0.72);
        paths.push({ path, pulse, offset: rng(), rate: 0.32 + rng() * 0.32 });
      }
      // Alternating solder fingers along the floating carrier.
      box(edge, 0.083, 0.194, 0.298, a, -0.144, 2.192, gold);
      box(edge, 0.083, 0.128, 0.09, a, -0.249, 2.3, copper);
      box(edge, 0.059, 0.168, 0.261, a, 0.008, 2.226, black);
      box(side, 0.137, 0.029, 0.309, b, 0.028, 4.432, gold, 0.009);
    }
    for (const s of [-1, 1]) {
      for (let k = 0; k < 8; k++) {
        const x = s * (2.61 + 0.139 * k);
        box(side, 0.081, 0.143, 0.27, x, 0.103, 2.43, black, 0.019);
        box(side, 0.083, 0.128, 0.048, x, 0.095, 2.575, silver);
        box(side, 0.083, 0.128, 0.048, x, 0.095, 2.285, silver);
      }
      for (let j = 0; j < 3; j++) {
        const z = 2.769 + j * 0.337;
        cylinder(side, 0.147, 0.283, s * 3.897, 0.199, z, silver);
        cylinder(side, 0.155, 0.191, s * 3.897, 0.153, z, black);
        box(side, 0.206, 0.014, 0.025, s * 3.897, 0.34, z, dark);
      }
    }
    cylinder(side, 0.375, 0.104, 4.066, 0.054, 4.069, black);
    torus(side, 0.302, 0.048, 4.066, 0.113, 4.069, gold);
    cylinder(side, 0.212, 0.12, 4.066, 0.127, 4.069, silver, 0.212, 6);
    box(side, 0.303, 0.021, 0.055, 4.066, 0.182, 4.069, dark).rotation.y = 0.8;
    box(side, 0.535, 0.294, 1.399, 4.284, 0.158, 1.681, dark, 0.05);
    for (let j = 0; j < 9; j++)
      box(side, 0.561, 0.074, 0.071, 4.284, 0.303, 1.122 + j * 0.144, silver);
    const metal = group(lid);
    metal.rotation.y = side.rotation.y;
    for (let j = 0; j < 19; j++)
      box(metal, 0.097, 0.097, 0.122, (j - 9) * 0.209, -0.076, 2.066, gold);
    const upper = group(die);
    upper.rotation.y = side.rotation.y;
    box(upper, 3.98, 0.088, 0.048, 0, 0.087, 1.973, mint, 0.017);
    for (let j = 0; j < 16; j++)
      box(
        upper,
        0.144,
        0.139,
        0.135,
        (j - 7.5) * 0.216,
        0.127,
        1.8,
        gold,
        0.012,
      );
  }
  // Socket, contact grid, green laminate and a tiled, iridescent die.
  box(base, 4.91, 0.222, 4.91, 0, 0.152, 0, black, 0.105);
  box(base, 4.64, 0.046, 4.64, 0, 0.267, 0, gold, 0.021);
  box(base, 4.45, 0.128, 4.45, 0, 0.289, 0, dark, 0.057);
  for (let i = -9; i <= 9; i++)
    for (let j = -9; j <= 9; j++) {
      cylinder(base, 0.064, 0.073, i * 0.22, 0.374, j * 0.22, gold, 0.056, 8);
    }
  box(substrate, 4.64, 0.201, 4.64, 0, 0, 0, jade, 0.054);
  box(substrate, 4.42, 0.046, 4.42, 0, 0.103, 0, mint, 0.02);
  box(substrate, 4.31, 0.137, 4.31, 0, 0.158, 0, black, 0.053);
  for (let x = -7; x <= 7; x++)
    for (let z = -7; z <= 7; z++) {
      box(
        substrate,
        0.217,
        0.022,
        0.217,
        0.27 * x,
        0.227,
        0.27 * z,
        x % 2 ? gold : contact,
      );
    }
  box(die, 4.06, 0.139, 4.06, 0, 0, 0, copper, 0.045);
  box(die, 3.91, 0.115, 3.91, 0, 0.097, 0, dark, 0.036);
  const iridescence = [
    "#2278bc",
    "#24528c",
    "#2794a8",
    "#5f50ab",
    "#209878",
    "#278ba7",
  ].map((c) => finish(c, 0.47, 0.21));
  for (let x = 0; x < 8; x++)
    for (let z = 0; z < 8; z++) {
      const px = x * 0.402 - 1.406,
        pz = z * 0.402 - 1.406;
      box(
        die,
        0.389,
        0.036,
        0.389,
        px,
        0.184,
        pz,
        iridescence[Math.floor(rng() * 6)],
      );
      for (let i = 0; i < 3; i++)
        box(die, 0.044, 0.014, 0.277, px + (i - 1) * 0.106, 0.201, pz, contact);
    }
  box(lens, 4.14, 0.238, 4.14, 0, 0, 0, shell, 0.083);
  for (const s of [-1, 1]) {
    box(lens, 4.017, 0.041, 0.046, 0, 0.035, s * 2.045, mint);
    box(lens, 0.046, 0.041, 4.017, s * 2.045, 0.035, 0, mint);
  }
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      cylinder(lens, 0.097, 0.32, 1.883 * a, 0, 1.883 * b, gold);
      glow(lens, 1.19, 1.883 * a, 0.055, 1.883 * b, "#52ffcf", 0.53);
    }
  box(lid, 4.34, 0.174, 4.34, 0, 0.067, 0, silver, 0.07);
  box(lid, 4.28, 0.074, 4.28, 0, 0.166, 0, gold, 0.035);
  box(lid, 4.173, 0.322, 4.173, 0, 0.337, 0, dark, 0.133);
  box(lid, 3.826, 0.052, 3.826, 0, 0.505, 0, jade, 0.025);
  box(lid, 3.742, 0.056, 3.742, 0, 0.517, 0, black, 0.025);
  decal(lid, 3.21, 3.21, 0, 0.551, 0, signature(), true);
  for (let i = 0; i < 4; i++) {
    const bracket = group(lid);
    bracket.rotation.y = (i * tau) / 4;
    for (let j = 0; j < 6; j++)
      box(bracket, 0.101, 0.017, 0.031, 0.759 + j * 0.153, 0.559, 1.656, gold);
    cylinder(bracket, 0.092, 0.012, 1.66, 0.553, 1.656, i === 1 ? mint : gold);
  }
  // Fibre pulses carry the scan vertically as the package opens.
  const beams = [];
  for (const s of [-1, 1])
    for (const q of [-1, 1]) {
      const anchor = group(root, s * 1.873, 0.419, q * 1.873);
      const line = new T.MeshBasicMaterial({
        color: "#52fbc8",
        transparent: true,
        opacity: 0.61,
        depthWrite: false,
        blending: T.AdditiveBlending,
      });
      cylinder(anchor, 0.012, 1, 0, 0.5, 0, line);
      const packet = group(root, s * 1.873, 0.417, q * 1.873);
      ball(packet, 0.054, 0, 0, 0, signal);
      glow(packet, 0.89, 0, 0, 0, "#22ffce", 0.97);
      beams.push({ anchor, packet, phase: rng() });
    }
  const stamp = texture(
    (ctx, w, h) => {
      ctx.font = "400 68px monospace";
      ctx.fillStyle = "#b6a36f";
      ctx.fillText("R E E N T R Y   /   01", 22, h * 0.714);
    },
    1024,
    128,
  );
  decal(lid, 1.959, 0.239, 0, 0.551, 1.494, stamp, true);
  const lamp = new T.PointLight("#3cffe2", 6, 6);
  root.add(lamp);
  const atmosphere = glow(root, 6.1, 0, 2.2, 0, "#00efc5", 0.35);
  const scan = group(die);
  box(scan, 0.042, 0.024, 3.406, 0, 0.246, 0, signal);
  // The moving read head and its reflection share a plane through the die.
  const sweep = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: `varying vec2 v;
      void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 v;
      void main(){
        float grid=pow(.5+.5*cos(v.x*100.53),14.);
        float lum=mix(1.,.04,sin(v.y*3.14159))+.21*grid;
        gl_FragColor=vec4(.15,1.,.95,.49*lum);
      }`,
  });
  const head = new T.Mesh(new T.PlaneGeometry(3.41, 1), sweep);
  head.rotation.y = Math.PI / 2;
  scan.add(head);
  const transfers = motes(root, 160, "#65fff4", 3.9);
  const lattice = Array.from({ length: 40 }, (_, i) => {
    const side = i % 4;
    const u = (Math.floor(i / 4) - 4.5) * 0.371;
    const edge = (side < 2 ? 1 : -1) * 1.97;
    return {
      x: side % 2 ? edge : u,
      z: side % 2 ? u : edge,
      phase: rng(),
      speed: 0.34 + rng() * 0.52,
    };
  });
  // Narrow mask lines remain legible as the lid descends.
  for (let i = 0; i < 9; i++) {
    const a = 1.61 - i * 0.402;
    for (const s of [-1, 1]) {
      box(die, 0.021, 0.009, 0.222, a, 0.177, s * 1.756, gold);
      box(die, 0.222, 0.009, 0.021, s * 1.756, 0.177, a, gold);
    }
  }
  return {
    root,
    size: [14.1, 12.34],
    center: 1.75,
    yaw: 0.637,
    elevation: 0.508,
    sun: 0.73,
    update(t, { spread }) {
      const k = spread ?? ease(0.517 + 0.575 * Math.cos((t * tau) / 11));
      const baseGap = 0.77 * ease((k - 0.35) / 0.65);
      const dieGap = 1.125 * ease((k - 0.23) / 0.68);
      const glassGap = 1.021 * ease((k - 0.115) / 0.696);
      const lidGap = 1.117 * ease(k / 0.703);
      substrate.position.y = 0.732 + baseGap;
      die.position.y = 1.054 + baseGap + dieGap;
      lens.position.y = 1.442 + baseGap + dieGap + glassGap;
      lid.position.y = 1.72 + baseGap + dieGap + glassGap + lidGap;
      head.scale.y = glassGap + 0.031;
      head.position.y = 0.246 + head.scale.y * 0.5;
      head.visible = glassGap > 0.025;
      lattice.forEach(({ x, z, phase, speed }, i) => {
        for (let j = 0; j < 4; j++) {
          const v = (phase + t * speed - j * 0.018 + 1) % 1;
          const fade = Math.sin(Math.PI * v) * k;
          transfers(
            i * 4 + j,
            x,
            0.42 + (lid.position.y - 0.43) * v,
            z,
            fade * (0.374 - 0.071 * j),
          );
        }
      });
      lamp.position.set(
        1.47 * Math.sin(1.812 * t),
        die.position.y + 0.46,
        1.38,
      );
      for (const { anchor, packet, phase } of beams) {
        const f = (t * 0.552 + phase) % 1;
        anchor.scale.y = lid.position.y - 0.45;
        packet.position.y = 0.417 + anchor.scale.y * f;
        packet.scale.setScalar(Math.sin(Math.PI * f) * k);
      }
      lamp.intensity = (1.75 + 7.61 * k) * (1 + 0.23 * Math.cos(t * 2.32));
      atmosphere.position.y = die.position.y + 0.4;
      scan.position.x = 1.622 * Math.sin(1.812 * t);
      paths.forEach(({ path, pulse, offset, rate }) => {
        const progress = (offset + t * rate) % 1;
        pulse.position.copy(path.getPointAt(1 - progress));
        pulse.scale.setScalar(Math.sin(progress * Math.PI) ** 0.33);
      });
    },
  };
}
