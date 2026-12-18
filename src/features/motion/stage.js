import * as T from "three";
import { batch, dispose, texture } from "./model.js";

// Soft boxes for painted metal, glass and polished edges. No external HDRI.
function studio() {
  const map = texture(
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      [
        "#172838",
        "#6ea7b0",
        "#ced7d5",
        "#122534",
        "#1a3140",
        "#b0d0ce",
        "#e6edf9",
      ].forEach((c, i) => g.addColorStop(i / 6, c));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (const [x, y, a, b, hue] of [
        [52, 274, 244, 98, "#ffdeb1"],
        [640, 217, 68, 229, "#b0dfff"],
        [793, 87, 30, 336, "#e5fffc"],
        [836, 87, 11, 336, "#e5fffc"],
        [359, 277, 153, 55, "#ffce88"],
      ]) {
        const panel = ctx.createLinearGradient(x, y, x + a, y + b * 0.15);
        panel.addColorStop(0, hue);
        panel.addColorStop(0.21, "#fffefa");
        panel.addColorStop(0.79, "#ffffff");
        panel.addColorStop(1, hue);
        ctx.fillStyle = panel;
        ctx.fillRect(x, y, a, b);
        ctx.fillStyle = "#13222c";
        ctx.fillRect(x + a, y, a * 0.08, b);
      }
    },
    1024,
    512,
  );
  map.mapping = T.EquirectangularReflectionMapping;
  return map;
}

// Orthographic depth is linear. Opposed samples cancel the flat slope of
// each face, leaving a soft, short-range occlusion at seams and contact points.
const fragmentShader = `
  uniform sampler2D frame, depthMap;
  uniform vec2 span;
  uniform float clipRange;
  varying vec2 uv0;
  float occlusion(vec2 p,float d,float radius){
    float delta = (d - texture2D(depthMap,p).x)*clipRange;
    float slope=delta/sqrt(radius*radius+delta*delta);
    return slope*(1.0-smoothstep(.04,.65,abs(delta)));
  }
  void main() {
    vec4 c=texture2D(frame,uv0);
    float d=texture2D(depthMap,uv0).x;
    // The mip pyramid supplies a wide and a short halo in linear light.
    vec3 gleam=textureLod(frame,uv0,3.8).rgb*.4
      +textureLod(frame,uv0,2.1).rgb*.6;
    float lum=max(max(gleam.r,gleam.g),gleam.b);
    vec3 bloom=gleam*smoothstep(.32,2.2,lum)*.30;
    if(c.a < .001) discard;
    float angle=6.28*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec2 sampleDir=vec2(cos(angle),sin(angle));
    float shade=0.;
    for(int i=1;i<=16;i++) {
      float r=.012+float(i*i)*.00136;
      vec2 dp=sampleDir*r/span;
      shade+=max(0.,occlusion(uv0+dp,d,r)+occlusion(uv0-dp,d,r)-.055);
      sampleDir=mat2(-.737,.676,-.676,-.737)*sampleDir;
    }
    vec3 base=c.rgb/max(.001,c.a);
    base*=exp(-min(1.74,shade*.098)*vec3(1.,.92,.81));
    base+=bloom;
    base*=vec3(1.095,1.08,1.075);
    base=pow(max(base,vec3(0.)),vec3(1.10,1.08,1.06));
    // Keep saturated paint vivid, gently roll off specular highlights.
    vec3 a=max(vec3(.0),base-.645);
    base=min(base,vec3(.645))+.355*a/(.355+a);
    gl_FragColor=vec4(base,c.a);
    #include <colorspace_fragment>
  }`;

