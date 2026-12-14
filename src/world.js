import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (k) => k * k * (3 - 2 * k);

const DAY = {
  skyTop: new THREE.Color('#3f93e0'),
  skyBottom: new THREE.Color('#e2eef6'),
  fog: new THREE.Color('#e1e9ee'),
  hemiSky: new THREE.Color('#ffffff'),
  hemiGround: new THREE.Color('#cdbfa4'),
  hemi: 1.35,
  sun: new THREE.Color('#fff1dc'),
  sunI: 2.6,
  exposure: 1.0,
};
const NIGHT = {
  skyTop: new THREE.Color('#010309'),
  skyBottom: new THREE.Color('#13203b'),
  fog: new THREE.Color('#0a1120'),
  hemiSky: new THREE.Color('#3b4f80'),
  hemiGround: new THREE.Color('#06080d'),
  hemi: 0.5,
  sun: new THREE.Color('#a9bcff'),
  sunI: 0.45,
  exposure: 1.2,
};

export class World {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 6000);
    this.camera.position.set(260, 120, 160);
    this.target = new THREE.Vector3();
    this.fovTarget = 42;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enabled = false;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xcdbfa4, 1.3);
    this.scene.add(this.hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 2.6));
    sun.position.set(-170, 260, 150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -200;
    sc.right = 200;
    sc.top = 200;
    sc.bottom = -200;
    sc.near = 50;
    sc.far = 900;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.5;
    this.scene.add(sun, sun.target);

    this.scene.fog = new THREE.Fog(DAY.fog.clone(), 700, 2000);
    this._buildSky();

    this.night = { k: 0, target: 0 };
    this.nightHooks = [];
    this.frameHooks = [];
    this.tween = null;
    this.paused = false;
    this.clock = new THREE.Clock();
    this._tmp = new THREE.Color();

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.applyNight();
    r.setAnimationLoop(() => this._frame());
  }

  _buildSky() {
    this.skyU = { top: { value: DAY.skyTop.clone() }, bottom: { value: DAY.skyBottom.clone() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 bottom;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 1.7 + 0.06, 0.0, 1.0);
          gl_FragColor = vec4(mix(bottom, top, pow(h, 0.75)), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    const n = 1600;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(Math.random() * 0.95);
      pos[i * 3] = Math.sin(v) * Math.cos(u) * 3500;
      pos[i * 3 + 1] = Math.cos(v) * 3500;
      pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * 3500;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.stars = new THREE.Points(g, this.starMat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  get isNight() {
    return this.night.target === 1;
  }

  setNight(on, instant = false) {
    this.night.target = on ? 1 : 0;
    if (instant) {
      this.night.k = this.night.target;
      this.applyNight();
    }
  }

  applyNight() {
    const k = smooth(this.night.k);
    const L = (key) => this._tmp.copy(DAY[key]).lerp(NIGHT[key], k);
    const N = (key) => DAY[key] + (NIGHT[key] - DAY[key]) * k;
    this.skyU.top.value.copy(L('skyTop'));
    this.skyU.bottom.value.copy(L('skyBottom'));
    this.scene.fog.color.copy(L('fog'));
    this.hemi.color.copy(L('hemiSky'));
    this.hemi.groundColor.copy(L('hemiGround'));
    this.hemi.intensity = N('hemi');
    this.sun.color.copy(L('sun'));
    this.sun.intensity = N('sunI');
    this.renderer.toneMappingExposure = N('exposure');
    this.starMat.opacity = k * 0.9;
    for (const h of this.nightHooks) h(k);
  }

  look(target) {
    this.target.copy(target);
    this.controls.target.copy(target);
    this.camera.lookAt(target);
  }

  /** Smooth camera flight. Resolves true when finished, false if interrupted by another flight. */
  flyTo(pos, target, { dur = 1.8, lift = 0 } = {}) {
    if (this.tween) this.tween.res(false);
    this.controls.enabled = false;
    return new Promise((res) => {
      this.tween = {
        t: 0,
        dur,
        lift,
        p0: this.camera.position.clone(),
        p1: pos.clone(),
        q0: this.target.clone(),
        q1: target.clone(),
        res,
      };
    });
  }

  stopTween() {
    if (this.tween) this.tween.res(false);
    this.tween = null;
  }

  tanHalf() {
    const v = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return { v, h: v * this.camera.aspect };
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.paused) return;
    const tw = this.tween;
    if (tw) {
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = ease(tw.t);
      this.camera.position.lerpVectors(tw.p0, tw.p1, e);
      this.camera.position.y += Math.sin(Math.PI * e) * tw.lift;
      this.target.lerpVectors(tw.q0, tw.q1, e);
      this.camera.lookAt(this.target);
      if (tw.t >= 1) {
        this.tween = null;
        this.controls.target.copy(this.target);
        tw.res(true);
      }
    }
    const n = this.night;
    if (n.k !== n.target) {
      const s = dt / 1.6;
      n.k = n.target > n.k ? Math.min(n.target, n.k + s) : Math.max(n.target, n.k - s);
      this.applyNight();
    }
    if (this.controls.enabled && !this.tween) {
      this.controls.update();
      this.target.copy(this.controls.target);
    }
    if (Math.abs(this.camera.fov - this.fovTarget) > 0.01) {
      this.camera.fov += (this.fovTarget - this.camera.fov) * Math.min(1, dt * 3);
      this.camera.updateProjectionMatrix();
    }
    for (const h of this.frameHooks) h(dt);
    this.sky.position.copy(this.camera.position);
    this.stars.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }
}
