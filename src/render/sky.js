/* Sky dome with gradient, sun, and drifting stylised clouds; also bakes the
   environment map that gives karts their glossy toy-plastic reflections. */
import * as THREE from 'three';

export const SKY_PRESETS = {
  day: {
    zenith: 0x1668e0, horizon: 0x8fd3ff, ground: 0xb9e4ff, sun: 0xfff3d6, sunDir: [0.5, 0.62, 0.38],
    cloud: 0xffffff, cloudShade: 0xa9c4ea, cloudCover: 0.44, cloudScale: 1.0, stars: 0,
    fog: 0xa6dcff, fogNear: 260, fogFar: 1300, sunLight: 0xfff0d2, sunIntensity: 3.3, hemiSky: 0xbfe0ff, hemiGround: 0x7d9a5c, hemiIntensity: 0.95, exposure: 1.0, envIntensity: 0.75,
  },
  golden: {
    zenith: 0x3b6fd6, horizon: 0xffc98f, ground: 0xffe0b8, sun: 0xffd9a0, sunDir: [0.62, 0.36, 0.5],
    cloud: 0xfff0dc, cloudShade: 0xe59a86, cloudCover: 0.5, cloudScale: 1.1, stars: 0,
    fog: 0xffd9b0, fogNear: 120, fogFar: 820, sunLight: 0xffd6a3, sunIntensity: 3.4, hemiSky: 0xbfd6ff, hemiGround: 0xa9825a, hemiIntensity: 1.1, exposure: 1.0,
  },
  dusk: {
    zenith: 0x1b1f5c, horizon: 0xff7e6b, ground: 0xffb199, sun: 0xffb37a, sunDir: [-0.6, 0.2, 0.5],
    cloud: 0xffc2b0, cloudShade: 0x6a4a8a, cloudCover: 0.42, cloudScale: 1.2, stars: 0.35,
    fog: 0xd9838a, fogNear: 100, fogFar: 760, sunLight: 0xffb58a, sunIntensity: 2.8, hemiSky: 0x8f8fe0, hemiGround: 0x7a5a6a, hemiIntensity: 1.1, exposure: 1.05,
  },
  night: {
    zenith: 0x05071c, horizon: 0x2a2f7a, ground: 0x1a1c44, sun: 0xcfd8ff, sunDir: [0.3, 0.6, -0.5],
    cloud: 0x3a3f8a, cloudShade: 0x14173a, cloudCover: 0.3, cloudScale: 1.3, stars: 1,
    fog: 0x1c1f55, fogNear: 90, fogFar: 700, sunLight: 0xaab8ff, sunIntensity: 1.5, hemiSky: 0x5a66d6, hemiGround: 0x2a2440, hemiIntensity: 1.3, exposure: 1.1,
  },
  mars: {
    zenith: 0x9a5a3c, horizon: 0xf2b98a, ground: 0xf7cfa3, sun: 0xfff0e0, sunDir: [0.5, 0.5, 0.4],
    cloud: 0xf7d2b0, cloudShade: 0xc98a66, cloudCover: 0.25, cloudScale: 1.6, stars: 0.1,
    fog: 0xeaa87c, fogNear: 110, fogFar: 780, sunLight: 0xffe2c4, sunIntensity: 3.0, hemiSky: 0xffc9a0, hemiGround: 0x9a5236, hemiIntensity: 1.2, exposure: 1.0,
  },
  studio: {
    zenith: 0x0a0e2a, horizon: 0x2a3a8f, ground: 0x151a48, sun: 0xffffff, sunDir: [0.35, 0.75, 0.6],
    cloud: 0x2a3a8f, cloudShade: 0x151a48, cloudCover: 0.0, cloudScale: 1, stars: 0.5,
    fog: 0x1a2260, fogNear: 40, fogFar: 260, sunLight: 0xfff4e6, sunIntensity: 3.6, hemiSky: 0x9fb4ff, hemiGround: 0x4a3a7a, hemiIntensity: 1.5, exposure: 1.05, envIntensity: 1.1,
  },
  space: {
    zenith: 0x02030c, horizon: 0x1a0f4a, ground: 0x0a0624, sun: 0xffffff, sunDir: [0.4, 0.55, 0.4],
    cloud: 0x4a2f9a, cloudShade: 0x1a0f4a, cloudCover: 0.22, cloudScale: 2.2, stars: 1,
    fog: 0x0c0830, fogNear: 200, fogFar: 1400, sunLight: 0xdfe6ff, sunIntensity: 2.2, hemiSky: 0x7a66ff, hemiGround: 0xff5cc8, hemiIntensity: 1.2, exposure: 1.1,
  },
};

