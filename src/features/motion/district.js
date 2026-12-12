import * as T from "three";
import { workshop, texture, random, tau, motes } from "./model.js";

function windows(rng) {
  return texture(
    (ctx, w, h) => {
      ctx.fillStyle = "#151f29";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 20; j++) {
          const n = rng();
          ctx.fillStyle =
            n > 0.83
              ? "#fcffed"
              : n > 0.6
                ? "#95ccda"
                : n > 0.36
                  ? "#527989"
                  : "#294956";
          ctx.fillRect(i * 32 + 4, j * 32 + 4, 25, 26);
          ctx.fillStyle = "#efffff42";
          ctx.fillRect(i * 32 + 4, j * 32 + 4, 25, 4);
          ctx.fillStyle = "#0c1a28aa";
          ctx.fillRect(i * 32 + 15, j * 32 + 4, 2, 26);
          if (n > 0.61) ctx.fillRect(i * 32 + 5, j * 32 + 23, 9, 7);
        }
    },
    256,
    640,
  );
}

export function district() {
  const { group, box, cylinder, rod, finish, light, torus, glow, ball } =
    workshop();
  const root = new T.Group(),
    rng = random(19);
  const road = "#1e303e",
    asphalt = "#263b4d",
    concrete = "#718790",
    steel = "#759195",
    obsidian = "#112535";
  const led = light("#ffbe6a", 2),
    warm = light("#ffa969", 1.3),
    white = light("#c4efff", 1.35);
  const citron = light("#b5f6b6", 1.2);
  const base = group(root);
  box(base, 13.366, 0.747, 10.36, 0, -0.624, 0, obsidian, 0.185);
  box(base, 13.219, 0.05, 10.272, 0, -0.36, 0, "#ec954d", 0.024);
  box(base, 13.22, 0.307, 10.27, 0, -0.161, 0, road, 0.126);
  for (const s of [-1, 1]) {
    for (let j = 0; j < 38; j++)
      box(
        base,
        0.193,
        0.041,
        0.016,
        j * 0.34 - 6.3,
        -0.61,
        5.183 * s,
        j % 7 === 0 ? led : asphalt,
      );
    for (let j = 0; j < 30; j++)
      box(
        base,
        0.016,
        0.041,
        0.193,
        6.685 * s,
        -0.61,
        j * 0.34 - 4.935,
        j % 7 === 0 ? led : asphalt,
      );
  }
  for (const x of [-6, -3, 0, 3, 6])
    for (let i = 0; i < 25; i++) {
      box(base, 0.024, 0.021, 0.185, x, 0.017, -4.731 + i * 0.389, concrete);
    }
  for (const z of [-4.56, -1.56, 1.44, 4.44])
    for (let i = 0; i < 34; i++) {
      box(base, 0.176, 0.021, 0.024, -6.3 + i * 0.386, 0.017, z, concrete);
    }

  const towers = [],
    pickable = [],
    roofPins = [],
    traffic = [];
  const clock = { value: 0 };

  for (const [x, z, c] of [
    [-2.8, -1.58, "#ff7b55"],
    [-0.9, 1.115, "#3d87ff"],
    [3.144, 1.611, "#ff904a"],
  ]) {
    const pool = new T.PointLight(c, 3.8, 4.24);
    pool.position.set(x, 1.411, z);
    root.add(pool);
  }
  const blue = new T.Color("#4aadfa"),
    amber = new T.Color("#ffb958"),
    flat = new T.Color("#aec5ce");
  const mint = new T.Color("#48f9bd"),
    rose = new T.Color("#ff6879");
  function tree(parent, x, z) {
    cylinder(parent, 0.036, 0.36, x, 0.228, z, "#865b30", 0.028, 6);
    ball(
      parent,
      0.149,
      x,
      0.452,
      z,
      rng() > 0.55 ? "#619351" : "#056952",
      1,
    ).scale.y = 0.211;
  }
  let index = 0;
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      const x = (col - 1.5) * 3,
        z = (row - 1) * 3 - 0.06;
      const plot = group(root, x, 0, z);
      box(plot, 2.276, 0.126, 2.281, 0, 0.063, 0, concrete, 0.054);
      box(plot, 2.141, 0.053, 2.126, 0, 0.14, 0, asphalt, 0.024);
      for (const s of [-1, 1]) {
        tree(plot, -0.925, s * 0.909);
        tree(plot, 0.939, s * 0.922);
        for (let j = 0; j < 4; j++)
          box(
            plot,
            0.329,
            0.017,
            0.05,
            s * 1.352,
            0.022,
            0.604 + j * 0.126,
            concrete,
          );
      }
      const pole = group(plot, 1.047, 0, -0.512);
      rod(pole, [0, 0.111, 0], [0, 0.656, 0], 0.014, obsidian);
      rod(pole, [0, 0.656, 0], [0.158, 0.656, 0], 0.014, steel);
      box(pole, 0.14, 0.045, 0.056, 0.159, 0.64, 0, led);
      glow(pole, 0.709, 0.158, 0.612, 0, "#ffa34d", 0.73);
      if (row === 2 && col === 1) {
        box(plot, 1.95, 0.072, 1.918, 0, 0.193, 0, "#26705a", 0.034);
        cylinder(plot, 0.791, 0.112, 0, 0.273, 0, steel);
        cylinder(plot, 0.731, 0.084, 0, 0.337, 0, "#038983");
        torus(plot, 0.662, 0.023, 0, 0.4, 0, citron);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const arc = group(
            plot,
            0.411 * Math.cos(a),
            0.366,
            0.411 * Math.sin(a),
          );
          cylinder(arc, 0.022, 0.433, 0, 0.213, 0, white, 0.009, 6);
          traffic.push(
            (t) => (arc.scale.y = 0.84 + 0.55 * Math.sin(t * 3 + a)),
          );
        }
        glow(plot, 1.514, 0, 0.46, 0, "#66ffde", 0.45);
        const droplets = motes(plot, 63, "#66fff0", 2.5);
        traffic.push((t) => {
          for (let i = 0; i < 63; i++) {
            const a = ((i % 9) * tau) / 9;
            const u = (t * 1.35 + i / 63) % 1;
            const r = 0.404 - 0.29 * u;
            const h = 0.61 + 0.22 * Math.sin(3 * t + a);
            droplets(
              i,
              r * Math.cos(a),
              0.399 + h * 4 * u * (1 - u),
              r * Math.sin(a),
              0.118 + 0.064 * (1 - u),
            );
          }
        });
        continue;
      }
      // The matte podium is constant. Only the illuminated façade measures
      // change. Each roof has a plus or minus mark independent of its colour.
      box(plot, 1.934, 0.332, 1.923, 0, 0.32, 0, obsidian, 0.076);
      box(plot, 1.97, 0.055, 1.957, 0, 0.486, 0, steel, 0.025);
      for (const s of [-1, 1]) {
        for (let j = 0; j < 6; j++) {
          const pos = (j - 2.5) * 0.291;
          box(
            plot,
            0.19,
            0.156,
            0.02,
            pos,
            0.312,
            0.964 * s,
            j % 3 ? concrete : led,
          );
          box(
            plot,
            0.02,
            0.156,
            0.19,
            0.977 * s,
            0.312,
            pos,
            j % 3 ? concrete : led,
          );
        }
      }
      const mat = finish("#ffffff", 0.31, 0.2, {
        map: windows(rng),
        emissiveMap: null,
        emissiveIntensity: 0.83,
      });
      mat.emissiveMap = mat.map;
      const block = index;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.seconds = clock;
        shader.uniforms.district = { value: block };
        shader.fragmentShader =
          "uniform float seconds; uniform float district;\n" +
          shader.fragmentShader.replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
           vec2 cell=floor(vEmissiveMapUv*vec2(8.,20.));
           float seed=fract(sin(dot(cell+district,vec2(28.78,13.07)))*185.92);
           float on=smoothstep(-.25,.25,sin(seed*127.+seconds*(.44+seed)));
           float sheen=pow(max(0.,cos(vEmissiveMapUv.x*2.7+vEmissiveMapUv.y*1.7+seconds*.4+district)),8.);
           totalEmissiveRadiance*=.68+.46*on+.34*sheen;`,
          );
      };
      mat.map.wrapT = T.RepeatWrapping;
      const edge = light("#ffffff").clone(),
        cap = finish("#ffffff", 0.52, 0.265);
      const tower = group(plot, 0, 0.513, 0);
      const wall = box(tower, 1.706, 1, 1.706, 0, 0.5, 0, mat);
      pickable.push(wall);
      wall.userData.index = index;
      for (const s of [-1, 1]) {
        for (const k of [-1, 1]) {
          box(tower, 0.061, 1, 0.061, s * 0.85, 0.5, k * 0.85, edge);
          box(tower, 0.031, 1, 0.027, s * 0.522, 0.5, k * 0.866, steel);
          box(tower, 0.031, 1, 0.027, s * 0.866, 0.5, k * 0.522, steel);
        }
      }
      const lift = group(plot, 0.544, 0, 0.882);
      box(lift, 0.063, 0.149, 0.062, 0, 0, 0, white);
      glow(lift, 0.624, 0, 0, 0.047, "#9fddff", 0.71);
      const lag = rng();
      traffic.push((t) => {
        lift.position.y =
          0.534 + tower.scale.y * (0.5 + 0.47 * Math.sin(t * 1.057 + lag * 6));
        lift.visible = tower.visible;
      });
      const roof = group(plot, 0, 0.513, 0);
      const rim = box(roof, 1.828, 0.14, 1.828, 0, 0, 0, cap, 0.057);
      rim.userData.index = index;
      pickable.push(rim);
      box(roof, 1.706, 0.057, 1.706, 0, 0.073, 0, edge, 0.024);
      box(roof, 1.613, 0.063, 1.613, 0, 0.107, 0, obsidian, 0.025);
      const minus = group(roof);
      box(minus, 0.882, 0.042, 0.137, 0, 0.161, 0, edge);
      const plus = group(roof);
      box(plus, 0.143, 0.042, 0.882, 0, 0.161, 0, edge);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++)
          box(
            roof,
            0.054,
            0.041,
            0.304,
            s * (0.554 + i * 0.084),
            0.168,
            -0.55,
            steel,
          );
      }
      const beacon = group(roof, 0.667, 0.14, 0.667);
      cylinder(beacon, 0.025, 0.261, 0, 0.14, 0, steel);
      ball(beacon, 0.047, 0, 0.275, 0, led, 1);
      const pulse = glow(beacon, 0.686, 0, 0.275, 0, "#ff9047", 0.55);
      const pin = group(roof, 0, 0.336, 0);
      const selected = group(roof);
      for (const s of [-1, 1]) {
        box(selected, 1.999, 0.063, 0.078, 0, 0.069, s * 0.995, white);
        box(selected, 0.078, 0.063, 1.999, s * 0.995, 0.069, 0, white);
      }
      roofPins.push(pin);
      towers.push({
        mat,
        edge,
        cap,
        plus,
        minus,
        tower,
        roof,
        pulse,
        selected,
      });
      index++;
    }
  const taillights = motes(root, 19 * 8, "#ff6a30", 3.1);
  for (let i = 0; i < 19; i++) {
    const car = group(root),
      along = i % 2 === 0,
      sign = i % 4 < 2 ? 1 : -1;
    const path = (i % 3) * 3 - 3;
    const speed = 0.084 + rng() * 0.062;
    const offset = rng();
    car.rotation.y = along ? (sign > 0 ? 0 : Math.PI) : (-sign * Math.PI) / 2;
    box(car, 0.5, 0.136, 0.207, 0, 0.107, 0, i % 3 ? steel : "#e39730", 0.028);
    box(car, 0.28, 0.112, 0.184, -0.016, 0.189, 0, asphalt, 0.041);
    for (const s of [-1, 1]) {
      box(car, 0.044, 0.036, 0.059, 0.239, 0.107, s * 0.064, white);
      box(car, 0.044, 0.044, 0.064, -0.237, 0.109, s * 0.064, warm);
    }
    glow(car, 0.491, 0.31, 0.095, 0, "#ffea94", 0.47);
    traffic.push((t) => {
      const u = (t * speed + offset) % 1;
      car.position.set(
        along ? (u - 0.5) * 12.63 * sign : path - 0.169 * sign,
        0,
        along ? path + 1.44 + 0.171 * sign : (u - 0.5) * 9.56 * sign,
      );
      const size = Math.min(1, u * 19, (1 - u) * 19);
      car.scale.setScalar(size);
      for (let j = 0; j < 8; j++) {
        const distance = (0.24 + j * 0.057) * sign;
        taillights(
          i * 8 + j,
          car.position.x - (along ? distance : 0),
          0.098,
          car.position.z - (along ? 0 : distance),
          Math.min(1, Math.max(0, u * 16 - 0.74)) * size * (0.32 - 0.037 * j),
        );
      }
    });
  }
  // Lit commuter train glides along the edge of the city.
  for (let i = 0; i < 8; i++) {
    box(base, 0.179, 0.779, 0.304, i * 1.762 - 6.171, 0.37, 4.781, concrete);
  }
  box(base, 13.12, 0.121, 0.458, 0, 0.74, 4.781, steel, 0.041);
  box(base, 13.12, 0.028, 0.026, 0, 0.744, 5.004, led);
  const train = group(root);
  for (let i = 0; i < 4; i++) {
    const cab = group(train, i * 1.069 - 1.61, 0.99, 4.781);
    box(cab, 1.04, 0.321, 0.361, 0, 0, 0, "#c6d5ca", 0.084);
    box(cab, 1.038, 0.169, 0.368, 0, 0, 0, "#145059", 0.033);
    for (let j = 0; j < 5; j++)
      box(cab, 0.113, 0.09, 0.38, j * 0.186 - 0.372, 0, 0, led);
    if (i === 3) box(cab, 0.052, 0.082, 0.241, 0.5, 0, 0, white);
  }
  const trainLight = new T.PointLight("#ffb44d", 1.85, 3.8);
  trainLight.position.set(0, 1.34, 4.43);
  train.add(trainLight);
  traffic.push((t) => {
    const phase = (t * tau) / 15 - 0.688;
    train.position.x = 4.375 * Math.sin(phase);
    trainLight.position.x = 2.19 * Math.tanh(7 * Math.cos(phase));
  });

  return {
    root,
    size: [17.53, 14.55],
    center: 2.33,
    yaw: 0.657,
    elevation: 0.554,
    sun: 0.446,
    roofPins,
    pickable,
    update(
      t,
      {
        values,
        prior = values,
        progress = 1,
        selected = 0,
        alt = false,
        unit = 1.362,
        priorUnit = unit,
      },
    ) {
      clock.value = t;
      towers.forEach(
        (
          { mat, edge, cap, plus, minus, tower, roof, pulse, selected: frame },
          i,
        ) => {
          const reading = values[i];
          tower.visible = roof.visible = Number.isFinite(reading);
          if (!tower.visible) return;
          const start = Number.isFinite(prior[i]) ? prior[i] : reading;
          // Blend signed heights in world units. The displayed full scale can
          // change across snapshots, but a building must never overshoot the view.
          const value =
            start * priorUnit * (1 - progress) + reading * unit * progress;
          const h = Math.max(0.015, Math.abs(value));
          tower.scale.y = h;
          mat.map.repeat.y = h / 5;
          roof.position.y = 0.513 + h;
          const sign =
            value === 0
              ? flat
              : value > 0
                ? alt
                  ? blue
                  : mint
                : alt
                  ? amber
                  : rose;
          mat.color.copy(sign);
          mat.emissive.copy(sign);
          cap.color.copy(sign);
          edge.color.copy(sign).multiplyScalar(1.12);
          minus.visible = value !== 0;
          plus.visible = value > 0;
          frame.visible = i === selected;
          pulse.material.opacity = 0.36 + 0.43 * Math.cos(t * 2.83 + i) ** 2;
        },
      );
      traffic.forEach((move) => move(t));
    },
  };
}
