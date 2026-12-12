import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const tau = Math.PI * 2;
export { ease } from "./easing.js";
export function random(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function texture(draw, w = 512, h = w) {
  const surface = document.createElement("canvas");
  surface.width = w;
  surface.height = h;
  draw(surface.getContext("2d"), w, h);
  const map = new T.CanvasTexture(surface);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Camera-facing quads, in model units. All the droplets, glints or light
// trails in one field share a single draw and still pass the scene depth test.
export function motes(parent, count, color, power = 2) {
  const shape = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry());
  const instances = new T.InstancedBufferAttribute(
    new Float32Array(count * 4),
    4,
  );
  instances.setUsage(T.DynamicDrawUsage);
  shape.setAttribute("spot", instances);
  shape.instanceCount = count;
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: new T.Color(color).multiplyScalar(power) } },
    vertexShader: `
      attribute vec4 spot;
      varying vec2 local;
      void main(){
        vec4 centre=modelViewMatrix*vec4(spot.xyz,1.);
        centre.xy+=position.xy*spot.w;
        local=uv*2.-1.;
        gl_Position=projectionMatrix*centre;
      }`,
    fragmentShader: `
      varying vec2 local;
      uniform vec3 tint;
      void main(){
        float rr=dot(local,local);
        float hot=exp(-rr*62.);
        float glow=exp(-rr*5.)*.17;
        gl_FragColor=vec4(tint*(.52+.58*hot),min(1.,hot+glow));
      }`,
  });
  const field = new T.Mesh(shape, mat);
  field.frustumCulled = false;
  parent.add(field);
  return (i, x, y, z, diameter) => {
    instances.setXYZW(i, x, y, z, diameter);
    if (i === count - 1) instances.needsUpdate = true;
  };
}

