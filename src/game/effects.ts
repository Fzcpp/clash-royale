import * as THREE from 'three';

interface Particle {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  size: number;
}

/** One dynamic point cloud for every spark, puff and debris trail in the arena. */
export class Effects {
  readonly group = new THREE.Group();
  private max = 1400;
  private particles: Particle[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private points: THREE.Points;
  private geometry: THREE.BufferGeometry;

  private rings: { mesh: THREE.Mesh; life: number; maxLife: number; from: number; to: number }[] = [];
  private ringPool: THREE.Mesh[] = [];

  constructor() {
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.size = new Float32Array(this.max);
    this.alpha = new Float32Array(this.max);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (260.0 / max(0.5, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r = length(d);
          if (r > 0.5 || vAlpha <= 0.001) discard;
          float mask = smoothstep(0.5, 0.18, r);
          gl_FragColor = vec4(vColor, vAlpha * mask);
        }
      `,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.group.add(this.points);
  }

  spawn(
    x: number, y: number, z: number,
    count: number, color: THREE.Color, opts: {
      speed?: number; up?: number; size?: number; life?: number; gravity?: number; drag?: number; spread?: number;
    } = {},
  ): void {
    const speed = opts.speed ?? 2.5;
    const up = opts.up ?? 2.2;
    const sizeBase = opts.size ?? 0.18;
    const lifeBase = opts.life ?? 0.6;
    const gravity = opts.gravity ?? 7;
    const drag = opts.drag ?? 0.9;
    const spread = opts.spread ?? 0.1;
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= this.max) break;
      const a = Math.random() * Math.PI * 2;
      const p = Math.random() * Math.PI;
      const s = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({
        life: lifeBase * (0.55 + Math.random() * 0.9),
        maxLife: 0,
        vx: Math.cos(a) * Math.sin(p) * s,
        vy: up * (0.4 + Math.random() * 1.1),
        vz: Math.sin(a) * Math.sin(p) * s,
        gravity,
        drag,
        size: sizeBase * (0.6 + Math.random() * 0.9),
      });
      const idx = this.particles.length - 1;
      this.pos[idx * 3] = x + (Math.random() - 0.5) * spread;
      this.pos[idx * 3 + 1] = y + (Math.random() - 0.5) * spread;
      this.pos[idx * 3 + 2] = z + (Math.random() - 0.5) * spread;
      this.col[idx * 3] = color.r;
      this.col[idx * 3 + 1] = color.g;
      this.col[idx * 3 + 2] = color.b;
      this.size[idx] = 0;
      this.alpha[idx] = 1;
      this.particles[idx].maxLife = this.particles[idx].life;
    }
  }

  burst(x: number, y: number, z: number, color: THREE.Color | number, count = 10, strength = 1): void {
    const c = typeof color === 'number' ? new THREE.Color(color) : color;
    this.spawn(x, y, z, count, c, { speed: 2.2 * strength, up: 2.2 * strength, size: 0.14 * strength, life: 0.55, gravity: 8 });
  }

  dust(x: number, z: number, color = 0xc9b98a, count = 14): void {
    this.spawn(x, 0.1, z, count, new THREE.Color(color), { speed: 1.8, up: 1.0, size: 0.22, life: 0.75, gravity: 2, drag: 0.8, spread: 0.5 });
  }

  explosion(x: number, y: number, z: number, radius: number, warm = true): void {
    this.spawn(x, y, z, 36, new THREE.Color(warm ? 0xffb347 : 0x8fe6ff), {
      speed: radius * 3.4, up: radius * 2.2, size: 0.32, life: 0.75, gravity: 5, spread: 0.3,
    });
    this.spawn(x, y, z, 16, new THREE.Color(0x3a2b22), {
      speed: radius * 1.4, up: radius * 1.3, size: 0.55, life: 1.2, gravity: 1.5, drag: 0.7, spread: 0.4,
    });
    this.ring(x, z, radius * 0.25, radius * 1.3, warm ? 0xffa733 : 0x8fe6ff, 0.45);
  }

  ring(x: number, z: number, from: number, to: number, color: number, life = 0.5): void {
    let mesh = this.ringPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.82, 1, 40),
        new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 4;
      this.group.add(mesh);
    }
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.75;
    mesh.position.set(x, 0.2, z);
    mesh.scale.setScalar(from);
    mesh.visible = true;
    this.rings.push({ mesh, life, maxLife: life, from, to });
  }

  update(dt: number): void {
    // particles
    let w = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.gravity * dt;
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      this.pos[i * 3] += p.vx * dt;
      this.pos[i * 3 + 1] += p.vy * dt;
      this.pos[i * 3 + 2] += p.vz * dt;
      if (this.pos[i * 3 + 1] < 0.02) {
        this.pos[i * 3 + 1] = 0.02;
        p.vy *= -0.28;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      const k = p.life / p.maxLife;
      this.alpha[i] = Math.min(1, k * 1.8);
      this.size[i] = p.size * (0.75 + k * 0.5);
      if (w !== i) {
        this.particles[w] = p;
        this.pos[w * 3] = this.pos[i * 3];
        this.pos[w * 3 + 1] = this.pos[i * 3 + 1];
        this.pos[w * 3 + 2] = this.pos[i * 3 + 2];
        this.col[w * 3] = this.col[i * 3];
        this.col[w * 3 + 1] = this.col[i * 3 + 1];
        this.col[w * 3 + 2] = this.col[i * 3 + 2];
        this.size[w] = this.size[i];
        this.alpha[w] = this.alpha[i];
      }
      w += 1;
    }
    this.particles.length = w;
    for (let i = w; i < this.max; i += 1) this.alpha[i] = 0;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;

    // expanding rings
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - Math.max(0, r.life / r.maxLife);
      const scale = r.from + (r.to - r.from) * (1 - Math.pow(1 - k, 2));
      r.mesh.scale.setScalar(scale);
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.8 * (1 - k);
      if (r.life <= 0) {
        r.mesh.visible = false;
        this.ringPool.push(r.mesh);
        this.rings.splice(i, 1);
      }
    }
  }

  clear(): void {
    this.particles.length = 0;
    for (let i = 0; i < this.max; i += 1) this.alpha[i] = 0;
    for (const r of this.rings) {
      r.mesh.visible = false;
      this.ringPool.push(r.mesh);
    }
    this.rings.length = 0;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}
