/* Renderer: WebGL setup, quality tiers, split-screen viewports, post-processing
   (bloom, colour grade, speed blur, tone mapping), lights, sky, and shadows. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky, SKY_PRESETS } from './sky.js';
import { drain } from './paint-queue.js';
import { sceneTextures, sendAndLetGo } from './canvasmem.js';
import { clamp } from '../core/util.js';
import P from '../platform/platform.js';
import { padAsMac } from '../platform/browser.js';

/* maxPixelRatio caps sharpness; pixels is a budget of rendered pixels, so a small, dense phone screen can
   use more of its pixel ratio than a big monitor without costing more to draw. */
export const QUALITY = {
  low:    { label: 'Low',    maxPixelRatio: 1.5, pixels: 0.8e6, msaa: 0, bloom: false, shadow: 0,    shadowRange: 0,  particles: 0.5, aniso: 2, scenery: 0.4 },
  medium: { label: 'Medium', maxPixelRatio: 2,   pixels: 1.5e6, msaa: 2, bloom: true,  shadow: 1024, shadowRange: 42, particles: 0.8, aniso: 4, scenery: 0.7 },
  high:   { label: 'High',   maxPixelRatio: 2,   pixels: 2.6e6, msaa: 4, bloom: true,  shadow: 2048, shadowRange: 55, particles: 1,   aniso: 8, scenery: 1 },
  ultra:  { label: 'Ultra',  maxPixelRatio: 3,   pixels: 5e6,   msaa: 4, bloom: true,  shadow: 4096, shadowRange: 75, particles: 1,   aniso: 16, scenery: 1 },
};

/** On a TV: the game on a second screen (Play on TV), or an app on the TV itself. */
const onTV = () => P.display.using === 'external' || P.form === 'tv';

const STEP_BYTES = 4 * 1024 * 1024, STEP_MESHES = 48, LIVE_MESHES = 16;   // warmScene(): one large mesh can exceed the byte budget; fewer at a time behind a menu
const ASK_BACK_MS = 5000;   // a lost picture: how often the page asks for it
const FEW_SHADERS = 4;   // warmScene() behind a menu: this many of the demo's may be unfinished at a time
const STEP_PIXELS = 1024 * 1024;   // sendTextures(): how much goes to the graphics card between two pauses
/** Let the browser finish what it has on hand, and take back what is no longer used. */
export const breath = (ms = 0) => new Promise(r => setTimeout(r, ms));

export function detectQuality() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
  // Phones and tablets: iPhones and iPads under-report their cores, and every one that runs a current
  // browser handles Medium, so only an Android device that says it is small gets Low. Frame rate is
  // protected either way by the dynamic resolution below.
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || padAsMac();
  if (coarse || small) return apple || (cores >= 6 && mem >= 4) ? 'medium' : 'low';
  return cores >= 8 ? 'high' : 'medium';
}