// Each study owns its resources. Moving assemblies have their own local origin.
export function workshop() {
  const geometries = new Map(),
    materials = new Map();
  function cached(cache, key, make) {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  }
  // A tileable grain map. Projecting it in object space makes the finish
  // follow the machinery, including instanced parts, as it moves.
  const rng = random(12);
  const bytes = new Uint8Array(256 * 256);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(255 * rng());
  const grain = new T.DataTexture(bytes, 256, 256, T.RedFormat);
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  grain.magFilter = T.LinearFilter;
  grain.minFilter = T.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  function finish(color, metalness = 0, roughness = 0.5, options = {}) {
    const m = new T.MeshStandardMaterial({
      color,
      metalness,
      roughness,
      ...options,
    });
    if (m.transparent || m.map) return m;
    m.grain = grain;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.finishMap = { value: grain };
      shader.vertexShader =
        "varying vec3 vSurface;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
        mat4 stageMatrix=modelMatrix;
        #ifdef USE_INSTANCING
          stageMatrix*=instanceMatrix;
        #endif
        vSurface=position*vec3(length(stageMatrix[0].xyz),length(stageMatrix[1].xyz),length(stageMatrix[2].xyz));`,
        );
      shader.fragmentShader =
        "varying vec3 vSurface; uniform sampler2D finishMap;\n" +
        shader.fragmentShader
          .replace(
            "#include <roughnessmap_fragment>",
            `#include <roughnessmap_fragment>
          vec2 coords=vSurface.xz+vSurface.y*vec2(.65,.95);
          float detail=texture2D(finishMap,coords*.29).r-.5;
          float brushed=texture2D(finishMap,coords*vec2(.02,.56)).r-.5;
          float mottling=texture2D(finishMap,coords*.031).r-.5;
          float grain=mix(detail*.68+mottling*.32,brushed*.85+detail*.15,metalness);
          roughnessFactor=clamp(roughnessFactor+grain*.38,.085,.99);
          diffuseColor.rgb*=1.+grain*.32;`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
          // A brushed, imperfect polish breaks up the reflected studio lights.
          vec3 scratch=vec3(brushed,.28*detail,-.46*brushed);
          normal=normalize(normal+mat3(viewMatrix)*scratch*(.024+.081*metalness));`,
          );
    };
    return m;
  }
  function paint(value) {
    if (value.isMaterial) return value;
    return cached(materials, value, () => finish(value));
  }
  function light(color, power = 1) {
    return cached(
      materials,
      color + "-" + power,
      () =>
        new T.MeshBasicMaterial({
          color: new T.Color(color).multiplyScalar(power),
        }),
    );
  }
  function put(parent, obj, x, y, z) {
    parent.add(obj);
    obj.position.set(x, y, z);
    return obj;
  }
  const group = (p, x = 0, y = 0, z = 0) => put(p, new T.Group(), x, y, z);
  function mesh(p, geometry, x, y, z, c) {
    const obj = new T.Mesh(geometry, paint(c));
    obj.castShadow = obj.receiveShadow =
      !obj.material.transparent && !obj.material.isMeshBasicMaterial;
    return put(p, obj, x, y, z);
  }
  function box(p, w, h, d, x, y, z, c, r = 0) {
    const geo = r
      ? cached(
          geometries,
          [w, h, d, r].join(),
          () => new RoundedBoxGeometry(w, h, d, r > 0.065 ? 3 : 1, r),
        )
      : cached(geometries, "cube", () => new T.BoxGeometry());
    const m = mesh(p, geo, x, y, z, c);
    if (!r) m.scale.set(w, h, d);
    return m;
  }
  function cylinder(p, r, h, x, y, z, c, top = r, sides = 32) {
    const geo = cached(
      geometries,
      ["c", top / r, sides].join(),
      () => new T.CylinderGeometry(top / r, 1, 1, sides),
    );
    const m = mesh(p, geo, x, y, z, c);
    m.scale.set(r, h, r);
    return m;
  }
  function ball(p, r, x, y, z, c, detail = 2) {
    const geo = cached(
      geometries,
      "s" + detail,
      () => new T.IcosahedronGeometry(1, detail),
    );
    const m = mesh(p, geo, x, y, z, c);
    m.scale.setScalar(r);
    return m;
  }
  function rod(p, a, b, r, c, segments = 8) {
    const vec = new T.Vector3(...b).sub(new T.Vector3(...a));
    const mid = a.map((n, i) => (n + b[i]) / 2);
    const m = cylinder(p, r, vec.length(), ...mid, c, r, segments);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), vec.normalize());
    return m;
  }
  function torus(p, r, thickness, x, y, z, c) {
    const geo = cached(
      geometries,
      ["t", r, thickness].join(),
      () => new T.TorusGeometry(r, thickness, 8, 64),
    );
    const m = mesh(p, geo, x, y, z, c);
    m.rotation.x = -Math.PI / 2;
    return m;
  }
  function pipe(p, coords, r, c, tension = 0.24) {
    const curve = new T.CatmullRomCurve3(
      coords.map((v) => new T.Vector3(...v)),
      false,
      "catmullrom",
      tension,
    );
    const m = mesh(
      p,
      new T.TubeGeometry(curve, Math.max(32, coords.length * 5), r, 8, false),
      0,
      0,
      0,
      c,
    );
    return { curve, m };
  }
  function decal(p, w, h, x, y, z, map, horizontal = false) {
    const mat = new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
    });
    const m = mesh(p, new T.PlaneGeometry(w, h), x, y, z, mat);
    if (horizontal) m.rotation.x = -Math.PI / 2;
    return m;
  }
  let halo;
  function glow(p, r, x, y, z, c, strength = 0.5) {
    halo ??= texture((ctx, w) => {
      const grad = ctx.createRadialGradient(
        w / 2,
        w / 2,
        0,
        w / 2,
        w / 2,
        w / 2,
      );
      for (const [pos, a] of [
        [0, 1],
        [0.12, 0.6],
        [0.39, 0.17],
        [0.8, 0.025],
        [1, 0],
      ])
        grad.addColorStop(pos, "rgba(255,255,255," + a + ")");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, w);
    }, 128);
    const mat = new T.SpriteMaterial({
      map: halo,
      color: c,
      blending: T.AdditiveBlending,
      opacity: strength,
      depthWrite: false,
      transparent: true,
    });
    const obj = put(p, new T.Sprite(mat), x, y, z);
    obj.scale.setScalar(r);
    return obj;
  }
  return {
    group,
    mesh,
    box,
    cylinder,
    ball,
    rod,
    pipe,
    torus,
    decal,
    glow,
    finish,
    light,
  };
}

// Combine repeated details (windows, rails, circuit contacts) within each
// rigid assembly. Individual moving pieces are attached to a parent pivot.
export function batch(root) {
  const parents = [];
  root.traverse((obj) => {
    if (obj.isGroup) parents.push(obj);
  });
  for (const p of parents) {
    const groups = new Map();
    for (const m of p.children) {
      if (!m.isMesh || m.material.transparent || m.userData.dynamic) continue;
      const key = m.geometry.uuid + m.material.uuid;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const parts of groups.values()) {
      if (parts.length < 4) continue;
      const first = parts[0];
      const inst = new T.InstancedMesh(
        first.geometry,
        first.material,
        parts.length,
      );
      inst.castShadow = first.castShadow;
      inst.receiveShadow = first.receiveShadow;
      parts.forEach((m, i) => {
        m.updateMatrix();
        inst.setMatrixAt(i, m.matrix);
        p.remove(m);
      });
      p.add(inst);
    }
  }
}

export function dispose(root) {
  const resources = new Set();
  root.traverse((obj) => {
    if (obj.isInstancedMesh || obj.isLight) resources.add(obj);
    if (obj.geometry) resources.add(obj.geometry);
    if (obj.material) {
      resources.add(obj.material);
      for (const field of Object.values(obj.material))
        if (field?.isTexture) resources.add(field);
    }
  });
  for (const r of resources) r.dispose();
}
