/**
 * Life in the air: sand kicked up by footsteps, water droplets, sunlit pollen and a
 * small flock of seabirds turning over the headland.
 */
import * as THREE from 'three';
import type { Heightfield } from '../world/heightfield';

const MAX = 520;

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
  r: number;
  g: number;
  b: number;
  a: number;
}

export class AmbientFX {
  readonly group = new THREE.Group();
  private points: THREE.Points;
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private particles: Particle[] = [];
  private cursor = 0;
  private material: THREE.ShaderMaterial;
  private geometry: THREE.BufferGeometry;
  private motes: FloatingMotes;
  private birds: Seabirds;

  constructor(
    private heightfield: Heightfield,
    private camera: THREE.Camera,
  ) {
    this.group.name = 'fx';

    this.positions = new Float32Array(MAX * 3);
    this.colors = new Float32Array(MAX * 3);
    this.sizes = new Float32Array(MAX);
    this.alphas = new Float32Array(MAX);

    for (let i = 0; i < MAX; i++) {
      this.particles.push({
        x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, size: 1, gravity: 0, drag: 0.9,
        r: 1, g: 1, b: 1, a: 0,
      });
      this.positions[i * 3 + 1] = -999;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: makeSprite() } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // A particle drifting past the lens must never fill the screen: without
          // this clamp a footstep mote becomes a two-metre slab of colour.
          gl_PointSize = clamp(aSize * (320.0 / max(-mv.z, 0.1)), 1.0, 26.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.group.add(this.points);

    this.motes = new FloatingMotes();
    this.group.add(this.motes.group);

    this.birds = new Seabirds();
    this.group.add(this.birds.group);
  }

  footstep(x: number, y: number, z: number, kind: 'sand' | 'grass' | 'water'): void {
    if (kind === 'water') {
      for (let i = 0; i < 10; i++) {
        this.emit({
          x: x + (Math.random() - 0.5) * 0.28,
          y: y + 0.03,
          z: z + (Math.random() - 0.5) * 0.28,
          vx: (Math.random() - 0.5) * 1.6,
          vy: 1.2 + Math.random() * 1.9,
          vz: (Math.random() - 0.5) * 1.6,
          life: 0.5 + Math.random() * 0.35,
          size: 0.5 + Math.random() * 0.7,
          gravity: 7.5,
          drag: 0.9,
          color: [1, 1, 1],
          alpha: 0.75,
        });
      }
      return;
    }
    const sandy = kind === 'sand';
    for (let i = 0; i < 6; i++) {
      this.emit({
        x: x + (Math.random() - 0.5) * 0.3,
        y: y + 0.04,
        z: z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 0.25 + Math.random() * 0.5,
        vz: (Math.random() - 0.5) * 0.7,
        life: 0.6 + Math.random() * 0.5,
        size: 0.55 + Math.random() * 0.8,
        gravity: 0.7,
        drag: 1.6,
        color: sandy ? [0.95, 0.87, 0.72] : [0.62, 0.72, 0.44],
        alpha: sandy ? 0.5 : 0.4,
      });
    }
  }

  /** A bigger splash for jumps into water. */
  splash(x: number, y: number, z: number, strength = 1): void {
    for (let i = 0; i < Math.round(26 * strength); i++) {
      this.emit({
        x, y: y + 0.05, z,
        vx: (Math.random() - 0.5) * 3.4,
        vy: 1.5 + Math.random() * 3.2,
        vz: (Math.random() - 0.5) * 3.4,
        life: 0.55 + Math.random() * 0.5,
        size: 0.7 + Math.random() * 1.1,
        gravity: 8,
        drag: 0.6,
        color: [1, 1, 1],
        alpha: 0.85,
      });
    }
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    let needsUpdate = false;
    for (let i = 0; i < MAX; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.alphas[i] = 0;
        this.positions[i * 3 + 1] = -999;
        needsUpdate = true;
        continue;
      }
      p.vy -= p.gravity * dt;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const ground = this.heightfield.heightAt(p.x, p.z);
      if (p.y < ground) {
        p.y = ground;
        p.vy *= -0.15;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }

      const t = p.life / p.maxLife;
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.alphas[i] = Math.min(1, t * 2.2) * p.a;
      needsUpdate = true;
    }

    if (needsUpdate) {
      (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    }

    this.motes.update(dt, elapsed, playerPos);
    this.birds.update(dt, elapsed);
    void this.camera;
  }

  private emit(o: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    size: number;
    gravity: number;
    drag: number;
    color: [number, number, number];
    alpha: number;
  }): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    const p = this.particles[i];
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    p.vx = o.vx;
    p.vy = o.vy;
    p.vz = o.vz;
    p.life = o.life;
    p.maxLife = o.life;
    p.size = o.size;
    p.gravity = o.gravity;
    p.drag = o.drag;
    p.r = o.color[0];
    p.g = o.color[1];
    p.b = o.color[2];
    p.a = o.alpha;