/** Renders every view (one per local player) into the composer's buffer using scissored viewports. */
class ViewsPass extends Pass {
  constructor(gfx) { super(); this.gfx = gfx; this.needsSwap = false; this.clear = true; this.nothing = new THREE.Scene(); this.nowhere = new THREE.Camera(); }
  render(renderer, writeBuffer, readBuffer) {
    const gfx = this.gfx, rt = this.renderToScreen ? null : readBuffer;
    const W = rt ? rt.width : renderer.domElement.width, H = rt ? rt.height : renderer.domElement.height;
    const oldAuto = renderer.autoClear; renderer.autoClear = false;
    if (rt) { rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H); }
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    /* With several samples a pixel, what is drawn reaches the picture only where the scissor lets it: here, inside the
       panes. Everything outside them (the gaps, and the empty quarter with three players) would keep the last frame and
       the glow bloom added to it, and grow every frame until the numbers overflowed and bloom spread that over every
       pane. Drawing nothing over the whole buffer first brings the clear there. */
    const [x0, y0, w0, h0] = gfx.views[0]?.drawRect || gfx.views[0]?.rect || [0, 0, 0, 0];
    if (rt?.samples && (gfx.views.length !== 1 || x0 || y0 || w0 < 1 || h0 < 1)) renderer.render(this.nothing, this.nowhere);
    for (const view of gfx.views) {
      const [x, y, w, h] = view.drawRect || view.rect;   // drawRect: a pane on its way to its place
      const vx = Math.round(x * W), vy = Math.round(y * H), vw = Math.round(w * W), vh = Math.round(h * H);
      if (rt) { rt.viewport.set(vx, vy, vw, vh); rt.scissor.set(vx, vy, vw, vh); rt.scissorTest = true; renderer.setRenderTarget(rt); }
      else { const pr = renderer.getPixelRatio(); renderer.setViewport(vx / pr, vy / pr, vw / pr, vh / pr); renderer.setScissor(vx / pr, vy / pr, vw / pr, vh / pr); renderer.setScissorTest(true); }
      const cam = view.camera, aspect = vw / vh;
      if (cam.aspect !== aspect) { cam.aspect = aspect; cam.updateProjectionMatrix(); }
      if (view.focus) gfx.focusShadow(view.focus);
      if (view.onBeforeRender) view.onBeforeRender(view);
      renderer.render(gfx.scene, cam);
      if (view.onAfterRender) view.onAfterRender(view);
    }
    if (rt) { rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H); }
    else { renderer.setScissorTest(false); }
    renderer.autoClear = oldAuto;
  }
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uVignette: { value: 0.26 }, uSat: { value: 1.18 }, uContrast: { value: 1.08 },
    uBlur: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.45) }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uLift: { value: new THREE.Color(0, 0, 0) }, uGain: { value: new THREE.Color(1, 1, 1) }, uSingle: { value: 1 },
    uLines: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 16 / 9 }, uEdge: { value: 0 }, uEdgeColor: { value: new THREE.Color(1, 0.2, 0.3) },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse; uniform float uVignette, uSat, uContrast, uBlur, uFlash, uSingle, uLines, uTime, uAspect, uEdge;
    uniform vec2 uCenter; uniform vec3 uFlashColor, uLift, uGain, uEdgeColor; varying vec2 vUv;
    void main() {
      vec3 c;
      if (uBlur > 0.002) {
        vec2 dir = vUv - uCenter; float amt = uBlur * smoothstep(0.12, 0.75, length(dir));
        c = vec3(0.0);
        for (int i = 0; i < 8; i++) { float t = float(i) / 7.0; c += texture2D(tDiffuse, vUv - dir * amt * t).rgb; }
        c /= 8.0;
      } else c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = max((c - 0.18) * uContrast + 0.18, 0.0);
      c = c * uGain + uLift;
      float v = smoothstep(-1.05, -0.3, -length((vUv - 0.5) * vec2(1.0, 0.86)) * 1.25);
      c *= mix(1.0, mix(1.0 - uVignette, 1.0, v), uSingle);
      // speed lines: thin pale wedges streaming out of the vanishing point, kept to the outer edge of the frame
      // so the road ahead stays clean. More rays and brighter dashes as the boost gets stronger.
      if (uLines > 0.01) {
        vec2 d = (vUv - uCenter) * vec2(uAspect, 1.0);
        float r = length(d), u = atan(d.y, d.x) / 6.2832 + 0.5, cell = floor(u * 110.0);
        float h = fract(sin(cell * 91.7) * 43758.5), h2 = fract(sin(cell * 17.3 + 4.1) * 1937.1);
        float ph = fract(r * 1.3 - uTime * (2.4 + h * 2.2) + h2);
        float dash = smoothstep(0.0, 0.06, ph) * smoothstep(-0.62, -0.18, -ph);
        float thin = smoothstep(0.6, 1.0, 1.0 - abs(fract(u * 110.0) - 0.5) * 2.0);
        float mask = smoothstep(0.38 * uAspect / 1.78 + 0.08, 0.95 * uAspect / 1.78, r);
        float on = step(1.0 - uLines * 0.85, h);
        c = mix(c, vec3(1.0), dash * thin * mask * on * min(1.0, uLines * 1.6) * 0.3);   // halved opacity (#222): the lines read as a hint of speed, not an overlay
      }
      // edge glow: a hit, the final lap, or the finish tints the rim of the frame for a moment, never the middle
      c = mix(c, uEdgeColor, uEdge * (1.0 - v) * 0.85);
      c = mix(c, uFlashColor, uFlash);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

class GradePass extends Pass {
  constructor() {
    super();
    this.uniforms = THREE.UniformsUtils.clone(GradeShader.uniforms);
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: GradeShader.vertexShader, fragmentShader: GradeShader.fragmentShader, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.material);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}

/* The fixed-position layout can lag behind the visible page when a phone turns or wakes.
   Keep the menu in step with the viewport even while a race is loading. Resize the drawing buffer on the next draw.
   An on-screen keyboard is not a smaller page: it lies over the lower part of this one. So while a text field has it the
   stage keeps its size, --keyboard says how much of it is covered (src/ui/typing.js keeps the field in the rest), and
   the stage stays with what is seen when the browser scrolls the page to show the field, as iOS does. */
const KEYBOARD_GOES_MS = 1200;   // it is still on the screen for a moment after the field has let go of it
function watchViewport(stage) {
  const viewport = window.visualViewport;
  let dirty = true, width, height, covered = 0, top = 0, typed = -Infinity, frame = 0;
  // At browser zoom, keep the page's own size so the player can pan around it. (innerWidth is what is seen of it, on an iPhone.)
  const visible = () => viewport?.scale === 1 && viewport.width > 0 && viewport.height > 0;
  const measure = () => {
    if (!visible()) return { w: document.documentElement.clientWidth || innerWidth, h: document.documentElement.clientHeight || innerHeight, under: 0 };
    const w = viewport.width, seen = viewport.height, typing = !!document.activeElement?.matches('input, textarea') || performance.now() - typed < KEYBOARD_GOES_MS;
    const h = typing ? Math.max(seen, w === width ? height : document.documentElement.clientHeight) : seen;
    return { w, h, under: h - seen };
  };
  const set = (name, value) => { if (value) stage.style.setProperty(name, value + 'px'); else stage.style.removeProperty(name); };
  const follow = () => {
    const { w, h, under } = measure();
    if (w > 0 && h > 0 && (w !== width || h !== height)) {
      width = w; height = h;
      stage.style.setProperty('--stage-width', w + 'px');
      stage.style.setProperty('--stage-height', h + 'px');
      dirty = true;
    }
    if (!under && visible() && scrollY) scrollTo(0, 0);   // the page was scrolled for a field, and nothing else scrolls it back
    const at = visible() ? Math.max(0, viewport.pageTop) : 0;
    if (at !== top) { top = at; set('--stage-top', top); }
    if (under === covered) return;
    covered = under; set('--keyboard', covered);
    set('--vh', covered && h / 100);   // a web view that does shrink for the keyboard (Android's) must not shrink the menus' sizes with it
    stage.dispatchEvent(new Event('keyboard'));
  };
  // (not left to the next picture: while a scene is being built there is none)
  const scrolled = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(follow); };
  const changed = () => { dirty = true; scrolled(); };
  viewport?.addEventListener('resize', changed); viewport?.addEventListener('scroll', scrolled); addEventListener('scroll', scrolled);
  for (const event of ['resize', 'orientationchange', 'pageshow']) addEventListener(event, changed);
  addEventListener('focusout', () => { if (covered) { typed = performance.now(); setTimeout(changed, KEYBOARD_GOES_MS + 50); } });
  screen.orientation?.addEventListener?.('change', changed);
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) changed(); });
  return () => {
    if (!dirty) return false;
    follow();
    dirty = false;
    return true;   // device pixel ratio can also change on resize
  };
}