const skyVert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    // rotate with the camera but never translate: the sky is always centred on whoever is looking,
    // which also keeps it correct when several split-screen views render in one frame
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = p.xyww;
  }`;

const skyFrag = /* glsl */`
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uZenith, uHorizon, uGround, uSun, uSunDir, uCloud, uCloudShade;
  uniform float uTime, uCover, uScale, uStars, uCloudsOn, uGain;
  uniform vec3 uClear;
  uniform sampler2D uPano; uniform float uPanoOn, uPanoTop, uPanoBottom, uPanoRot; uniform vec3 uPanoTint;
  uniform sampler2D uDomeFrame, uDomePano; uniform float uDomeOn, uDomeWhite; uniform vec4 uDomeRect; uniform vec2 uDomeEl, uDomeTan;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    // gradient: ground haze -> horizon -> zenith
    vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 1.0, max(h, 0.0)), 0.55));
    col = mix(col, uGround, smoothstep(0.0, 0.25, -h));
    // a painted sky for the whole dome (see cloudcard.js): a panorama all the way round, and a sharper patch where a reference view looks
    if (uDomeOn > 0.5) {
      float daz = atan(d.z, d.x), del = asin(clamp(h, -1.0, 1.0));
      col = texture2D(uDomePano, vec2(daz / 6.28318530718 + 0.5, clamp((del - uDomeEl.x) / (uDomeEl.y - uDomeEl.x), 0.004, 0.996))).rgb;
      if (d.x > 0.2) {
        vec2 dp = vec2(960.0 + (d.z / d.x) / (2.0 * uDomeTan.x) * 1920.0, 540.0 - (d.y / d.x) / (2.0 * uDomeTan.y) * 1080.0);
        float inside = min(min(dp.x - uDomeRect.x, uDomeRect.z - dp.x), min(dp.y - uDomeRect.y, uDomeRect.w - dp.y));
        float w = smoothstep(8.0, 150.0, inside) * smoothstep(0.2, 0.36, d.x);
        if (w > 0.0) col = mix(col, texture2D(uDomeFrame, vec2((dp.x - uDomeRect.x) / (uDomeRect.z - uDomeRect.x), (uDomeRect.w - dp.y) / (uDomeRect.w - uDomeRect.y))).rgb, w);
      }
      col *= uDomeWhite;
    }
    // sun disc and glow
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSun * (pow(sd, 350.0) * 3.0 + pow(sd, 24.0) * 0.22 + pow(sd, 4.0) * 0.08);
    // stars
    if (uStars > 0.0 && h > 0.0) {
      vec2 sp = d.xz / (0.35 + h) * 90.0;
      float st = step(0.9965, hash(floor(sp))) * (0.5 + 0.5 * sin(uTime * 2.0 + hash(floor(sp) + 3.0) * 30.0));
      col += vec3(st) * uStars * smoothstep(0.02, 0.3, h);
    }
    // clouds: projected onto a plane above the viewer, puffy thresholded noise with a lit top
    if (uCloudsOn > 0.5 && uDomeOn < 0.5 && h > 0.015) {
      vec2 cp = d.xz / (h + 0.12) * 1.15 * uScale + vec2(uTime * 0.006, uTime * 0.002);
      float n = fbm(cp);
      float n2 = fbm(cp + vec2(0.06, 0.04) * normalize(uSunDir.xz + 0.001));
      float edge = 1.0 - uCover;
      float m = smoothstep(edge, edge + 0.09, n);
      float lit = clamp((n - n2) * 9.0 + 0.62, 0.0, 1.0);
      vec3 cc = mix(uCloudShade, uCloud, lit);
      cc += uSun * pow(sd, 6.0) * 0.25;
      float fade = smoothstep(0.015, 0.16, h);
      // an optional wedge of compass directions kept clear, for a track that hangs its own clouds there
      if (uClear.z > -1.5) m *= 1.0 - smoothstep(uClear.z - 0.14, uClear.z + 0.06, dot(normalize(d.xz + 1e-5), uClear.xy));
      col = mix(col, cc, m * fade * 0.96);
    }
    // optional painted panorama around the horizon (transparent above its own skyline)
    if (uPanoOn > 0.5) {
      float el = asin(clamp(h, -1.0, 1.0));
      float v = (el - uPanoBottom) / (uPanoTop - uPanoBottom);
      if (v > 0.0 && v < 1.0) {
        // Mirror landscapes at the seam. Lettered panoramas already tile
        // seamlessly and must always read left to right in texture space.
        float u = fract(atan(d.x, d.z) / 6.28318530718 + uPanoRot);
        u = uPanoOn > 1.5 ? fract(-u * uPanoOn) : (u > 0.5 ? (1.0 - u) * 2.0 : u * 2.0);
        vec4 p = texture2D(uPano, vec2(u, v));
        // an optional tint for the painted horizon's greens only (its blue mountains and its roofs keep their color)
        vec3 pt = mix(p.rgb, p.rgb * uPanoTint, clamp((p.g - max(p.r, p.b)) * 4.0, 0.0, 1.0));
        vec3 pc = mix(pt, uHorizon, 0.16);
        float keep = uClear.z > -1.5 ? 1.0 - smoothstep(uClear.z - 0.42, uClear.z + 0.1, dot(normalize(d.xz + 1e-5), uClear.xy)) : 1.0;   // the cleared wedge shows no painted horizon either
        col = mix(col, pc, p.a * smoothstep(0.0, 0.03, v) * keep);
      }
    }
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