    this.positions[i * 3] = o.x;
    this.positions[i * 3 + 1] = o.y;
    this.positions[i * 3 + 2] = o.z;
    this.colors[i * 3] = o.color[0];
    this.colors[i * 3 + 1] = o.color[1];
    this.colors[i * 3 + 2] = o.color[2];
    this.sizes[i] = o.size;
    this.alphas[i] = o.alpha;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.motes.dispose();
    this.birds.dispose();
  }
}

/* -------------------------------------------------------------------- motes */

class FloatingMotes {
  readonly group = new THREE.Group();
  private geometry: THREE.BufferGeometry;
  private material: THREE.PointsMaterial;
  private base: Float32Array;
  private phases: Float32Array;

  constructor() {
    const count = 420;
    const positions = new Float32Array(count * 3);
    this.base = new Float32Array(count * 3);
    this.phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 46;
      const y = Math.random() * 14 + 0.4;
      const z = (Math.random() - 0.5) * 46;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.base.set(positions.subarray(i * 3, i * 3 + 3), i * 3);
      this.phases[i] = Math.random() * Math.PI * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.material = new THREE.PointsMaterial({
      color: 0xfff0cf,
      size: 0.055,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      sizeAttenuation: true,
      blending: THREE.AdditiveBlending,
    });
    this.material.map = makeSprite();
    const points = new THREE.Points(this.geometry, this.material);
    points.frustumCulled = false;
    points.renderOrder = 5;
    this.group.add(points);
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3): void {
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const count = arr.length / 3;
    for (let i = 0; i < count; i++) {
      const ph = this.phases[i];
      const bx = this.base[i * 3];
      const by = this.base[i * 3 + 1];
      const bz = this.base[i * 3 + 2];
      arr[i * 3] = bx + Math.sin(elapsed * 0.35 + ph) * 1.3;
      arr[i * 3 + 1] = by + Math.sin(elapsed * 0.24 + ph * 1.7) * 0.7;
      arr[i * 3 + 2] = bz + Math.cos(elapsed * 0.31 + ph) * 1.3;
    }
    pos.needsUpdate = true;
    this.group.position.set(playerPos.x, 0, playerPos.z);
    void dt;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/* -------------------------------------------------------------------- birds */

class Seabirds {
  readonly group = new THREE.Group();
  private birds: Array<{
    pivot: THREE.Group;
    wingL: THREE.Mesh;
    wingR: THREE.Mesh;
    speed: number;
    radius: number;
    height: number;
    phase: number;
  }> = [];
  private material: THREE.MeshBasicMaterial;

  constructor() {
    this.material = new THREE.MeshBasicMaterial({
      color: 0xf7f4ea,
      side: THREE.DoubleSide,
      fog: false,
    });
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.1, 0.05, -0.22, 0.15, 0, 0.2], 3));
    wingGeo.computeVertexNormals();

    for (let i = 0; i < 5; i++) {
      const pivot = new THREE.Group();
      const wingL = new THREE.Mesh(wingGeo, this.material);
      const wingR = new THREE.Mesh(wingGeo, this.material);
      wingR.scale.x = -1;
      pivot.add(wingL, wingR);
      pivot.scale.setScalar(2.6 + Math.random());
      this.group.add(pivot);
      this.birds.push({
        pivot,
        wingL,
        wingR,
        speed: 0.055 + Math.random() * 0.05,
        radius: 46 + Math.random() * 80,
        height: 34 + Math.random() * 34,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  update(dt: number, elapsed: number): void {
    void dt;
    for (const b of this.birds) {
      const a = elapsed * b.speed + b.phase;
      const cx = -60 + Math.cos(a) * b.radius;
      const cz = 60 + Math.sin(a) * b.radius;
      b.pivot.position.set(cx, b.height + Math.sin(a * 2.3) * 2.4, cz);
      b.pivot.rotation.y = -a + Math.PI / 2;
      b.pivot.rotation.z = Math.sin(a * 3) * 0.08;
      const flap = Math.sin(elapsed * 3.4 + b.phase) * 0.5 + 0.35;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }
    this.material.opacity = 1;
  }

  dispose(): void {
    this.material.dispose();
  }
}

/* -------------------------------------------------------------------- sprite */

let spriteCache: THREE.Texture | null = null;

function makeSprite(): THREE.Texture {
  if (spriteCache) return spriteCache;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.62)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  spriteCache = new THREE.CanvasTexture(canvas);
  spriteCache.colorSpace = THREE.SRGBColorSpace;
  return spriteCache;
}
