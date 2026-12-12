import * as T from "three";
import { workshop, random, tau, ease, texture, motes } from "./model.js";

export function port() {
  const {
    group,
    mesh,
    box,
    cylinder,
    rod,
    ball,
    finish,
    light,
    torus,
    glow,
    decal,
  } = workshop();
  const root = new T.Group(),
    rng = random(73);
  const chalk = "#fffbeb",
    graphite = "#153945",
    orange = "#fa5621",
    steel = "#739ba4",
    yellow = "#ffb519";
  const beacon = light("#ffba52", 2.4),
    ocean = finish("#047e89", 0.25, 0.25);
  const glass = finish("#216774", 0.53, 0.18);
  const cargo = [
    orange,
    "#00af9a",
    "#ffd052",
    "#275e91",
    "#ea623b",
    "#ede3bc",
    "#1e779a",
  ];
  const anim = [];
  const base = group(root);

  // Cutaway tidal basin. Ripples modulate the normals and the colour
  // independently, so the water keeps catching the light as the view turns.
  box(base, 12.05, 0.3, 10.05, 0, -1.02, 0, graphite, 0.12);
  box(base, 12, 0.045, 10, 0, -0.887, 0, "#dfb15d", 0.018);
  box(base, 12, 0.84, 10, 0, -0.45, 0, ocean, 0.07);
  const reflection = new T.WebGLRenderTarget(1, 1);
  const surfaceSize = new T.Vector2();
  const mirror = new T.OrthographicCamera();
  const water = finish("#128c94", 0.2, 0.22);
  const phase = { value: 0 };
  const night = { value: 0 };
  water.onBeforeCompile = (shader) => {
    shader.uniforms.seconds = phase;
    shader.uniforms.night = night;
    shader.uniforms.mirror = { value: reflection.texture };
    shader.uniforms.screen = { value: surfaceSize };
    shader.vertexShader =
      "varying vec3 vPort;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vPort = position;",
      );
    shader.fragmentShader =
      "varying vec3 vPort; uniform float seconds, night; uniform sampler2D mirror; uniform vec2 screen;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        vec2 st=vPort.xz;
        float tide=sin(5.*st.y+2.*st.x+seconds*1.1);
        float ripple=sin(34.*st.y+2.7*sin(4.*st.x+seconds)+seconds*2.35);
        float ripple2=sin(21.*st.y-5.*st.x+3.*tide-seconds*1.4);
        float bay=smoothstep(-1.,4.8,st.y+sin(st.x*.68)*.78+.22*tide);
        diffuseColor.rgb *= mix(vec3(.2,.3,.58),vec3(.62,1.29,1.43),bay);
        float swell=sin(9.*st.x+6.*st.y+sin(8.*st.y+seconds*.94)+seconds*1.6);
        float glint=pow(max(0.,ripple*swell),11.);
        diffuseColor.rgb += (.014*ripple2+.018*bay*ripple*swell);
        diffuseColor.rgb += vec3(.24,.44,.55)*glint;
        diffuseColor.rgb += pow(max(0.,ripple*ripple2),14.)*.49*bay;`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*vec3(.023*ripple,0.,.041*ripple2));`,
        )
        .replace(
          "#include <opaque_fragment>",
          `
        vec2 uv=gl_FragCoord.xy/screen;
        uv.x=1.-uv.x;
        vec4 refl=texture2D(mirror,uv+vec2(.004*swell,.005*ripple2+.006*ripple));
        outgoingLight=mix(outgoingLight,outgoingLight*.34+refl.rgb*.66,refl.a*.69);
        // The channel beacon leaves a broken trail in the wave troughs.
        vec2 delta=st-vec2(-5.24,.58);
        vec2 across=normalize(vec2(viewMatrix[0].x,viewMatrix[2].x));
        float beam=dot(across,delta)+ripple2*.154+swell*.086;
        float glitter=exp(-beam*beam*9.)*exp(-length(delta)*.64);
        outgoingLight+=night*vec3(3.0,1.53,.39)*glitter*(.34+glint*3.+.24*ripple);
        outgoingLight+=night*vec3(.014,.104,.152)*bay*(.55+.45*ripple2);
        #include <opaque_fragment>`,
        );
  };
  const surface = box(base, 12.01, 0.12, 10.01, 0, -0.06, 0, water, 0.05);
  anim.push((t, dusk) => {
    phase.value = t;
    night.value = dusk;
  });
  ocean.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying float vHeight;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vHeight = position.y;",
      );
    shader.fragmentShader =
      "varying float vHeight;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(.12,.22,.41),vec3(.75,1.4,1.22),smoothstep(-.4,.51,vHeight));",
      );
  };
  // A faint double datum line visible through the edge of the water.
  for (const s of [-1, 1])
    for (const y of [-0.74, -0.69]) {
      box(base, 11.86, 0.013, 0.012, 0, y, 5 * s, "#27bac0");
      box(base, 0.012, 0.013, 9.86, 6 * s, y, 0, "#27bac0");
    }
  // Hide the cutaway walls and the water itself in the reflection pass.
  const underwater = base.children.filter((m) => m.position.y < 0);
  function reflect(renderer, scene, camera, w, h) {
    const rw = Math.ceil(w * 0.52),
      rh = Math.ceil(h * 0.52);
    if (reflection.width !== rw || reflection.height !== rh)
      reflection.setSize(rw, rh);
    surfaceSize.set(w, h);
    mirror.copy(camera);
    mirror.position.y *= -1;
    const axis = camera.getWorldDirection(new T.Vector3());
    axis.y *= -1;
    mirror.up.set(0, -1, 0);
    mirror.lookAt(axis.add(mirror.position));
    for (const obj of underwater) obj.visible = false;
    surface.visible = false;
    renderer.setRenderTarget(reflection);
    renderer.render(scene, mirror);
    for (const obj of underwater) obj.visible = true;
    surface.visible = true;
  }
  for (let i = 0; i < 62; i++) {
    const b = group(root, rng() * 11.6 - 5.8, 0.012, 2.38 + rng() * 2.49);
    box(b, 0.12 + rng() * 0.19, 0.007, 0.018, 0, 0, 0, "#8deadf");
    const delay = rng() * tau;
    anim.push((t) => {
      b.scale.x = 0.54 + 0.45 * Math.sin(2 * t + delay);
      b.rotation.y = 0.07 * Math.cos(t + delay);
    });
  }

  // Concrete wharf with fenders, bollards, lane paint and rail grooves.
  box(base, 10.85, 0.56, 4.76, 0.55, 0.24, -2.61, "#51717b", 0.04);
  box(base, 10.87, 0.13, 4.77, 0.55, 0.555, -2.61, "#c0c6b8", 0.035);
  box(base, 10.72, 0.026, 0.87, 0.55, 0.625, -2.46, "#506573");
  for (let i = 0; i < 31; i++) {
    box(base, 0.18, 0.012, 0.018, -4.65 + i * 0.348, 0.645, -2.46, chalk);
    box(
      base,
      0.22,
      0.07,
      0.07,
      -4.68 + i * 0.35,
      0.56,
      -0.207,
      i % 2 ? graphite : yellow,
    );
  }
  for (let i = 0; i < 14; i++) {
    const x = i * 0.79 - 4.6;
    box(base, 0.18, 0.37, 0.11, x, 0.235, -0.19, "#132937", 0.02);
    cylinder(base, 0.064, 0.11, x, 0.67, -0.337, yellow);
    cylinder(base, 0.08, 0.04, x, 0.74, -0.337, graphite);
  }
  for (const z of [-1.76, -0.55])
    box(base, 10.2, 0.035, 0.037, 0.6, 0.645, z, graphite);

  function tower(x, z, w, d, h, kind) {
    const y = 0.63;
    box(base, w, h, d, x, y + h / 2, z, kind ? glass : "#96b2ac", 0.025);
    for (let i = 0; i < Math.floor(h / 0.28) - 1; i++) {
      const level = y + 0.18 + i * 0.28;
      box(
        base,
        w + 0.03,
        0.133,
        d + 0.03,
        x,
        level,
        z,
        kind ? "#5996a0" : glass,
      );
      for (let j = 0; j < 4; j++) {
        if (rng() < 0.49)
          box(
            base,
            w * 0.155,
            0.09,
            0.02,
            x + (0.25 * j - 0.375) * w,
            level,
            z + d / 2 + 0.028,
            beacon,
          );
        if (rng() < 0.37)
          box(
            base,
            0.02,
            0.096,
            d * 0.136,
            x + w / 2 + 0.029,
            level,
            z + (0.25 * j - 0.375) * d,
            beacon,
          );
      }
    }
    for (let i = 0; i <= 4; i++)
      box(
        base,
        0.043,
        h,
        0.045,
        x + (0.25 * i - 0.5) * w,
        y + h / 2,
        z + d / 2 + 0.026,
        kind ? steel : chalk,
      );
    box(base, w + 0.05, 0.08, d + 0.05, x, y + h + 0.035, z, chalk, 0.016);
    box(base, w * 0.54, 0.17, d * 0.5, x, y + h + 0.13, z, steel, 0.025);
    for (const s of [-1, 1])
      cylinder(base, 0.11, 0.04, x + w * 0.12 * s, y + h + 0.237, z, graphite);
  }
  tower(-3.85, -3.76, 1.17, 1.04, 2.15, 0);
  tower(-2.39, -4.14, 1.23, 1.18, 3.35, 1);
  tower(-1.11, -3.86, 0.88, 1.32, 1.67, 0);
  rod(base, [-2.37, 4.02, -4.14], [-2.37, 4.92, -4.14], 0.022, steel);
  ball(base, 0.06, -2.37, 4.92, -4.14, light(orange, 2));
  // Sawtooth transit shed with loading doors and rooftop photovoltaics.
  box(base, 3.54, 0.8, 1.65, 1.5, 1.03, -3.94, "#a6b0a7", 0.024);
  for (let i = 0; i < 5; i++) {
    const x = 0.1 + i * 0.7;
    box(base, 0.69, 0.78, 1.72, x, 1.25, -3.95, chalk);
    box(base, 0.74, 0.07, 1.8, x, 1.7, -3.95, "#e7e5cd").rotation.z = 0.22;
    box(base, 0.49, 0.5, 0.04, x, 0.891, -3.065, graphite);
    box(base, 0.62, 0.06, 0.12, x, 1.2, -3.04, orange);
    for (let j = 0; j < 4; j++)
      box(
        base,
        0.56,
        0.05,
        0.33,
        x,
        1.753,
        -4.56 + j * 0.4,
        "#236287",
      ).rotation.z = 0.22;
  }
  for (let i = 0; i < 3; i++) {
    const x = 3.85 + i * 0.765;
    cylinder(base, 0.353, 1.49, x, 1.36, -4.39, chalk);
    cylinder(base, 0.365, 0.15, x, 1.88, -4.39, orange);
    cylinder(base, 0.36, 0.19, x, 2.19, -4.39, "#b4c6c1", 0.083);
    rod(base, [x, 2.24, -4.39], [x, 2.45, -4.39], 0.035, graphite);
    rod(base, [x, 2.45, -4.39], [5.8, 2.45, -4.39], 0.032, yellow);
  }
  for (const x of [-4.6, -3.22, -2.78, -1.82, -0.52, 3.6, 4.1, 4.6, 5.1, 5.6]) {
    rod(base, [x, 0.6, -3.04], [x, 1.1, -3.04], 0.043, "#735233");
    ball(
      base,
      0.23,
      x,
      1.15,
      -3.04,
      rng() > 0.5 ? "#42ab5a" : "#7fbb51",
      1,
    ).scale.y = 0.335;
  }
  function container(p, x, y, z, c) {
    box(p, 0.91, 0.407, 0.407, x, y, z, c, 0.016);
    for (let j = 0; j < 9; j++)
      box(p, 0.025, 0.366, 0.422, x + 0.094 * (j - 4), y, z, c);
    for (let j = 0; j < 2; j++)
      box(p, 0.924, 0.362, 0.02, x, y, z + (j - 0.5) * 0.23, "#b1b8aa");
    box(p, 0.156, 0.064, 0.013, x - 0.31, y + 0.105, z + 0.212, "#f1e6bd");
  }
  for (const x of [-4.15, -3.18, -2.21, 1.17, 2.14, 4.78]) {
    for (let n = 0; n < 2; n++)
      for (let i = 0; i < (n === 1 || x === 2.14 ? 1 : 2); i++)
        container(
          base,
          x,
          0.846 + i * 0.42,
          -1.48 + n * 0.48,
          cargo[Math.floor(rng() * cargo.length)],
        );
  }
  function truck(x, z, sign, offset) {
    const lorry = group(root, x, 0.643, z);
    lorry.rotation.y = sign < 0 ? Math.PI : 0;
    box(
      lorry,
      0.59,
      0.22,
      0.236,
      -0.141,
      0.186,
      0,
      sign === 1 ? orange : "#008783",
      0.018,
    );
    box(lorry, 0.213, 0.23, 0.245, 0.28, 0.177, 0, chalk, 0.025);
    box(lorry, 0.078, 0.09, 0.257, 0.35, 0.207, 0, graphite);
    for (const i of [-0.31, 0.11, 0.285])
      cylinder(
        lorry,
        0.061,
        0.27,
        i,
        0.065,
        0,
        graphite,
        0.061,
        12,
      ).rotation.x = Math.PI / 2;
    anim.push((t) => {
      lorry.position.x = 0.6 + sign * (9.75 * ((t / 9 + offset) % 1) - 4.875);
    });
  }
  truck(0, -2.67, 1, 0.05);
  truck(0, -2.22, -1, 0.29);
  // Taper the hull by station and flare it from waterline to gunwale.
  function hull(p, length, width, height) {
    const stations = [
      [-0.5, 0.57],
      [-0.457, 0.93],
      [-0.37, 1],
      [0.295, 1],
      [0.393, 0.9],
      [0.474, 0.5],
      [0.5, 0.12],
    ];
    const contour = stations.concat(
      stations
        .slice()
        .reverse()
        .map(([x, z]) => [x, -z]),
    );
    const row = (y, s) =>
      contour.map(([x, z]) => [
        x * length * s,
        y * height,
        z * width * 0.5 * s,
      ]);
    const skin = (a, b, c, cap = false) => {
      const vertices = [];
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        vertices.push(...a[i], ...a[j], ...b[i], ...a[j], ...b[j], ...b[i]);
        if (cap) vertices.push(...b[i], ...b[j], 0, height, 0);
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
      geo.computeVertexNormals();
      mesh(p, geo, 0, 0, 0, finish(c, 0.18, 0.45, { side: T.DoubleSide }));
    };
    skin(row(-0.12, 0.91), row(0.27, 0.961), "#cb4027");
    skin(row(0.27, 0.961), row(0.944, 1), "#183146");
    skin(row(0.944, 1), row(1, 1), "#e2d4b8", true);
  }
  const boat = group(root, 1.02, 0.024, 1.013);
  hull(boat, 8.52, 1.69, 0.6);
  anim.push((t) => {
    boat.position.y = 0.024 + 0.026 * Math.sin(t * 1.56);
    boat.rotation.x = 0.014 * Math.sin(t * 1.8);
  });
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 6; i++) {
      const levels = [2, 2, 1, 2, 2, 1][i] - (j === 2 && i === 4 ? 1 : 0);
      for (let k = 0; k < levels; k++)
        container(
          boat,
          -2.02 + i * 0.964,
          0.818 + k * 0.422,
          (j - 1) * 0.471,
          cargo[(j * 6 + i * 3 + k * 4) % cargo.length],
        );
    }
  const bridge = group(boat, -3.03, 0.6, 0);
  box(bridge, 0.78, 1.29, 1.19, 0, 0.647, 0, chalk, 0.04);
  for (const h of [0.31, 0.64, 0.97]) {
    box(bridge, 0.87, 0.05, 1.31, 0, h, 0, steel);
    for (let i = 0; i < 4; i++)
      box(bridge, 0.095, 0.105, 1.21, 0.17 * i - 0.264, h - 0.135, 0, graphite);
  }
  const wheelhouse = finish("#0b394a", 0.35, 0.17, { emissive: "#ffbf69" });
  box(bridge, 0.93, 0.21, 1.53, 0, 1.31, 0, wheelhouse, 0.024);
  box(bridge, 0.99, 0.064, 1.61, 0, 1.44, 0, chalk, 0.019);
  for (let i = 0; i < 6; i++)
    box(bridge, 0.066, 0.24, 1.55, i * 0.16 - 0.4, 1.3, 0, chalk);
  cylinder(bridge, 0.144, 1.146, -0.656, 0.605, 0, orange);
  cylinder(bridge, 0.147, 0.196, -0.656, 1.19, 0, graphite);
  rod(bridge, [-0.14, 1.45, 0], [-0.14, 2.22, 0], 0.025, graphite);
  const radar = group(bridge, -0.14, 2.22, 0);
  box(radar, 0.64, 0.047, 0.07, 0, 0, 0, chalk);
  anim.push((t) => (radar.rotation.y = 2 * t));
  for (const x of [3.09, 3.46])
    for (const s of [-1, 1])
      cylinder(boat, 0.074, 0.15, x, 0.66, s * 0.33, graphite);
  const word = texture(
    (ctx, w, h) => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 80px sans-serif";
      ctx.fillStyle = "#fff6e2";
      ctx.fillText("R E E N T R Y", w / 2, h / 2);
    },
    768,
    128,
  );
  decal(boat, 1.64, 0.27, -0.55, 0.391, 0.847, word);

  function crane(x, delay, loadColor, pickup) {
    const frame = group(root, x, 0.63, -0.52);
    for (const s of [-1, 1]) {
      const a = s * 0.557;
      for (const z of [-1.26, 0]) {
        box(frame, 0.38, 0.175, 0.21, a, 0.122, z, graphite, 0.033);
        rod(frame, [a, 0.16, z], [a * 0.74, 2.58, z * 0.89], 0.083, orange);
        rod(frame, [a, 0.42, z], [a * 0.74, 2.48, -1.14 - z], 0.038, orange);
      }
      rod(frame, [a * 0.74, 2.43, -0.7], [a * 0.6, 4.05, -0.65], 0.073, orange);
      rod(
        frame,
        [a * 0.59, 4.01, -0.65],
        [a * 0.62, 2.59, 2.53],
        0.023,
        graphite,
      );
      rod(
        frame,
        [a * 0.59, 4.01, -0.65],
        [a * 0.62, 2.59, 1.18],
        0.019,
        graphite,
      );
      rod(
        frame,
        [a * 0.59, 4.01, -0.65],
        [a * 0.62, 2.59, -2.27],
        0.028,
        graphite,
      );
      box(frame, 0.143, 0.151, 4.98, a * 0.62, 2.518, 0.14, orange, 0.018);
      box(frame, 0.041, 0.046, 4.98, a * 0.62, 2.6, 0.14, yellow);
      box(frame, 0.144, 0.12, 0.36, a * 0.62, 2.49, 2.42, chalk);
    }
    for (const z of [-1.15, 0]) {
      rod(frame, [-0.47, 2.46, z], [0.47, 2.46, z], 0.086, orange);
      rod(frame, [-0.54, 1.06, z], [0.54, 1.06, z], 0.052, orange);
    }
    box(frame, 0.8, 0.099, 0.156, 0, 4.041, -0.65, orange);
    ball(frame, 0.048, 0, 4.14, -0.65, beacon);
    box(frame, 1, 0.53, 0.78, 0, 2.74, -1.71, chalk, 0.025);
    box(frame, 0.71, 0.24, 0.8, 0, 2.72, -1.71, orange);
    box(frame, 0.53, 0.48, 0.56, 0.57, 2.209, -0.133, chalk, 0.016);
    box(frame, 0.54, 0.22, 0.574, 0.57, 2.235, -0.133, glass);
    const trolley = group(frame);
    box(trolley, 0.85, 0.155, 0.45, 0, 2.36, 0, yellow);
    const grab = group(trolley);
    box(grab, 1.04, 0.086, 0.457, 0, 0.254, 0, graphite);
    container(grab, 0, 0, 0, loadColor);
    const cables = [];
    for (const s of [-1, 1])
      for (const z of [-0.147, 0.147]) {
        const wire = group(trolley, s * 0.332, 2.28, z);
        box(wire, 0.018, 1, 0.018, 0, -0.5, 0, graphite);
        cables.push(wire);
      }
    anim.push((t) => {
      const phase = (t / 12 + delay) % 1;
      const forward = phase < 0.5 ? phase * 2 : 2 - 2 * phase;
      trolley.position.z = 1.52 - 2.22 * ease((forward - 0.2) / 0.54);
      grab.position.y =
        pickup +
        (1.86 - pickup) * ease(forward / 0.21) -
        1.625 * ease((forward - 0.74) / 0.26);
      for (const wire of cables) wire.scale.y = 2 - grab.position.y;
    });
  }
  crane(-0.03, 0.165, orange, 1.05);
  crane(3.83, 0.56, yellow, 0.635);

  // Channel pilots, wakes and the outer light.
  const pilot = group(root, 0, 0.022, 3.69);
  hull(pilot, 1.52, 0.62, 0.255);
  box(pilot, 0.69, 0.35, 0.451, -0.095, 0.395, 0, orange, 0.04);
  box(pilot, 0.502, 0.244, 0.442, -0.05, 0.66, 0, chalk, 0.03);
  box(pilot, 0.51, 0.147, 0.448, -0.05, 0.66, 0, wheelhouse, 0.018);
  box(pilot, 0.578, 0.048, 0.502, -0.05, 0.811, 0, chalk);
  rod(pilot, [-0.13, 0.822, 0], [-0.13, 1.12, 0], 0.022, graphite);
  ball(pilot, 0.057, -0.13, 1.117, 0, beacon);
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1])
      torus(
        pilot,
        0.072,
        0.028,
        i * 0.26 - 0.412,
        0.194,
        0.317 * s,
        graphite,
      ).rotation.x = 0;
  const foam = group(pilot);
  const lampTrail = new T.PointLight("#ffa23b", 0, 2.1);
  lampTrail.position.set(0.56, 0.45, 0);
  pilot.add(lampTrail);
  const glimmer = glow(pilot, 0.87, -0.13, 1.117, 0, "#ff8811");
  const wake = motes(root, 126, "#abfffa", 1.77);
  for (let i = 0; i < 72; i++) {
    const u = rng();
    const m = ball(
      foam,
      0.041,
      -0.23 - u * 1.78,
      0.005,
      (i % 2 ? -1 : 1) * (0.262 + 0.35 * u + rng() * 0.128),
      i % 4 ? "#b6fff1" : "#59d1c5",
      0,
    );
    m.scale.set(0.12 - rng() * 0.06, 0.023, 0.02 + rng() * 0.026);
  }
  anim.push((t, dusk) => {
    const f = (t * tau) / 16 + 0.07;
    wheelhouse.emissiveIntensity = dusk * 1.72;
    glimmer.material.opacity = 0.18 + 0.69 * Math.cos(t * 2.35) ** 8;
    lampTrail.intensity = 1.69 * dusk;
    pilot.rotation.z = 0.023 * Math.sin(3.644 * t);
    pilot.position.x = 4.64 * Math.sin(f);
    pilot.position.z = 3.58 + 0.6 * Math.cos(f);
    pilot.position.y = 0.018 + 0.024 * Math.sin(4 * t);
    pilot.rotation.y = Math.atan2(0.6 * Math.sin(f), 4.64 * Math.cos(f));
    foam.scale.x =
      (0.88 + 0.12 * Math.sin(9 * t)) *
      ease((5.06 - Math.abs(pilot.position.x)) * 0.79);
    foam.position.y = -pilot.position.y + 0.02;
    // Sample the pilot's past positions so the wake bends round the turn.
    for (let i = 0; i < 126; i++) {
      const age = (i / 126 + t * 0.577) % 1;
      const a = f - 0.045 - 0.64 * age;
      const c = Math.cos(a),
        s = Math.sin(a);
      const side = i % 2 ? 1 : -1;
      const speed = Math.hypot(4.64 * c, 0.6 * s);
      const spread = (0.26 + 0.284 * age + 0.07 * Math.sin(i * 17)) * side;
      const x = 4.64 * s + ((0.6 * s) / speed) * spread;
      const z = 3.58 + 0.6 * c + ((4.64 * c) / speed) * spread;
      wake(
        i,
        x,
        0.046 + 0.035 * Math.sin(i * 8 + 9 * t),
        z,
        (1 - age) * (0.19 + 0.067 * speed),
      );
    }
  });
  // Shielded lights at each crane and along the berth.
  for (const x of [-0.03, 3.83]) {
    const lamp = new T.PointLight("#ffb059", 0, 5);
    lamp.position.set(x, 2.56, 0.63);
    root.add(lamp);
    const spot = glow(root, 1.45, x + 0.57, 2.89, -0.64, "#ffb24c");
    anim.push((t, dusk) => {
      lamp.intensity = 6 * dusk;
      spot.material.opacity = dusk * 0.66;
    });
  }
  for (const x of [-4.3, -1.7, 1.41, 4.76]) {
    const bulb = glow(root, 0.85, x, 0.48, -0.16, "#ffc361");
    box(base, 0.108, 0.048, 0.025, x, 0.48, -0.151, beacon);
    anim.push((t, dusk) => (bulb.material.opacity = dusk));
  }
  for (const z of [-3.6, 1.9]) {
    const fill = new T.PointLight("#37cafa", 0, 6);
    fill.position.set(-2.2, 1.52, z);
    root.add(fill);
    anim.push((t, dusk) => (fill.intensity = 2.3 * dusk));
  }
  const point = group(root, -5.24, 0, 0.58);
  cylinder(point, 0.634, 0.38, 0, 0.173, 0, steel, 0.609, 12);
  cylinder(point, 0.568, 0.12, 0, 0.404, 0, chalk);
  cylinder(point, 0.36, 1.34, 0, 1.101, 0, chalk, 0.234);
  cylinder(point, 0.322, 0.38, 0, 1.123, 0, orange, 0.284);
  cylinder(point, 0.397, 0.1, 0, 1.836, 0, graphite);
  cylinder(point, 0.248, 0.42, 0, 2.064, 0, beacon);
  cylinder(point, 0.346, 0.27, 0, 2.387, 0, orange, 0.037);
  torus(point, 0.352, 0.014, 0, 2.008, 0, graphite);
  for (let i = 0; i < 8; i++) {
    const a = (i * tau) / 8;
    rod(
      point,
      [0.34 * Math.sin(a), 1.86, 0.34 * Math.cos(a)],
      [0.34 * Math.sin(a), 2.015, 0.34 * Math.cos(a)],
      0.014,
      graphite,
    );
  }
  const beam = group(point, 0, 2.067, 0);
  const cone = new T.CylinderGeometry(0.036, 0.512, 4.157, 32, 1, true);
  const lens = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { power: { value: 0 } },
    vertexShader:
      "varying float strength; void main(){strength=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader:
      "uniform float power; varying float strength;void main(){gl_FragColor=vec4(1.,.72,.23,power*pow(clamp(strength,0.,1.),2.25));}",
  });
  mesh(beam, cone, 2.112, 0, 0, lens).rotation.z = Math.PI / 2;
  anim.push((t, dusk) => {
    beam.rotation.y = -1.42 + 0.944 * Math.sin(t * 0.976);
    lens.uniforms.power.value = 0.044 + dusk * 0.321;
  });
  const lamp = glow(point, 2.45, 0, 2.157, 0.19, "#ffc550");
  anim.push(
    (t) =>
      (lamp.material.opacity = 0.24 + 0.69 * Math.pow(Math.sin(t * 0.93), 12)),
  );
  for (const x of [-5.24, 5.48]) {
    const buoy = group(root, x, 0, 2.52);
    cylinder(buoy, 0.151, 0.22, 0, 0.084, 0, yellow, 0.11);
    rod(buoy, [0, 0.15, 0], [0, 0.49, 0], 0.025, graphite);
    ball(buoy, 0.059, 0, 0.494, 0, beacon);
    const navigation = glow(buoy, 0.95, 0, 0.49, 0, "#ff9748");
    anim.push((t, dusk) => {
      navigation.material.opacity =
        dusk * (0.17 + 0.77 * Math.sin(2.22 * t + x) ** 6);
      buoy.position.y = 0.034 * Math.sin(2 * t + x);
      buoy.rotation.x = 0.19 * Math.cos(t * 2 + x);
    });
  }
  for (const [x, z] of [
    [-5.45, -2.29],
    [-5.45, -4.38],
  ]) {
    const pole = group(root, x, 0, z);
    cylinder(pole, 0.162, 0.713, 0, 0.34, 0, yellow);
    cylinder(pole, 0.091, 2.85, 0, 2.08, 0, chalk, 0.046);
    const blades = group(pole, 0, 3.5, 0.08);
    ball(blades, 0.164, 0, 0, 0, chalk);
    for (let i = 0; i < 3; i++) {
      const blade = group(blades);
      blade.rotation.z = (tau * i) / 3;
      cylinder(blade, 0.088, 1.23, 0, 0.673, 0, chalk, 0.008, 6).scale.z =
        0.038;
      cylinder(blade, 0.016, 0.143, 0, 1.21, 0, orange, 0.008, 6);
    }
    anim.push((t) => (blades.rotation.z = t * 0.939 + z));
  }
  for (let i = 0; i < 5; i++) {
    const gull = group(root),
      wings = [];
    for (const s of [-1, 1]) {
      const wing = group(gull);
      rod(wing, [0, 0, 0], [s * 0.165, 0.092, 0], 0.023, chalk);
      rod(wing, [s * 0.165, 0.092, 0], [s * 0.273, 0.074, 0.049], 0.017, chalk);
      wings.push(wing);
    }
    anim.push((t) => {
      const a = t * 0.3 + i * 0.36;
      gull.position.set(
        4.4 * Math.cos(a),
        3.97 + 0.19 * Math.cos(t + i) + i * 0.144,
        3 * Math.sin(a),
      );
      gull.rotation.y = -a;
      wings[0].rotation.z = 0.32 * Math.sin(5 * t + i);
      wings[1].rotation.z = -wings[0].rotation.z;
    });
  }
  return {
    root,
    reflect,
    release: () => reflection.dispose(),
    size: [16.65, 13.43],
    center: 1.84,
    yaw: 0.681,
    elevation: 0.522,
    update(t, { dusk = 0 }) {
      anim.forEach((fn) => fn(t, dusk));
    },
  };
}
