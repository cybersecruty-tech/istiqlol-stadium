import * as THREE from 'three';
import { glowTexture } from './stadium.js';

const MAX = 4000;
const PALETTE = ['#2fe07a', '#ffffff', '#f5c518', '#7cf0ff', '#19b85c'].map((c) => new THREE.Color(c));

export class Fireworks {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.base = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.max = new Float32Array(MAX);
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('color', this.colAttr);
    const mat = new THREE.PointsMaterial({
      size: 3.4,
      map: glowTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.cursor = 0;
    this.active = false;
    this.timer = 0.4;
    this.alive = 0;
  }

  burst(cx, cy, cz, color) {
    const n = 150;
    for (let k = 0; k < n; k++) {
      const i = this.cursor++ % MAX;
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const sp = 15 + Math.random() * 9;
      this.vel[i * 3] = r * Math.cos(a) * sp;
      this.vel[i * 3 + 1] = u * sp;
      this.vel[i * 3 + 2] = r * Math.sin(a) * sp;
      this.pos[i * 3] = cx;
      this.pos[i * 3 + 1] = cy;
      this.pos[i * 3 + 2] = cz;
      const c = Math.random() < 0.15 ? PALETTE[1] : color;
      this.base[i * 3] = c.r;
      this.base[i * 3 + 1] = c.g;
      this.base[i * 3 + 2] = c.b;
      this.life[i] = this.max[i] = 1.3 + Math.random() * 0.9;
    }
  }

  update(dt) {
    if (this.active) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = 0.3 + Math.random() * 0.55;
        const c = PALETTE[Math.floor(Math.random() * PALETTE.length)];
        this.burst((Math.random() - 0.5) * 170, 70 + Math.random() * 55, (Math.random() - 0.5) * 220, c);
      }
    }
    let alive = 0;
    const drag = 1 - 1.3 * dt;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.col[j] = this.col[j + 1] = this.col[j + 2] = 0;
        continue;
      }
      alive++;
      this.vel[j] *= drag;
      this.vel[j + 1] = this.vel[j + 1] * drag - 5.5 * dt;
      this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.max[i];
      const fl = f * f * (0.75 + Math.random() * 0.5);
      this.col[j] = this.base[j] * fl;
      this.col[j + 1] = this.base[j + 1] * fl;
      this.col[j + 2] = this.base[j + 2] * fl;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    if (alive || this.active) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }
  }
}
