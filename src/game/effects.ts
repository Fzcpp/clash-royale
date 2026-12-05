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
  private slashes: { mesh: THREE.Mesh; life: number; maxLife: number; scale: number }[] = [];
  private slashPool: THREE.Mesh[] = [];
  private texts: { sprite: THREE.Sprite; life: number; maxLife: number; vy: number }[] = [];
  private textPool: THREE.Sprite[] = [];
  private bolts: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private boltPool: THREE.Mesh[] = [];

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

  /** Short crescent slash used by melee attacks. */
  slash(x: number, y: number, z: number, color: number, angle: number, radius = 0.95): void {
    let mesh = this.slashPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.34, 1, 18, 1, 0, Math.PI * 1.08),
        new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 7;
      this.group.add(mesh);
    }
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.8;
    mesh.position.set(x, y, z);
    mesh.rotation.z = angle;
    mesh.scale.setScalar(radius * 0.7);
    mesh.visible = true;
    this.slashes.push({ mesh, life: 0.24, maxLife: 0.24, scale: radius });
  }

  /** Small floating damage number. */
  floatText(x: number, y: number, z: number, text: string, color = 0xfff0c0): void {
    let sprite = this.textPool.pop();
    if (!sprite) {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 48;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
      sprite = new THREE.Sprite(material);
      sprite.renderOrder = 30;
      sprite.scale.set(2.0, 0.75, 1);
      sprite.userData.canvas = canvas;
      this.group.add(sprite);
    }
    const canvas = sprite.userData.canvas as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 30px Bahnschrift, "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(6,10,16,0.9)';
    ctx.strokeText(text, 64, 25);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 64, 25);
    const mat = sprite.material as THREE.SpriteMaterial;
    mat.color.setHex(color);
    mat.map!.needsUpdate = true;
    mat.opacity = 1;
    sprite.position.set(x, y, z);
    sprite.visible = true;
    this.texts.push({ sprite, life: 0.7, maxLife: 0.7, vy: 0.9 });
  }

  /** Jagged-looking lightning strike made from a few tapered segments. */
  lightning(x: number, z: number, color = 0x9fe9ff): void {
    for (let i = 0; i < 3; i += 1) {
      let mesh = this.boltPool.pop();
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.07, 7.2, 5),
          new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }),
        );
        mesh.renderOrder = 8;
        this.group.add(mesh);
      }
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(color);
      mat.opacity = 0.9;
      mesh.position.set(x + (Math.random() - 0.5) * 0.5, 3.6, z + (Math.random() - 0.5) * 0.5);
      mesh.rotation.z = (Math.random() - 0.5) * 0.16;
      mesh.rotation.x = (Math.random() - 0.5) * 0.16;
      mesh.scale.set(1, 0.8 + Math.random() * 0.35, 1);
      mesh.visible = true;
      this.bolts.push({ mesh, life: 0.16, maxLife: 0.16 });
    }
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

    for (let i = this.slashes.length - 1; i >= 0; i -= 1) {
      const s = this.slashes[i];
      s.life -= dt;
      const k = 1 - Math.max(0, s.life / s.maxLife);
      s.mesh.scale.setScalar(s.scale * (0.65 + 0.45 * k));
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k * k);
      if (s.life <= 0) {
        s.mesh.visible = false;
        this.slashPool.push(s.mesh);
        this.slashes.splice(i, 1);
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i -= 1) {
      const t = this.texts[i];
      t.life -= dt;
      t.sprite.position.y += t.vy * dt;
      const k = 1 - Math.max(0, t.life / t.maxLife);
      (t.sprite.material as THREE.SpriteMaterial).opacity = 1 - k * k;
      const scale = 1 + k * 0.25;
      t.sprite.scale.set(2.0 * scale, 0.75 * scale, 1);
      if (t.life <= 0) {
        t.sprite.visible = false;
        this.textPool.push(t.sprite);
        this.texts.splice(i, 1);
      }
    }

    for (let i = this.bolts.length - 1; i >= 0; i -= 1) {
      const b = this.bolts[i];
      b.life -= dt;
      const k = 1 - Math.max(0, b.life / b.maxLife);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      if (b.life <= 0) {
        b.mesh.visible = false;
        this.boltPool.push(b.mesh);
        this.bolts.splice(i, 1);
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
    for (const s of this.slashes) {
      s.mesh.visible = false;
      this.slashPool.push(s.mesh);
    }
    this.slashes.length = 0;
    for (const t of this.texts) {
      t.sprite.visible = false;
      this.textPool.push(t.sprite);
    }
    this.texts.length = 0;
    for (const b of this.bolts) {
      b.mesh.visible = false;
      this.boltPool.push(b.mesh);
    }
    this.bolts.length = 0;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