export class Sky {
  constructor(preset = 'day', overrides = {}) {
    this.p = { ...SKY_PRESETS[typeof preset === 'string' ? preset : 'day'], ...(typeof preset === 'object' ? preset : {}), ...overrides };
    const p = this.p;
    this.uniforms = {
      uZenith: { value: new THREE.Color(p.zenith) }, uHorizon: { value: new THREE.Color(p.horizon) }, uGround: { value: new THREE.Color(p.ground) },
      uSun: { value: new THREE.Color(p.sun) }, uSunDir: { value: new THREE.Vector3(...p.sunDir).normalize() },
      uCloud: { value: new THREE.Color(p.cloud) }, uCloudShade: { value: new THREE.Color(p.cloudShade) },
      uTime: { value: 0 }, uGain: { value: 1 }, uCover: { value: p.cloudCover }, uScale: { value: p.cloudScale }, uStars: { value: p.stars }, uCloudsOn: { value: 1 },
      // clearSky: [compass bearing of the middle of the wedge (0 = +z, 90 = +x), half-width], in degrees; z = -2 means none
      uClear: { value: p.clearSky ? new THREE.Vector3(Math.sin(p.clearSky[0] * Math.PI / 180), Math.cos(p.clearSky[0] * Math.PI / 180), Math.cos(p.clearSky[1] * Math.PI / 180)) : new THREE.Vector3(1, 0, -2) },
      uDomeFrame: { value: null }, uDomePano: { value: null }, uDomeOn: { value: 0 }, uDomeWhite: { value: 1 }, uDomeRect: { value: new THREE.Vector4() }, uDomeEl: { value: new THREE.Vector2(0, 1) }, uDomeTan: { value: new THREE.Vector2(1, 1) },
      uPano: { value: null }, uPanoTint: { value: new THREE.Vector3(1, 1, 1) }, uPanoOn: { value: 0 }, uPanoTop: { value: 0.6 }, uPanoBottom: { value: -0.12 }, uPanoRot: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: true });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1000; this.mesh.name = 'sky';
    this.sunDir = this.uniforms.uSunDir.value;
  }
  /** top/bottom: elevation in degrees covered by the image. rot: turns (0..1) to spin it around. */
  setPanorama(tex, { top = 28, bottom = -8, rot = 0, tint = null } = {}) {
    if (tint) this.uniforms.uPanoTint.value.set(...tint);
    (this.horizons ||= []).push(tex);   // freed with the sky, whichever horizon is showing then
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4;
    this.uniforms.uPano.value = tex; this.uniforms.uPanoOn.value = tex.userData.panoramaRepeats || 1; this.uniforms.uPanoTop.value = top * Math.PI / 180; this.uniforms.uPanoBottom.value = bottom * Math.PI / 180; this.uniforms.uPanoRot.value = rot;
  }
  /** Show a painted sky over the whole dome in place of the gradient and the procedural clouds (see showWallpaperSky in cloudcard.js). */
  setDome(dome) {
    const u = this.uniforms; u.uDomeFrame.value = dome.frame; u.uDomePano.value = dome.pano; u.uDomeRect.value.set(...dome.frameRect); u.uDomeEl.value.set(...dome.el); u.uDomeTan.value.set(...dome.tan); u.uDomeWhite.value = dome.white; u.uDomeOn.value = 1;
  }
  update(time) { this.uniforms.uTime.value = time; }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    for (const tex of this.horizons || []) tex.dispose();
    for (const u of Object.values(this.uniforms)) if (u.value?.isTexture && !u.value.isRenderTargetTexture) u.value.dispose();
  }
  /** Bake a blurred environment map from this sky for image-based lighting. Returns its render target: dispose that, not its texture. */
  bakeEnvironment(renderer) {
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(this.mesh.geometry, this.mesh.material);
    m.scale.setScalar(50); scene.add(m);
    // one generator for the life of the renderer: a new one compiles its three shaders again, and weather that
    // shifts over a race re-bakes mid-race
    let pmrem = _pmrem.get(renderer); if (!pmrem) _pmrem.set(renderer, pmrem = new THREE.PMREMGenerator(renderer));
    return pmrem.fromScene(scene, 0.035, 0.1, 200);
  }
}
const _pmrem = new WeakMap();
const _v = new THREE.Vector3();