export function createStage(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    premultipliedAlpha: false,
    powerPreference: "default",
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
  scene.environment = studio();
  const sky = new T.HemisphereLight("#c0e8ff", "#619295", 1.3);
  const sun = new T.DirectionalLight("#fff1d9", 2.4);
  const twilight = new T.Color("#819aff"),
    blue = new T.Color("#32acff"),
    amber = new T.Color("#ff9562");
  sun.position.set(-8, 12, 4);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    top: 11,
    bottom: -11,
    left: -11,
    right: 11,
    near: 0.1,
    far: 40,
  });
  sun.shadow.normalBias = 0.009;
  sun.shadow.bias = -0.00015;
  sun.shadow.radius = 4;
  const rim = new T.DirectionalLight("#ccecff", 1.4);
  rim.position.set(2, 3, -8);
  const edge = new T.DirectionalLight("#fbe897", 1);
  edge.position.set(6, 1, -1.7);
  scene.add(edge);
  scene.add(sky, sun, rim);

  const buffer = new T.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has("EXT_color_buffer_float")
      ? T.HalfFloatType
      : T.UnsignedByteType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  });
  buffer.texture.generateMipmaps = true;
  buffer.texture.minFilter = T.LinearMipmapLinearFilter;
  const post = new T.Scene(),
    lens = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const pass = new T.ShaderMaterial({
    uniforms: {
      frame: { value: buffer.texture },
      depthMap: { value: buffer.depthTexture },
      span: { value: new T.Vector2() },
      clipRange: { value: camera.far - camera.near },
    },
    vertexShader:
      "varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader,
  });
  const plane = new T.PlaneGeometry(2, 2);
  post.add(new T.Mesh(plane, pass));

  // Three builds the shadow material outside the main scene. Prepare both
  // programs, including the variant for repeated, instanced details.
  const depth = new T.MeshDepthMaterial({ side: T.BackSide });
  const shadows = new T.Group();
  const environment = new T.PMREMGenerator(renderer);
  const repeated = new T.InstancedMesh(plane, depth, 1);
  shadows.add(new T.Mesh(plane, depth), repeated);
  let disposed = false,
    active,
    width = 1,
    height = 1;
  function show(model) {
    if (active) {
      active.release?.();
      scene.remove(active.root);
      dispose(active.root);
    }
    active = model;
    batch(active.root);
    scene.add(active.root);
  }
  function compileOffscreen(objects, view) {
    renderer.setRenderTarget(buffer);
    try {
      if (objects === shadows) environment.compileEquirectangularShader();
      return renderer.compileAsync(objects, view, scene);
    } finally {
      // Restore the screen immediately, even while the GPU is compiling.
      renderer.setRenderTarget(null);
    }
  }
  async function prepare() {
    // Match the output target of each pass. The environment conversion and
    // shadow variants would otherwise compile synchronously during render.
    await Promise.all([
      renderer.compileAsync(post, lens),
      compileOffscreen(shadows, sun.shadow.camera),
    ]);
    if (disposed) return;
    await compileOffscreen(scene, camera);
    if (disposed) return;
    // Resolve linked uniforms before the first draw queues GPU work.
    for (const program of renderer.info.programs) {
      if (program.isReady?.()) program.getUniforms?.();
    }
  }
  function resize(w, h) {
    const scale = Math.min(
      2,
      Math.max(1.25, devicePixelRatio),
      Math.sqrt(2350000 / (w * h)),
    );
    width = Math.max(1, Math.round(w * scale));
    height = Math.max(1, Math.round(h * scale));
    if (canvas.width !== width || canvas.height !== height) {
      renderer.setSize(width, height, false);
      buffer.setSize(width, height);
      const resolution = Math.max(width, height) < 704 ? 1024 : 2048;
      if (sun.shadow.mapSize.x !== resolution) {
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
        sun.shadow.mapSize.set(resolution, resolution);
      }
    }
  }
  function render(time, { angle = 0, tilt = 0, zoom = 1, ...state } = {}) {
    const dusk = state.dusk ?? 0;
    const strength = (active.sun ?? 1) * (1 - 0.88 * dusk);
    sky.intensity = 0.85 * strength;
    sun.intensity = 3.12 * strength;
    // The soft boxes sweep through a small arc. Highlights travel over the
    // moving metalwork without swinging the cast shadows across the scene.
    const sweep = Math.sin(time * 0.432);
    scene.environmentRotation.y = -0.075 + sweep * 0.206;
    rim.position.set(1.6 + 3.1 * sweep, 3.2, -8);
    edge.position.set(6, 1.7 + 0.86 * Math.sin(time * 0.618), -1.7);
    sun.color.set("#ffe2b7").lerp(twilight, dusk);
    sun.position.x = -8 + 2.3 * dusk;
    sun.position.y = 12 - 8.5 * dusk;
    rim.color.set("#91d8ff").lerp(blue, dusk);
    edge.intensity = 0.88 * strength + 0.14 * dusk;
    edge.color.set("#ffdda6").lerp(amber, dusk);
    rim.intensity = 2.54 * strength + dusk * 0.87;
    scene.environmentIntensity = 0.8 * strength;
    active.update(time, state);
    const { size, center = 1.2, yaw = 0.71, elevation = 0.57 } = active;
    const ar = width / height;
    // Raising the camera exposes more of the base. Reserve extra room
    // for the rear edge and the aerials when the viewer tilts the scene.
    const extra = Math.max(0, Math.sin(elevation + tilt) - Math.sin(elevation));
    const h = Math.max(size[1] + extra * size[0] * 0.91, size[0] / ar) / zoom,
      w = h * ar;
    Object.assign(camera, {
      top: h / 2,
      bottom: -h / 2,
      left: -w / 2,
      right: w / 2,
    });
    const az = yaw + angle,
      el = elevation + tilt;
    camera.position.set(
      32 * Math.sin(az) * Math.cos(el),
      center + 32 * Math.sin(el),
      32 * Math.cos(az) * Math.cos(el),
    );
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    pass.uniforms.span.value.set(w, h);
    renderer.shadowMap.needsUpdate = true;
    active.reflect?.(renderer, scene, camera, width, height);
    renderer.setRenderTarget(buffer);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(post, lens);
  }
  const project = (obj) => {
    const v = obj.getWorldPosition(new T.Vector3()).project(camera);
    return [(v.x + 1) * 50, (1 - v.y) * 50];
  };
  function pick(x, y) {
    if (!active?.pickable) return;
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(x * 2 - 1, 1 - y * 2), camera);
    return ray.intersectObjects(
      active.pickable.filter((obj) => obj.parent.visible),
      false,
    )[0]?.object.userData.index;
  }
  function destroy() {
    disposed = true;
    active?.release?.();
    repeated.dispose();
    depth.dispose();
    environment.dispose();
    scene.environment.dispose();
    dispose(scene);
    dispose(post);
    buffer.dispose();
    renderer.dispose();
  }
  return { show, prepare, resize, render, project, pick, destroy };
}