export class Gfx {
  constructor(canvas, { quality = detectQuality() } = {}) {
    this.canvas = canvas;
    this.stage = canvas.parentElement;
    this.fitStage = watchViewport(this.stage);
    this.fitStage();
    this.qualityName = quality; this.q = QUALITY[quality];
    this.built = this.q;   // the tier the canvas, the buffers, and the shadows are set up for: see applyQuality
    // main.js already selected a GPU on this canvas. Let Three reuse its context and keep opaque output.
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.type = THREE.PCFShadowMap;   // what three.js 0.187 uses for the soft type too (it swaps it in at the first shadow pass, after shaders may have been compiled for the other)
    renderer.info.autoReset = false;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;   // render() updates the world matrices once a frame; three.js would do it again for every split-screen pane
    this.views = [];
    P.on('display', () => { this.resizePending = true; });   // another screen, with pixels of its own: see resize
    this.resizeHooks = new Set();   // called after the canvas changes size (the race lays its split screen out again)
    this._stillDrawn = 0; this._stillAt = 0;   // see still()
    this.restoreHooks = new Set();  // called when the browser hands back a graphics context it took away; see _restored()
    this.contextLost = false;
    this.holds = new Set();   // what the picture waits for: hold()
    /* A browser tries by itself to hand the picture back, but Chrome and Android's web view stop for good when they have
       blocked the graphics for two minutes, which one reset by the driver can bring about. So the page goes on asking. */
    const gl = renderer.getContext(), back = gl.getExtension('WEBGL_lose_context');
    let asking = 0;
    canvas.addEventListener('webglcontextlost', () => {
      clearInterval(asking);
      asking = setInterval(() => { if (gl.isContextLost()) back?.restoreContext(); }, ASK_BACK_MS);
      this.contextLost = true; this.holds.clear();
      // Drop three.js's old disposal listeners while the old context is still current. Otherwise a later
      // rebake, resize or scene change tries to delete the old handles from the replacement context.
      this.dropPreviewPrograms?.();
      this.envTarget?.dispose();
      this.sun.shadow.map?.dispose();
      this.composer.readBuffer.dispose(); this.composer.writeBuffer.dispose();
      this.bloom.dispose();
      for (const t of sceneTextures(this.scene)) if (!t.isRenderTargetTexture) t.dispose();
      this.scene.traverse(o => {
        o.geometry?.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
    });
    canvas.addEventListener('webglcontextrestored', () => { clearInterval(asking); this._restored(); });
    this.time = 0; this._vsync = 16.7;
    this._beat = 0; this._early = 0;   // see beat()
    this._resetScale();
    this.post = { blur: 0, lines: 0, edge: 0, edgeColor: new THREE.Color(1, 0.2, 0.3), flash: 0, flashColor: new THREE.Color(1, 1, 1), vignette: 0.26, sat: 1.18, contrast: 1.08 };

    // lights (configured by setSky)
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.name = 'sun';
    this.sunTarget = new THREE.Object3D(); this.sun.target = this.sunTarget;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
    this.scene.add(this.sun, this.sunTarget, this.hemi);
    this._sunOffset = new THREE.Vector3(1, 1, 1);

    this.applyQuality(quality);
  }

  _buildComposer() {
    const r = this.renderer, q = this.q;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(2, size.x), Math.max(2, size.y), { type: THREE.HalfFloatType, samples: q.msaa, depthBuffer: true, resolveDepthBuffer: false });   // nothing reads the depth afterwards
    /* A change of tier changes how many samples the buffers have and whether bloom runs. The passes stay: building
       them again threw their seven shaders away and compiled them again. */
    if (this.composer) { this.composer.reset(rt); this._flatWriteBuffer(); this.bloom.enabled = q.bloom && !this.thrifty && !this.performanceMode; return; }
    const composer = this.composer = new EffectComposer(r, rt);
    this._flatWriteBuffer();
    composer.setPixelRatio(1);   // the render targets use the canvas's physical pixels
    this.viewsPass = new ViewsPass(this); composer.addPass(this.viewsPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.32, 0.6, 1.25);
    this.bloom.enabled = q.bloom && !this.thrifty && !this.performanceMode; composer.addPass(this.bloom);
    this.grade = new GradePass(); composer.addPass(this.grade);
    this.output = new OutputPass(); composer.addPass(this.output);
  }
  /** The composer makes two buffers alike, but the scene is only ever drawn into one (render() starts every frame with
      it as the read buffer). The other holds a finished flat picture: samples and depth of its own took 135 MB more in
      a big window on High, for nothing. */
  _flatWriteBuffer() {
    const c = this.composer, { width, height } = c.renderTarget1;
    c.renderTarget1.dispose();
    c.renderTarget1 = c.writeBuffer = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  /** Let go of the materials of a scene that was taken down. three.js holds on to each until it is disposed, with its
      pictures and through them often the whole race it was made for: a tour of the tracks left over 200 MB behind. But
      disposing one also throws its shader away if nothing else uses it, and the next race would compile it again. A
      shader is small and slow to make, so those stay: a material that has forgotten its shaders cannot take them along. */
  forget(materials) {
    for (const m of materials) { this.renderer.properties.get(m).programs = undefined; m.dispose(); }
  }

  /** Real shadows on or off for what is drawn next. Off whatever the tier while `contactOnly` is set (a race for
      three or four: one shadow pass per pane is too much, the karts get contact shadows instead). It gives every
      lit material a different shader, so it is for when a scene is being built, never mid-race. */
  setShadows(on) { on = on && !this.contactOnly; this.sun.castShadow = on; this.renderer.shadowMap.enabled = on; this.sun.shadow.intensity = 1; this.renderer.shadowMap.autoUpdate = true; }
  /** Are shadows being drawn? Not while they are only switched off in effect (applyQuality, live). */
  get shadowsOn() { return this.sun.castShadow && this.sun.shadow.intensity > 0; }

  /** Change tier. `live`: the game lowering its own quality while a race runs, on a device that is already behind.
      Done in full, that froze the picture: 300 ms from High to Medium and 2.5 seconds from Medium to Low on Apple
      Park with the processor slowed 6x. Three things in a tier make the graphics card build shaders again, so a
      live step leaves them for the next race (settle), which is built behind the wipe:
      - shadows off gives every lit material a second shader. Live, they are switched off in effect instead:
        nothing more is drawn into the shadow map and its strength is zero;
      - fewer samples in the buffers makes the driver rebuild every shader's pipeline for the new buffer;
      - a smaller canvas waits for the card. Live, the canvas stays and the race is drawn smaller into the same
        buffers, the way dynamic resolution does it (resize).
      What a live step does change is what costs the most: the number of pixels, bloom, and the shadow pass. */
  applyQuality(name, { live = false, later = false } = {}) {
    this.qualityName = name; this.q = QUALITY[name];
    const q = this.q, r = this.renderer;
    if (live) {
      if (r.shadowMap.enabled) { this.sun.shadow.intensity = q.shadow ? 1 : 0; r.shadowMap.autoUpdate = !!q.shadow; }
      this.bloom.enabled = q.bloom && this.built.bloom && !this.thrifty && !this.performanceMode;
      if (this.restoring) this.resizePending = true; else this.resize();   // a held picture stays until the next one is drawn
      return;
    }
    this.built = q;
    this.setShadows(q.shadow > 0);
    if (q.shadow) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
      const c = this.sun.shadow.camera, R = q.shadowRange;
      c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 10; c.far = 420; c.updateProjectionMatrix();
      this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.06; this.sun.shadow.radius = 2.2;
    }
    this._buildComposer();
    this.width = 0; this.renderWidth = 0;
    if (later) this.resizePending = true; else this.resize();   // a new size clears the canvas: not before there is a picture to put on it
    this.scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
  }
  /** The player chose another quality with a scene on the screen. All of its shaders made in the next frame held an
      iPhone 11 Pro Max up for 25 seconds. A tier that asks for no more than the scene was set up for is a live step,
      down or back up. A higher one is prepared with `warm` while the last picture stays and the menu goes on. */
  async changeQuality(name, warm) {
    const q = QUALITY[name], b = this.built;
    if (['shadow', 'msaa', 'maxPixelRatio', 'pixels'].every(k => q[k] <= b[k]) && (b.bloom || !q.bloom)) return this.applyQuality(name, { live: true });
    this.applyQuality(name, { later: true });
    await this.hold(async () => { await Promise.all([this._prepareSky(new Sky(), true), warm()]); this.dropPreviewPrograms?.(); });   // (Low has no glow, whose shaders are new)
  }

  /** Draw nothing until `work` is done: the canvas keeps its last picture, and the game and the menus go on.
      With several at once (the quality changed while the racers open), the last one to finish lets the picture go on.
      letGo() ends one early. */
  async hold(work) {
    const pass = {}; this.holds.add(pass);
    try { await work(pass); } finally { this.letGo(pass); }
  }
  letGo(pass) { if (this.holds.delete(pass) && !this.holds.size) this._stillDrawn = 0; }
  get restoring() { return this.holds.size > 0; }

  /** Under heat or battery pressure, draw six tenths of the pixels without bloom. Performance mode
      keeps full resolution and spends the bloom budget on frames. Neither needs a new composer. */
  thrift(on, performanceMode = false) {
    if (on === !!this.thrifty && performanceMode === !!this.performanceMode) return;
    if (on !== !!this.thrifty) this.resizePending = true;
    this.thrifty = on; this.performanceMode = performanceMode;
    this.bloom.enabled = this.q.bloom && this.built.bloom && !on && !performanceMode;
  }
  /** How the frames come: the average gap and the screen's own, in ms. */
  get pace() { return { frame: this._ft, beat: this._vsync }; }
  /** Finish a tier change that was made live. For when the screen is covered: a race is about to be built. */
  settle() { if (this.built !== this.q) this.applyQuality(this.qualityName); }

  // Keep the display's measured cadence and thermal limits. Only the
  // previous scene's rendering costs and failed scale changes are stale.
  _resetScale() {
    this.scale = 1; this._ft = this._beat || 16; this._work = 0; this._scaleCooldown = 2;
    this._slowT = 0; this._raisedAgo = 99; this._bounces = 0;
    this._jitter = 0; this._fullFt = 0; this._fullAt = 0;
  }

  startRaceQuality(name) { this._resetScale(); this.applyQuality(name); }

  resize() {
    this._stillDrawn = 0;   // the canvas may have been cleared: see still()
    const w = Math.max(2, this.stage.clientWidth), h = Math.max(2, this.stage.clientHeight);
    // on a TV, an Android WebView still says the phone's ratio: more than the TV has is work nobody sees
    const real = P.display.using === 'external' && P.display.external?.w > 0 ? Math.max(1, P.display.external.w / w) : Infinity;
    /* A page on a desk is never drawn at less than its own size. A 4K TV can give the page 3840 by 2160 of its own pixels:
       at that size a phone drew ten times what its tier allows, and a lower tier took none of it off. So on a TV the
       budget counts, whatever the size of the page: the same work as on the device's own screen. */
    const least = onTV() ? 0 : 1;
    const fit = q => Math.min(window.devicePixelRatio || 1, real, q.maxPixelRatio, Math.max(least, Math.sqrt(q.pixels / (w * h))));
    // the canvas is sized for the tier it was last set up for; a tier lowered live since then only shrinks what is drawn into it
    const pr = fit(this.built), shrink = Math.min(1, fit(this.q) / pr) * (this.thrifty ? 0.77 : 1);
    const windowChanged = w !== this.width || h !== this.height || pr !== this.pixelRatio;
    if (windowChanged) {
      this.width = w; this.height = h; this.pixelRatio = pr;
      this.renderer.setDrawingBufferSize(w, h, pr);
    }
    /* Dynamic resolution shrinks only the buffers the race is drawn into; the last pass stretches the picture
       back over the canvas. Resizing the canvas itself waits for the graphics card to catch up, which is a
       stall of its own at exactly the moment the card is behind. */
    const rw = Math.max(2, Math.round(this.canvas.width * this.scale * shrink)), rh = Math.max(2, Math.round(this.canvas.height * this.scale * shrink));
    if (rw !== this.renderWidth || rh !== this.renderHeight) { this.renderWidth = rw; this.renderHeight = rh; this.composer.setSize(rw, rh); }
    if (windowChanged) for (const hook of this.resizeHooks || []) hook();
  }

  /** A fresh driver otherwise compiles the sky and three reflection filters synchronously before the
      first menu. Ask the same generator for the programs without drawing its six faces at every mip.
      Keep the materials alive until the real bake has acquired those programs. */
  async prepareTitle() {
    await this._prepareSky(new Sky(), true);
  }
  /** The shaders that setSky(preset) needs, asked for without waiting. They stay until the reflections are baked. */
  prepareSky(preset) { return this._prepareSky(new Sky(preset)); }
  async _prepareSky(sky, passes = false) {
    const r = this.renderer;
    if (!r.extensions.has('KHR_parallel_shader_compile')) return sky.dispose();
    this.dropPreviewPrograms?.();
    const pending = [], seen = new Set(), probe = Object.create(r);
    probe.setRenderTarget = probe.clear = probe.setClearColor = () => {};
    probe.render = (object, camera) => {
      const key = object.material || object;
      if (seen.has(key)) return;
      seen.add(key);
      pending.push(r.compileAsync(object, camera));
    };
    const scene = new THREE.Scene(), generator = new THREE.PMREMGenerator(probe);
    scene.add(sky.mesh);
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.dropPreviewPrograms = () => {
      generator.dispose(); sky.dispose(); target.dispose();
      this.dropPreviewPrograms = null;
    };
    try {
      r.setRenderTarget(target);
      generator.fromScene(scene, 0.035, 0.1, 200).dispose();
      // Use the actual postprocessing triangles. Missing vertex attributes give three.js a
      // different program key, making the first visible frame compile all the shaders again.
      if (passes && this.bloom.enabled) this.bloom.render(probe, target, target);
      if (passes) this.grade.render(probe, target, target);
    } finally { r.setRenderTarget(null); }
    if (passes) this.output.render(probe, null, target);
    await Promise.all(pending);
  }

  /** Configure sky, lights, fog, and environment for a track. Returns the Sky. */
  setSky(preset = 'day', overrides = {}) {
    if (this.sky) { this.scene.remove(this.sky.mesh); this.sky.dispose(); }
    const sky = this.sky = new Sky(preset, overrides), p = sky.p;
    sky.mesh.scale.setScalar(1);
    this.scene.add(sky.mesh);
    // Scene-referred light levels are kept low so sunlit white stays under the bloom
    // threshold (only emissives and sparks glow); exposure brings the image back up.
    const L = this.lightScale = 0.6;
    sky.uniforms.uGain.value = L;
    this.sun.color.set(p.sunLight); this.sun.intensity = p.sunIntensity * L;
    this._sunOffset.copy(sky.sunDir).multiplyScalar(200);
    this.hemi.color.set(p.hemiSky); this.hemi.groundColor.set(p.hemiGround); this.hemi.intensity = p.hemiIntensity * L;
    this.scene.fog = new THREE.Fog(new THREE.Color(p.fog).multiplyScalar(L), p.fogNear, p.fogFar);
    this.renderer.toneMappingExposure = p.exposure / L;
    this._bakeEnvironment();
    this.scene.environmentIntensity = p.envIntensity ?? 0.9;
    return sky;
  }

  /**
   * Blend the sky, fog, and light toward `over` (the same keys as a sky preset) by t in 0..1, starting from
   * what the track set up: weather that changes over a race. Call it as often as you like; t = 0 puts it all back.
   */
  shiftSky(over, t) {
    const sky = this.sky, p = sky.p, u = sky.uniforms, L = this.lightScale, c = _shift;
    const col = (key, target, gain = 1) => { if (over[key] != null) target.set(p[key]).lerp(c.set(over[key]), t).multiplyScalar(gain); };
    const num = key => over[key] != null ? p[key] + (over[key] - p[key]) * t : p[key];
    col('zenith', u.uZenith.value); col('horizon', u.uHorizon.value); col('ground', u.uGround.value); col('sun', u.uSun.value);
    col('cloud', u.uCloud.value); col('cloudShade', u.uCloudShade.value);
    u.uCover.value = num('cloudCover');
    col('sunLight', this.sun.color); this.sun.intensity = num('sunIntensity') * L;
    col('hemiSky', this.hemi.color); col('hemiGround', this.hemi.groundColor); this.hemi.intensity = num('hemiIntensity') * L;
    col('fog', this.scene.fog.color, L); this.scene.fog.near = num('fogNear'); this.scene.fog.far = num('fogFar');
    this.renderer.toneMappingExposure = num('exposure') / L;
    if (over.panoTint) { const b = sky.panoTint0 || (sky.panoTint0 = u.uPanoTint.value.clone()); u.uPanoTint.value.set(b.x + (over.panoTint[0] - b.x) * t, b.y + (over.panoTint[1] - b.y) * t, b.z + (over.panoTint[2] - b.z) * t); }
    // reflections follow the sky, re-baked only when it has moved a fair way
    if (Math.abs(t - (sky.envT ?? 0)) >= 0.25) { sky.envT = t; this._bakeEnvironment(); }
  }

  /* The browser can take the graphics context away (a phone short of memory, a tab left in the background for a
     long while) and hand back an empty one. three.js sends textures and meshes again from what the page still
     holds, but a picture that was drawn on the card is gone with it: a track's baked sky, and the reflections
     baked from the sky. Without this the rest of the race ran under a black sky with no reflections. The hooks
     go first (a track bakes its sky again, the race draws everything once so no shader is left to compile as it
     comes into view), then the reflections, which are baked from that sky. */
  async _restored() {
    this._stillDrawn = 0;
    this.contextLost = false;
    // A normal draw would upload every visible texture before the next batch gets a chance to run.
    // Keep the game and the network ticking. A second loss cancels this pass, even if its work finishes later.
    await this.hold(async pass => {
      await Promise.all([...this.restoreHooks].map(hook => hook()));
      if (this.holds.has(pass) && this.sky) this._bakeEnvironment();
    });
  }

  /** Reflections follow the sky: bake them again, and free the last bake (the whole render target: freeing only its texture leaves it on the card). */
  _bakeEnvironment() {
    const old = this.envTarget;
    this.envTarget = this.sky.bakeEnvironment(this.renderer);
    this.scene.environment = this.envTarget.texture;
    this.dropPreviewPrograms?.();
    old?.dispose();
  }

  /** Centre the shadow frustum on a world position (snapped to texels so shadows do not shimmer). */
  focusShadow(pos) {
    if (!this.q.shadow) return;
    const R = this.q.shadowRange, texel = (2 * R) / this.q.shadow;
    _t.copy(pos);
    // snap in light space
    _m.lookAt(_z.set(0, 0, 0), _n.copy(this._sunOffset).negate(), _up); _mi.copy(_m).invert();
    _t.applyMatrix4(_mi); _t.x = Math.round(_t.x / texel) * texel; _t.y = Math.round(_t.y / texel) * texel; _t.applyMatrix4(_m);
    this.sunTarget.position.copy(_t); this.sunTarget.updateMatrixWorld();
    this.sun.position.copy(_t).add(this._sunOffset); this.sun.updateMatrixWorld();
  }

  setViews(views) {
    this.views = views;
    this.grade.uniforms.uSingle.value = views.length === 1 ? 1 : 0;
    // We reuse the scene. Its last draw list otherwise keeps the detached track and its buffers
    // reachable all the way through the next track's build and texture uploads.
    if (!views.length) this.renderer.renderLists.dispose();
  }

  /** Send the textures under `root` to the graphics card, with a pause after every few. Each is copied on its way there, and
      a page gets such copies back only between its tasks: a track's sheets all at once held over half a gigabyte more than
      they take, which is how an iPhone came to end the page as a race began. Stops when `gone()` says the scene has. */
  async sendTextures(root, gone = () => false) {
    const r = this.renderer, pictures = new Map();   // Source -> the textures that show it
    for (const t of sceneTextures(root)) if (!t.isRenderTargetTexture) { const list = pictures.get(t.source); if (list) list.push(t); else pictures.set(t.source, [t]); }
    let pixels = 0;
    for (const texs of pictures.values()) {
      if ((pixels += sendAndLetGo(r, texs)) < STEP_PIXELS) continue;
      pixels = 0; r.getContext().flush();
      globalThis.BKBoot?.progress?.();
      await breath(16);
      if (gone()) return;
    }
  }

  /** On the title, race load and recovery paths, let the driver finish linking before drawing. Then send
      the meshes in groups. A single offscreen pixel still used to upload the whole track (about 80 MB on
      Capitol Hill) and wait on all its shaders in one task. Never leave temporary scene changes across a yield.
      `live`: a menu is in front of it, so a tap may need the graphics card at any moment. */
  async warmScene(root, gone, live = false) {
    const r = this.renderer;
    if (!this.views.length || gone()) return;
    const parallel = r.extensions.has('KHR_parallel_shader_compile');
    const meshes = [];
    this.scene.traverse(o => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) meshes.push(o); });
    const seen = new Set();
    const batches = [];
    let start = 0, bytes = 0;
    for (let i = 0; i < meshes.length; i++) {
      const g = meshes[i].geometry;
      if (g && !seen.has(g)) {
        seen.add(g);
        for (const a of [...Object.values(g.attributes), g.index]) bytes += a?.array?.byteLength || 0;
      }
      if (bytes < STEP_BYTES && i + 1 - start < (live ? LIVE_MESHES : STEP_MESHES) && i + 1 < meshes.length) continue;
      const batch = meshes.slice(start, i + 1);
      batches.push(batch);
      start = i + 1; bytes = 0;
    }
    // Give the compiler work while textures travel. The first draw still waits for both, so it
    // never tries to upload an entire track itself. Keep submitting groups even on a cold cache.
    const compile = async () => {
      if (!parallel) return;
      const pending = [], { programs } = r.info;
      let since = performance.now();
      // A phone finishes shaders in the order they were sent, and the first question about a new one waits for all of
      // those: with the whole demo sent at once, a tap that opened the racers stood still for up to nine seconds.
      for (const batch of live ? meshes.map(m => [m]) : batches) {
        if (gone()) return;
        const group = new THREE.Group(), had = programs.length;
        group.children = batch;   // use this batch with the scene's lights without reparenting the meshes
        const ready = this.ready(group);
        if (!live) { pending.push(ready); await breath(); continue; }
        for (let n = programs.length; n > had; n--) pending.push(ready);
        while (pending.length > FEW_SHADERS && !gone()) { await pending.shift(); since = performance.now(); }
        if (performance.now() - since > 8) { await breath(); since = performance.now(); }
      }
      await Promise.all(pending);
    };
    await Promise.all([this.sendTextures(root, gone), compile()]);
    for (const batch of batches) {
      if (gone()) return;
      this.prewarm(null, batch);
      // WebKit keeps what it was sent in a line, and the next question waits for all of it. Behind a menu, ask after
      // every few meshes: a tap then waits for those and not for the whole demo.
      if (live) r.getContext().getError(); else r.getContext().flush();
      globalThis.BKBoot?.progress?.();
      await breath();
    }
  }

  /**
   * Draw the whole scene once, off screen: every object, shown or hidden, in view or not, shadows included.
   * Afterwards every shader is compiled and every texture and mesh is on the graphics card. Left alone, each of
   * those waits for the first frame its object appears in and holds that frame up while it is made: a tenth of
   * a second or more for one new shader, the first time a player's machine meets it. Call it while the screen is
   * covered, after the scene is built. `only` limits the drawing to one object and its children, for a look the
   * scene takes on later. A batch limits the draw to specific meshes. Both use the scene's lights and fog.
   */
  prewarm(only = null, batch = null) {
    if (this.contextLost) return;
    const camera = this.views[0]?.camera; if (!camera) return;
    const r = this.renderer, rt = this.composer.readBuffer, undo = [], WARM = 31, layers = camera.layers.mask;
    this.scene.traverse(o => {
      if (!o.visible) { o.visible = true; undo.push(() => { o.visible = false; }); }
      if (o.frustumCulled) { o.frustumCulled = false; undo.push(() => { o.frustumCulled = true; }); }
      const g = o.geometry;
      // three.js works out bounds the first time it draws a thing and keeps them; here that is too early for anything placed later
      if (o.boundingSphere === null) undo.push(() => { o.boundingSphere = null; });
      if (g && g.boundingSphere === null) undo.push(() => { g.boundingSphere = null; });
      // an empty batch (particles before the first puff, a pickup row with none showing) would be skipped: lend it something to draw
      if (g && g.drawRange.count === 0) { g.setDrawRange(0, 3); undo.push(() => g.setDrawRange(0, 0)); }
      if (o.isInstancedMesh && o.count === 0) { o.count = 1; undo.push(() => { o.count = 0; }); }
      /* three.js draws every shadow with one shared material and works out its shader again whenever the kind of
         thing changes (a skinned kart, then a plain mesh, then an instanced row): twenty times a frame, and which
         shaders that makes depends on the order things happen to be drawn in. Give each kind its own material,
         so each has one shader for good. A material that cuts holes with a texture keeps three.js's own handling. */
      if (o.castShadow && (o.isInstancedMesh || o.isSkinnedMesh) && o.customDepthMaterial === undefined && !cutsHoles(o.material))
        o.customDepthMaterial = o.isSkinnedMesh ? SHADOW.skinned : o.instanceColor ? SHADOW.tinted : SHADOW.instanced;
    });
    if (only || batch) {
      const include = o => { o.layers.enable(WARM); undo.push(() => o.layers.disable(WARM)); };
      include(this.sun); include(this.hemi);
      if (batch) batch.forEach(include); else only.traverse(include);
      camera.layers.set(WARM);
    }
    // The race is drawn into this buffer, and a shader is compiled for where it draws. One pixel is enough.
    rt.viewport.set(0, 0, 1, 1); rt.scissor.set(0, 0, 1, 1); rt.scissorTest = true;
    try {
      r.setRenderTarget(rt);
      this.scene.updateMatrixWorld();
      if (!batch) r.compile(only || this.scene, camera, this.scene);
      r.render(this.scene, camera);
    } finally {
      r.setRenderTarget(null);
      rt.scissorTest = false; rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height);
      camera.layers.mask = layers;
      for (const f of undo) f();
    }
  }

  /**
   * Get an object's shaders compiled in the background, without holding a frame up: resolves when it can be shown.
   * For something added to a scene the player is already looking at (a kart arriving on the showroom turntable).
   * Add it hidden, and show it when this resolves.
   */
  ready(object) {
    const camera = this.views[0]?.camera; if (!camera) return Promise.resolve();
    this.renderer.setRenderTarget(this.composer.readBuffer);   // a shader is compiled for where it draws
    try { return this.renderer.compileAsync(object, camera, this.scene).catch(() => {}); }
    finally { this.renderer.setRenderTarget(null); }
  }

  /** Keep the menu background until the first complete frame, even through a second context loss. */
  preview(url, portrait) {
    this.cover?.parentElement.remove();
    const picture = document.createElement('picture'), image = new Image();
    if (portrait) {
      const source = document.createElement('source');
      source.media = '(orientation: portrait)';
      source.srcset = portrait;
      picture.append(source);
    }
    picture.className = 'track-preview';
    picture.append(image);
    image.alt = ''; image.src = url;
    this.canvas.after(picture);
    return this.cover = image;
  }

  /** A frame of a picture that is not moving (a paused race). The canvas keeps what it last showed, so drawing the
      same thing again only warms the phone. Draw a few frames as it comes to rest, a few more whenever something
      cleared or changed the canvas (a resize, another quality tier, a graphics context handed back), and otherwise
      four times a second, in case a picture that was still loading has arrived. */
  still() {
    if (this.fitStage()) this.resizePending = true;
    const now = performance.now();
    if (!this.resizePending && this._stillDrawn >= 3 && now - this._stillAt < 250) return;
    const drawn = this.resizePending ? 0 : this._stillDrawn;
    this.render(0);
    this._stillDrawn = drawn + 1; this._stillAt = now;
  }

  render(dt, frameTime = dt) {
    if (this.contextLost || this.restoring) return;
    const meter = this.meter, began = meter && performance.now();
    this._stillDrawn = 0;
    if (this.fitStage() || this.resizePending) {
      this.resizePending = false;
      this.resize();
    }
    this.time += dt;
    if (this.sky) this.sky.update(this.time);
    const u = this.grade.uniforms, p = this.post;
    u.uBlur.value = this.views.length === 1 ? p.blur : 0; u.uFlash.value = p.flash; u.uFlashColor.value.copy(p.flashColor);
    u.uLines.value = this.views.length === 1 ? p.lines : 0; u.uEdge.value = this.views.length === 1 ? p.edge : 0; u.uEdgeColor.value.copy(p.edgeColor); u.uTime.value = this.time; u.uAspect.value = this.canvas.width / Math.max(1, this.canvas.height);
    u.uVignette.value = p.vignette; u.uSat.value = p.sat; u.uContrast.value = p.contrast;
    this.renderer.info.reset();
    drain(this.renderer);
    this.scene.updateMatrixWorld();
    const c = this.composer; c.readBuffer = c.renderTarget2; c.writeBuffer = c.renderTarget1;   // see _flatWriteBuffer
    c.render(dt);
    if (this.cover && !this.renderer.getContext().isContextLost()) {
      const image = this.cover, picture = image.parentElement;
      this.cover = null;
      // A new context loss gets a fresh cover. This fade can only remove its own image.
      if (image.naturalWidth && this.stage.querySelector('.screen-main, .screen-title') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const fade = image.animate({ opacity: [1, 0] }, { duration: 480, easing: 'ease-out', fill: 'forwards' });
        fade.onfinish = fade.oncancel = () => picture.remove();
      } else picture.remove();
    }
    this._autoScale(frameTime);
    if (meter) meter.draw = Math.max(meter.draw, performance.now() - began);
  }

  /** Dynamic resolution: trade pixels for frame rate when the GPU is struggling. */
  /** How often this screen hands out frames when nothing holds them up: the gap in ms, measured while the game
      loads (index.html), or 0 if that is not known. An iPhone in Low Power Mode, a 30 Hz screen, and some embedded
      browsers hand out 30 a second however light the work, and _autoScale must not take that for a slow card. */
  beat(ms) { this._beat = ms >= 20 && ms <= 120 ? ms : 0; this._early = 0; if (this._beat) this._vsync = this._beat; }   // 50 a second or better needs no allowance

  /** The page's own work this frame, in ms, from the top of the frame callback to its end (App.run). */
  worked(ms) { this._work += (Math.min(ms, 50) - this._work) * 0.05; }

  _autoScale(dt) {
    if (this.fixedScale || dt <= 0) return;
    // One long frame (a tab coming back, a stall in the browser) says nothing about the GPU, so it counts for no more than a 20 fps frame would.
    const ms = Math.min(dt * 1000, 50);
    this._jitter += (Math.abs(ms - this._ft) - this._jitter) * 0.05;
    this._ft += (ms - this._ft) * 0.05;
    // the display's own frame interval (16.7 ms at 60 Hz, 8.3 at 120): the fastest recent frame, drifting up slowly so a hitch is forgotten
    this._vsync = Math.max(6, Math.min(ms, this._vsync + 0.01));
    this._raisedAgo += dt;
    /* What counts as slow depends on the screen's own beat. Held to 30 frames a second, a frame every 33 ms is all
       there is: nothing to fix, where the usual lines (21 and 24 ms) would shrink the picture to its floor and step
       the quality down to Low. Frames that keep coming much sooner than the beat we believed in show the screen can
       do better (the mode was switched off, or the measurement was wrong): then the usual lines apply again. */
    if (this._beat) { if (ms < this._beat * 0.75) { if (++this._early >= 8) { this._beat = 0; this._scaleCooldown = 2; } } else this._early = Math.max(0, this._early - 0.25); }   // the pause lets the average frame time catch up with the faster frames before it is judged
    // On a TV, uneven frames show more than a softer picture does: there the picture gives way below 55 frames a second, not 47.
    // Nor does it give way as far: half the lines of a phone's picture are a blur on a big screen.
    const least = onTV() ? 0.7 : 0.55;
    const slow = Math.max(onTV() ? 18.2 : 21, this._beat * 1.26), struggling = Math.max(onTV() ? 20 : 24, this._beat * 1.44);
    this._scaleCooldown -= dt;
    if (this._scaleCooldown > 0) return;
    /* Whose time is it? When the page's own work (the simulation, and handing the frame's draw calls to the
       browser) is what makes a frame late, the graphics card is not the one behind, and a smaller picture buys
       nothing: the game only gets blurry. Then the picture keeps its size, or gets it back, and the next lever is
       the quality tier, which sheds draw calls. Half the frame time is the line because frames come in whole
       screen refreshes: work that just misses one refresh waits for the next, and is then just over half. */
    const ownWork = this._work > this._ft * 0.5;
    /* At the smallest picture, exactly as slow as it was at the full one a few seconds ago, and steady as a clock:
       the picture was never the reason. This is a screen that began handing out fewer frames mid-session (Low Power
       Mode switched on during a race), which the measurement at boot could not see. Give the picture back and take
       this pace as the screen's beat, before any quality is given up for it. */
    if (!ownWork && this.scale <= least + 0.01 && this._fullFt && this.time - this._fullAt < 30 && this._ft >= 20 && this._ft <= 36 && this._ft > this._fullFt * 0.94 && this._jitter < 2) {   // 20 to 36 ms: 50 down to 30 frames a second, the paces a screen is held to
      this._beat = this._vsync = this._ft; this._early = 0; this._fullFt = 0; this._slowT = 0;
      this.scale = 1; this.resizePending = true; this._scaleCooldown = 4;
      return;
    }
    // Out of room and still slow: tell the app, which steps down a quality tier when quality is automatic. Out of room
    // is the smallest picture when the card is behind, and the full one when the page is (a shrunk one is given back first).
    if (this._ft > struggling && (ownWork ? this.scale >= 1 : this.scale <= least + 0.01)) { this._slowT = (this._slowT || 0) + 1; if (this._slowT >= 3) { this._slowT = 0; this._scaleCooldown = 6; this.onStruggle?.(); return; } this._scaleCooldown = 1.5; return; }
    this._slowT = 0;
    // a 60 Hz screen never shows a frame faster than 16.7 ms, so "fast enough" means keeping up with the display, not beating 14.5 ms
    const keepingUp = Math.max(14.5, this._vsync * 1.08);
    if (this._ft > slow && this.scale > least && !ownWork) {
      // dropping straight back after a step up means that size is too much for now: wait longer before trying it again
      if (this._raisedAgo < 6) this._bounces = Math.min(this._bounces + 1, 3);
      if (this.scale >= 1) { this._fullFt = this._ft; this._fullAt = this.time; }
      this.scale = clamp(this.scale - 0.12, least, 1); this._scaleCooldown = 2.5; this.resizePending = true;
    } else if ((this._ft < keepingUp || ownWork) && this.scale < 1) {
      this.scale = clamp(this.scale + 0.08, least, 1); this._scaleCooldown = 4 * 2 ** this._bounces; this._raisedAgo = 0; this.resizePending = true;
      if (this._bounces && this._ft < keepingUp * 0.9) this._bounces--;
    }
  }
}

const SHADOW = { skinned: new THREE.MeshDepthMaterial(), instanced: new THREE.MeshDepthMaterial(), tinted: new THREE.MeshDepthMaterial() };
const cutsHoles = m => Array.isArray(m) || !m || m.alphaToCoverage || (m.alphaTest > 0 && (m.map || m.alphaMap)) || (m.displacementMap && m.displacementScale !== 0);
const _shift = new THREE.Color();
const _t = new THREE.Vector3(), _z = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4();
export { SKY_PRESETS };
