import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Team } from '../core/cards';
import { instantiate } from './modelLib';

/**
 * Standard Clash Royale 18x32 tile arena, in world units (1 unit = 1 tile).
 * Official tower centres: princess (3.5, 6.5)/(14.5, 6.5), king (9, 3).
 * We keep the arena centred on the origin, so the x/z offsets below are the
 * distance from the middle of the river.
 */
export const ARENA = {
  halfWidth: 9,
  halfLength: 16,
  riverHalf: 1,
  bridgeX: 5.5,
  bridgeHalf: 1.5,
  princessX: 5.5,
  princessZ: 9.5,
  kingZ: 13,
  deployMinZ: 1.2,
  deployMaxZ: 15.4,
  pocketNearZ: 2,
  pocketFarZ: 12.4,
} as const;

const BLUE = 0x3b8dff;
const RED = 0xff4b4b;
const GOLD = 0xffce6a;

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Handles renderer, camera, arena scenery and screen→arena raycasting. */
export class Arena {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly effects: THREE.Group;
  private canvas: HTMLCanvasElement;
  private riverMesh!: THREE.Mesh;
  private riverBase!: Float32Array;
  private riverTime = 0;
  private ripples: THREE.Mesh[] = [];
  private foam: THREE.Mesh[] = [];
  private cameraTarget = new THREE.Vector3(0, 0.5, -0.6);
  private cameraPos = new THREE.Vector3(0, 24, 20.5);
  private shakeEnergy = 0;
  private shakeTime = 0;
  private cloudGroup = new THREE.Group();
  private sunLight: THREE.DirectionalLight;
  private battleView = false;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private usePost = true;
  private torchLights: THREE.PointLight[] = [];
  private motes: THREE.Points | null = null;
  private moteBase: Float32Array | null = null;
  private paverTexture!: THREE.CanvasTexture;
  private fieldTexture!: THREE.CanvasTexture;
  private bannerMaterials: Record<Team, THREE.MeshStandardMaterial> | null = null;

  constructor(canvas: HTMLCanvasElement, effectsGroup: THREE.Group) {
    this.canvas = canvas;
    this.effects = effectsGroup;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 240);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraTarget);

    this.scene.background = new THREE.Color(0x8fc9da);
    this.scene.fog = new THREE.Fog(0xcdbd9a, 62, 165);

    const hemi = new THREE.HemisphereLight(0xd6ecff, 0x3b4a28, 0.95);
    this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xffe0ae, 2.15);
    this.sunLight.position.set(18, 30, 13);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 30;
    this.sunLight.shadow.camera.bottom = -30;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.bias = -0.00055;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const fill = new THREE.DirectionalLight(0x8fc4ff, 0.32);
    fill.position.set(-18, 12, -14);
    this.scene.add(fill);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.4, 0.92);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.effects);
    this.buildEnvironment();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------------------------------------------------------- textures
  private makeFieldTexture(): THREE.CanvasTexture {
    const size = 256;
    const cvs = document.createElement('canvas');
    cvs.width = size;
    cvs.height = size;
    const c = cvs.getContext('2d')!;
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, size, size);
    // Soft 1-tile checker, matching the subtle paving pattern of the original.
    const tone = [0.035, 0.0, 0.0, 0.028];
    for (let ty = 0; ty < 2; ty += 1) {
      for (let tx = 0; tx < 2; tx += 1) {
        c.fillStyle = `rgba(0,0,0,${tone[ty * 2 + tx]})`;
        c.fillRect((tx * size) / 2, (ty * size) / 2, size / 2, size / 2);
      }
    }
    const rand = seededRandom(8128);
    for (let i = 0; i < 5200; i += 1) {
      const dark = rand() > 0.48;
      c.fillStyle = dark ? `rgba(0,0,0,${0.015 + rand() * 0.045})` : `rgba(255,255,255,${0.02 + rand() * 0.05})`;
      const w = 1 + rand() * 2.4;
      c.fillRect(rand() * size, rand() * size, w, w);
    }
    for (let i = 0; i < 900; i += 1) {
      c.strokeStyle = rand() > 0.5 ? 'rgba(0,0,0,.035)' : 'rgba(255,255,255,.04)';
      c.lineWidth = 1;
      const x = rand() * size;
      const y = rand() * size;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (rand() - 0.5) * 3, y - 2 - rand() * 4);
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  private makePaverTexture(): THREE.CanvasTexture {
    const size = 256;
    const cvs = document.createElement('canvas');
    cvs.width = size;
    cvs.height = size;
    const c = cvs.getContext('2d')!;
    const rand = seededRandom(4471);
    c.fillStyle = '#9b895f';
    c.fillRect(0, 0, size, size);
    const rowH = 32;
    for (let row = 0; row < size / rowH; row += 1) {
      const offset = row % 2 === 0 ? 0 : 34;
      for (let x = -offset; x < size; x += 68) {
        const shade = 0.78 + rand() * 0.28;
        const r = Math.round(191 * shade);
        const g = Math.round(173 * shade);
        const b = Math.round(132 * shade);
        c.fillStyle = `rgb(${r},${g},${b})`;
        c.fillRect(x + 2, row * rowH + 2, 64, rowH - 4);
        c.fillStyle = 'rgba(255,255,255,.12)';
        c.fillRect(x + 3, row * rowH + 3, 62, 2);
        c.fillStyle = 'rgba(0,0,0,.12)';
        c.fillRect(x + 3, row * rowH + rowH - 5, 62, 2);
      }
    }
    for (let i = 0; i < 1600; i += 1) {
      c.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.05)';
      c.fillRect(rand() * size, rand() * size, 1 + rand() * 3, 1 + rand() * 2);
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.35, 2.4);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  private makeBannerTexture(team: Team): THREE.CanvasTexture {
    const w = 128;
    const h = 192;
    const cvs = document.createElement('canvas');
    cvs.width = w;
    cvs.height = h;
    const c = cvs.getContext('2d')!;
    c.clearRect(0, 0, w, h);
    const base = team === 0 ? '#2f6fd0' : '#c8323a';
    const deep = team === 0 ? '#163a78' : '#721b24';
    const bright = team === 0 ? '#5ea3ff' : '#ff7076';
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, bright);
    grad.addColorStop(0.35, base);
    grad.addColorStop(1, deep);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(12, 8);
    c.lineTo(w - 12, 8);
    c.lineTo(w - 12, 158);
    c.quadraticCurveTo(w - 12, 180, w / 2, 184);
    c.quadraticCurveTo(12, 180, 12, 158);
    c.closePath();
    c.fill();
    c.strokeStyle = '#f5cd78';
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = 'rgba(255,246,210,.45)';
    c.lineWidth = 1.5;
    c.stroke();
    // crown crest
    c.save();
    c.translate(w / 2, 64);
    c.fillStyle = '#f7d585';
    c.beginPath();
    c.moveTo(-24, 14);
    c.lineTo(-28, -12);
    c.lineTo(-12, 0);
    c.lineTo(0, -20);
    c.lineTo(12, 0);
    c.lineTo(28, -12);
    c.lineTo(24, 14);
    c.closePath();
    c.fill();
    c.fillRect(-24, 20, 48, 7);
    c.fillStyle = '#8c5a1e';
    for (const x of [-18, 0, 18]) {
      c.beginPath();
      c.arc(x, 24, 3, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    // chevrons
    c.strokeStyle = 'rgba(255,244,205,.55)';
    c.lineWidth = 4;
    for (let i = 0; i < 2; i += 1) {
      c.beginPath();
      c.moveTo(28, 112 + i * 17);
      c.lineTo(w / 2, 128 + i * 17);
      c.lineTo(w - 28, 112 + i * 17);
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  private makeCrestTexture(team: Team): THREE.CanvasTexture {
    const size = 512;
    const cvs = document.createElement('canvas');
    cvs.width = size;
    cvs.height = size;
    const c = cvs.getContext('2d')!;
    c.clearRect(0, 0, size, size);
    const teamColor = team === 0 ? '#6fb6ff' : '#ff7d7d';
    c.save();
    c.translate(size / 2, size / 2);
    c.strokeStyle = 'rgba(247,211,132,.55)';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(0, 0, 228, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = 'rgba(247,211,132,.28)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 196, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = 'rgba(12,28,30,.22)';
    c.beginPath();
    c.arc(0, 0, 190, 0, Math.PI * 2);
    c.fill();
    // crossed blades
    c.strokeStyle = 'rgba(247,211,132,.55)';
    c.lineWidth = 10;
    c.lineCap = 'round';
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(-100 * s, -118);
      c.lineTo(100 * s, 90);
      c.stroke();
      c.beginPath();
      c.moveTo(78 * s, 76);
      c.lineTo(112 * s, 110);
      c.stroke();
      c.beginPath();
      c.moveTo(62 * s, 92);
      c.lineTo(94 * s, 62);
      c.stroke();
    }
    // crown
    c.fillStyle = 'rgba(247,211,132,.72)';
    c.beginPath();
    c.moveTo(-70, -108);
    c.lineTo(-84, -184);
    c.lineTo(-36, -146);
    c.lineTo(0, -196);
    c.lineTo(36, -146);
    c.lineTo(84, -184);
    c.lineTo(70, -108);
    c.closePath();
    c.fill();
    c.fillRect(-70, -100, 140, 16);
    // laurel
    c.strokeStyle = 'rgba(247,211,132,.4)';
    c.lineWidth = 5;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(0, 26, 168, s > 0 ? 0.4 : 2.55, s > 0 ? 1.35 : 3.55);
      c.stroke();
      for (let i = 0; i < 5; i += 1) {
        const a = s > 0 ? 0.55 + i * 0.17 : 2.35 - i * 0.17;
        const x = Math.cos(a) * 168;
        const y = Math.sin(a) * 168 + 26;
        c.beginPath();
        c.ellipse(x, y, 12, 5, a, 0, Math.PI * 2);
        c.fillStyle = 'rgba(247,211,132,.32)';
        c.fill();
      }
    }
    c.fillStyle = teamColor;
    c.globalAlpha = 0.22;
    c.beginPath();
    c.arc(0, 26, 160, 0, Math.PI * 2);
    c.fill();
    c.restore();
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ------------------------------------------------------------------ scenery
  private buildEnvironment(): void {
    this.fieldTexture = this.makeFieldTexture();
    this.paverTexture = this.makePaverTexture();
    this.buildSky();
    this.buildField();
    this.buildRiver();
    this.buildBridges();
    this.buildWalls();
    this.buildRoyalTerraces();
    this.buildLanePaths();
    this.buildCrests();
    this.buildFlora();
    this.buildForest();
    this.buildGrandstand();
    this.buildTorches();
    this.buildMotes();
  }

  private buildSky(): void {
    const skyGeo = new THREE.SphereGeometry(110, 24, 14);
    const skyPos = skyGeo.attributes.position;
    const skyColors: number[] = [];
    const zenith = new THREE.Color(0x2f6f9e);
    const horizon = new THREE.Color(0xf4cf96);
    const lower = new THREE.Color(0x8a9a78);
    const tmp = new THREE.Color();
    for (let i = 0; i < skyPos.count; i += 1) {
      const y = skyPos.getY(i) / 110;
      if (y >= 0) tmp.copy(horizon).lerp(zenith, Math.pow(y, 0.58));
      else tmp.copy(horizon).lerp(lower, Math.min(1, -y * 2.2));
      skyColors.push(tmp.r, tmp.g, tmp.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    const sky = new THREE.Mesh(
      skyGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    sky.renderOrder = -10;
    this.scene.add(sky);

    // low sun disc and a wide warm halo behind the enemy end
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(3.1, 28),
      new THREE.MeshBasicMaterial({ color: 0xffe9b8, fog: false, depthWrite: false, toneMapped: false }),
    );
    sun.position.set(31, 31, -78);
    sun.lookAt(0, 8, 0);
    sun.renderOrder = -8;
    this.scene.add(sun);
    const halo = new THREE.Mesh(
      new THREE.CircleGeometry(9.5, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd794, transparent: true, opacity: 0.12, fog: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    halo.position.copy(sun.position);
    halo.lookAt(0, 8, 0);
    halo.renderOrder = -9;
    this.scene.add(halo);

    // outside ground
    const outside = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x2d5028, roughness: 1 }),
    );
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = -0.32;
    outside.receiveShadow = true;
    this.scene.add(outside);

    // distant hills
    const hillA = new THREE.MeshStandardMaterial({ color: 0x3f6b4a, roughness: 1, flatShading: true });
    const hillB = new THREE.MeshStandardMaterial({ color: 0x315843, roughness: 1, flatShading: true });
    const rand = seededRandom(219);
    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2 + rand() * 0.12;
      const dist = 52 + rand() * 26;
      const h = 9 + rand() * 12;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(8 + rand() * 7, h, 6), i % 2 ? hillA : hillB);
      hill.position.set(Math.cos(angle) * dist, h / 2 - 3, Math.sin(angle) * dist);
      hill.rotation.y = rand() * Math.PI;
      this.scene.add(hill);
    }

    // clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, fog: false });
    for (let i = 0; i < 10; i += 1) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 4; j += 1) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(1.6 + rand() * 1.2, 6, 4), cloudMat);
        puff.position.set(j * 1.9 - 2.8, rand() * 0.5, rand() * 0.9);
        puff.scale.y = 0.5;
        cloud.add(puff);
      }
      cloud.position.set(-44 + rand() * 88, 27 + rand() * 10, -38 + rand() * 24);
      cloud.userData.speed = 0.18 + rand() * 0.32;
      this.cloudGroup.add(cloud);
    }
    this.scene.add(this.cloudGroup);
  }

  private buildField(): void {
    const geo = new THREE.PlaneGeometry(ARENA.halfWidth * 2, ARENA.halfLength * 2, 54, 96);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const dark = new THREE.Color(0x2f652f);
    const mid = new THREE.Color(0x3c7d39);
    const light = new THREE.Color(0x4b8f45);
    const edgeTone = new THREE.Color(0x244d27);
    const tmp = new THREE.Color();
    const rand = seededRandom(1337);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const edge = Math.min(1, (ARENA.halfWidth - Math.abs(x)) / 1.5, (ARENA.halfLength - Math.abs(z)) / 1.5);
      let h = (Math.sin(x * 1.35 + 0.8) * 0.02 + Math.cos(z * 1.05 - 1.4) * 0.024 + Math.sin((x + z) * 0.7) * 0.014) * Math.max(0, edge);
      if (Math.abs(z) < ARENA.riverHalf + 0.5) h = 0;
      pos.setY(i, h);
      const stripe = Math.floor((x + ARENA.halfWidth) / 1.5) % 2 === 0 ? 1.04 : 1.0;
      const patch = (Math.sin(x * 0.42 + 1.7) + Math.cos(z * 0.36 - 0.8) + Math.sin((x - z) * 0.21)) / 3;
      tmp.copy(mid);
      if (patch > 0.15) tmp.lerp(light, Math.min(1, (patch - 0.15) * 1.5));
      else if (patch < -0.15) tmp.lerp(dark, Math.min(1, (-patch - 0.15) * 1.5));
      tmp.multiplyScalar(stripe);
      const rim = Math.max(0, 1 - edge);
      tmp.lerp(edgeTone, rim * 0.65);
      const jitter = 0.96 + rand() * 0.08;
      colors.push(tmp.r * jitter, tmp.g * jitter, tmp.b * jitter);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: this.fieldTexture,
      vertexColors: true,
      flatShading: true,
      roughness: 0.97,
      metalness: 0,
    });
    const field = new THREE.Mesh(geo, mat);
    field.receiveShadow = true;
    this.scene.add(field);

    // stone curbs framing the playable field
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x8b7a5c, roughness: 0.96, flatShading: true });
    const curbLong = new THREE.BoxGeometry(0.34, 0.17, ARENA.halfLength * 2 + 0.5);
    const curbShort = new THREE.BoxGeometry(ARENA.halfWidth * 2 + 0.5, 0.17, 0.34);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(curbLong, curbMat);
      side.position.set(s * (ARENA.halfWidth + 0.08), 0.03, 0);
      side.receiveShadow = true;
      this.scene.add(side);
      const end = new THREE.Mesh(curbShort, curbMat);
      end.position.set(0, 0.03, s * (ARENA.halfLength + 0.08));
      end.receiveShadow = true;
      this.scene.add(end);
    }

    // a gravel band outside the wall softens the transition to the forest
    const gravel = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 39),
      new THREE.MeshStandardMaterial({ color: 0x70634c, roughness: 1 }),
    );
    gravel.rotation.x = -Math.PI / 2;
    gravel.position.y = -0.1;
    gravel.receiveShadow = true;
    this.scene.add(gravel);
  }

  private buildRiver(): void {
    const rand = seededRandom(77);
    // river bed
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA.halfWidth * 2, ARENA.riverHalf * 2 + 0.7),
      new THREE.MeshStandardMaterial({ color: 0x123c47, roughness: 0.9 }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = 0.035;
    this.scene.add(bed);

    // animated surface
    const riverGeo = new THREE.PlaneGeometry(ARENA.halfWidth * 2, ARENA.riverHalf * 2, 54, 8);
    riverGeo.rotateX(-Math.PI / 2);
    this.riverBase = (riverGeo.attributes.position.array as Float32Array).slice();
    const water = new THREE.MeshStandardMaterial({
      color: 0x1b7c9e,
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.9,
      flatShading: true,
    });
    this.riverMesh = new THREE.Mesh(riverGeo, water);
    this.riverMesh.position.y = 0.075;
    this.riverMesh.receiveShadow = true;
    this.scene.add(this.riverMesh);

    // stone embankments
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x9d8c6b, roughness: 0.95, flatShading: true });
    const bankTopMat = new THREE.MeshStandardMaterial({ color: 0xbcab86, roughness: 0.95, flatShading: true });
    for (const s of [-1, 1]) {
      const bank = new THREE.Mesh(new THREE.BoxGeometry(ARENA.halfWidth * 2, 0.24, 0.55), bankMat);
      bank.position.set(0, 0.06, s * (ARENA.riverHalf + 0.22));
      bank.castShadow = true;
      bank.receiveShadow = true;
      this.scene.add(bank);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(ARENA.halfWidth * 2, 0.07, 0.18), bankTopMat);
      trim.position.set(0, 0.2, s * (ARENA.riverHalf + 0.03));
      trim.receiveShadow = true;
      this.scene.add(trim);
    }

    // irregular stone blocks along both banks
    const stoneGeo = new THREE.BoxGeometry(0.62, 0.2, 0.26);
    const stones = new THREE.InstancedMesh(
      stoneGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true }),
      34,
    );
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let idx = 0;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 17; i += 1) {
        dummy.position.set(-8.5 + i * 1.02 + (rand() - 0.5) * 0.2, 0.14, s * (ARENA.riverHalf - 0.02));
        dummy.rotation.y = (rand() - 0.5) * 0.16;
        dummy.scale.set(0.8 + rand() * 0.55, 0.75 + rand() * 0.5, 0.8 + rand() * 0.45);
        dummy.updateMatrix();
        stones.setMatrixAt(idx, dummy.matrix);
        col.setHex(0xb7a37c).multiplyScalar(0.8 + rand() * 0.35);
        stones.setColorAt(idx, col);
        idx += 1;
      }
    }
    stones.castShadow = true;
    stones.receiveShadow = true;
    this.scene.add(stones);

    // foam strips along the banks
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xd7f4ff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      toneMapped: false,
    });
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.halfWidth * 2 - 0.4, 0.11), foamMat.clone());
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.09, s * (ARENA.riverHalf - 0.12));
      strip.userData.baseOpacity = 0.3;
      this.foam.push(strip);
      this.scene.add(strip);
    }

    // drifting highlights
    for (let i = 0; i < 14; i += 1) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.7 + rand() * 1.6, 0.055 + rand() * 0.04),
        new THREE.MeshBasicMaterial({
          color: 0xbfefff,
          transparent: true,
          opacity: 0.18 + rand() * 0.2,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(-8.4 + rand() * 16.8, 0.092, -ARENA.riverHalf + 0.18 + rand() * (ARENA.riverHalf * 2 - 0.36));
      m.userData.speed = 0.2 + rand() * 0.45;
      this.ripples.push(m);
      this.scene.add(m);
    }

    // reeds and lily pads near the banks
    const reedGeo = new THREE.ConeGeometry(0.045, 0.7, 4);
    reedGeo.translate(0, 0.35, 0);
    const reeds = new THREE.InstancedMesh(
      reedGeo,
      new THREE.MeshStandardMaterial({ color: 0x3e7d42, roughness: 0.9, flatShading: true }),
      54,
    );
    for (let i = 0; i < 54; i += 1) {
      const s = i % 2 === 0 ? -1 : 1;
      dummy.position.set(-8.5 + rand() * 17, 0.1, s * (ARENA.riverHalf - 0.08 - rand() * 0.18));
      dummy.rotation.set((rand() - 0.5) * 0.2, rand() * Math.PI, (rand() - 0.5) * 0.25);
      dummy.scale.setScalar(0.65 + rand() * 0.75);
      dummy.updateMatrix();
      reeds.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(reeds);

    const padGeo = new THREE.CircleGeometry(0.19, 7);
    padGeo.rotateX(-Math.PI / 2);
    const pads = new THREE.InstancedMesh(
      padGeo,
      new THREE.MeshStandardMaterial({ color: 0x3f8b4a, roughness: 0.8, flatShading: true, side: THREE.DoubleSide }),
      12,
    );
    for (let i = 0; i < 12; i += 1) {
      const s = i % 2 === 0 ? -1 : 1;
      dummy.position.set(-8 + rand() * 16, 0.083, s * (ARENA.riverHalf - 0.28 - rand() * 0.3));
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(0.75 + rand() * 0.8, 1, 0.65 + rand() * 0.7);
      dummy.updateMatrix();
      pads.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(pads);

    // a few river stones
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f6b5b, roughness: 0.95, flatShading: true });
    for (let i = 0; i < 5; i += 1) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + rand() * 0.12, 0), rockMat);
      rock.position.set(-7 + rand() * 14, 0.06, -0.6 + rand() * 1.2);
      rock.rotation.set(rand(), rand(), rand());
      this.scene.add(rock);
    }
  }

  private buildBridges(): void {
    for (const x of [-ARENA.bridgeX, ARENA.bridgeX]) {
      const bridge = instantiate('prop_bridge');
      bridge.position.set(x, 0.02, 0);
      bridge.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      this.scene.add(bridge);
    }
  }

  private buildWalls(): void {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xb19d78, roughness: 0.96, flatShading: true });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x8a7857, roughness: 0.95, flatShading: true });
    const wallX = ARENA.halfWidth + 0.72;
    const wallZ = ARENA.halfLength + 0.72;
    const wallH = 0.92;
    const wallT = 0.56;
    const sideLen = ARENA.halfLength * 2 + 1.4;

    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, sideLen), wallMat);
      wall.position.set(s * wallX, wallH / 2, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.scene.add(wall);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(wallT + 0.1, 0.09, sideLen), trimMat);
      trim.position.set(s * wallX, wallH + 0.02, 0);
      trim.castShadow = true;
      this.scene.add(trim);

      const end = new THREE.Mesh(new THREE.BoxGeometry(ARENA.halfWidth * 2 + 1.6, wallH, wallT), wallMat);
      end.position.set(0, wallH / 2, s * wallZ);
      end.castShadow = true;
      end.receiveShadow = true;
      this.scene.add(end);
      const endTrim = new THREE.Mesh(new THREE.BoxGeometry(ARENA.halfWidth * 2 + 1.7, 0.09, wallT + 0.1), trimMat);
      endTrim.position.set(0, wallH + 0.02, s * wallZ);
      endTrim.castShadow = true;
      this.scene.add(endTrim);
    }

    // crenellations around the whole ring
    const merlonGeo = new THREE.BoxGeometry(0.5, 0.34, 0.5);
    const merlonMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true });
    const merlons: { x: number; z: number; y: number }[] = [];
    for (const s of [-1, 1]) {
      for (let z = -15.6; z <= 15.6; z += 1.6) merlons.push({ x: s * wallX, z, y: wallH + 0.17 });
      for (let x = -8.8; x <= 8.8; x += 1.6) merlons.push({ x, z: s * wallZ, y: wallH + 0.17 });
    }
    const merlonMesh = new THREE.InstancedMesh(merlonGeo, merlonMat, merlons.length);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const rand = seededRandom(90210);
    merlons.forEach((m, i) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.y = rand() * 0.05;
      dummy.updateMatrix();
      merlonMesh.setMatrixAt(i, dummy.matrix);
      tint.setHex(0xc0ad88).multiplyScalar(0.88 + rand() * 0.16);
      merlonMesh.setColorAt(i, tint);
    });
    merlonMesh.castShadow = true;
    merlonMesh.receiveShadow = true;
    this.scene.add(merlonMesh);

    // banners along the inside of the walls
    this.bannerMaterials = {
      0: new THREE.MeshStandardMaterial({
        map: this.makeBannerTexture(0),
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.85,
        metalness: 0.0,
        emissive: new THREE.Color(BLUE),
        emissiveIntensity: 0.06,
      }),
      1: new THREE.MeshStandardMaterial({
        map: this.makeBannerTexture(1),
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.85,
        metalness: 0.0,
        emissive: new THREE.Color(RED),
        emissiveIntensity: 0.06,
      }),
    };
    const bannerGeo = new THREE.PlaneGeometry(1.0, 1.45);
    const placeBanner = (x: number, y: number, z: number, rotY: number, team: Team) => {
      const banner = new THREE.Mesh(bannerGeo, this.bannerMaterials![team]);
      banner.position.set(x, y, z);
      banner.rotation.y = rotY;
      banner.castShadow = true;
      this.scene.add(banner);
    };
    const innerX = wallX - wallT / 2 - 0.01;
    for (const s of [-1, 1]) {
      for (const z of [-13.2, -9.8, -6.4, -3.0, 3.0, 6.4, 9.8, 13.2]) {
        placeBanner(s * innerX, 0.82, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, z >= 0 ? 0 : 1);
      }
    }
    const innerZ = wallZ - wallT / 2 - 0.01;
    placeBanner(-5.6, 0.82, -innerZ, 0, 1);
    placeBanner(0, 0.82, -innerZ, 0, 1);
    placeBanner(5.6, 0.82, -innerZ, 0, 1);
    placeBanner(-5.6, 0.82, innerZ, Math.PI, 0);
    placeBanner(0, 0.82, innerZ, Math.PI, 0);
    placeBanner(5.6, 0.82, innerZ, Math.PI, 0);

    // arch mouths where the river runs under the side walls
    const archMat = new THREE.MeshStandardMaterial({ color: 0x4e574f, roughness: 0.9, flatShading: true });
    for (const s of [-1, 1]) {
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.05, 2.35), archMat);
      mouth.position.set(s * wallX, 0.25, 0);
      this.scene.add(mouth);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, 2.55), trimMat);
      cap.position.set(s * wallX, 0.83, 0);
      this.scene.add(cap);
    }

    // corner watchtowers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tower = instantiate('prop_arena_tower');
        tower.position.set(sx * (wallX + 0.55), -0.02, sz * (wallZ + 0.55));
        tower.rotation.y = Math.atan2(-sx, -sz);
        tower.scale.setScalar(1.0);
        tower.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        this.scene.add(tower);
      }
    }
  }

  private buildRoyalTerraces(): void {
    const shape = new THREE.Shape();
    shape.moveTo(-8.3, 12.1);
    shape.lineTo(-8.3, 15.65);
    shape.lineTo(8.3, 15.65);
    shape.lineTo(8.3, 12.1);
    shape.lineTo(7.35, 12.1);
    shape.lineTo(7.35, 7.0);
    shape.lineTo(3.55, 7.0);
    shape.lineTo(3.55, 10.65);
    shape.lineTo(-3.55, 10.65);
    shape.lineTo(-3.55, 7.0);
    shape.lineTo(-7.35, 7.0);
    shape.lineTo(-7.35, 12.1);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.15,
      bevelEnabled: true,
      bevelSegments: 1,
      bevelSize: 0.07,
      bevelThickness: 0.05,
      curveSegments: 1,
    });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0.055, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xb9a67d,
      roughness: 0.96,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const ringMatBlue = new THREE.MeshBasicMaterial({
      color: BLUE, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false,
    });
    const ringMatRed = new THREE.MeshBasicMaterial({
      color: RED, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b4c2c, roughness: 0.8, flatShading: true });
    const goldMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.32, metalness: 0.65, flatShading: true });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf0cf86, roughness: 0.5, metalness: 0.35, flatShading: true });

    for (const sign of [-1, 1] as const) {
      const team: Team = sign > 0 ? 0 : 1;
      const terrace = new THREE.Mesh(geo, mat);
      terrace.scale.z = sign;
      terrace.receiveShadow = true;
      terrace.castShadow = false;
      this.scene.add(terrace);

      // gold lips on the forward edges of the two tower arms
      for (const x of [-ARENA.princessX, ARENA.princessX]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.05, 0.13), trimMat);
        lip.position.set(x, 0.07, sign * 7.0);
        lip.castShadow = true;
        this.scene.add(lip);
        const inlay = new THREE.Mesh(
          new THREE.PlaneGeometry(2.65, 1.55),
          new THREE.MeshBasicMaterial({ color: team === 0 ? BLUE : RED, transparent: true, opacity: 0.1, depthWrite: false }),
        );
        inlay.rotation.x = -Math.PI / 2;
        inlay.position.set(x, 0.073, sign * 8.1);
        this.scene.add(inlay);
      }

      // team rings under the three towers
      const ringMat = team === 0 ? ringMatBlue : ringMatRed;
      const rings: [number, number, number][] = [
        [-ARENA.princessX, sign * ARENA.princessZ, 1.6],
        [ARENA.princessX, sign * ARENA.princessZ, 1.6],
        [0, sign * ARENA.kingZ, 2.15],
      ];
      for (const [x, z, r] of rings) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.18, 10), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, 0.068, z);
        ring.renderOrder = 2;
        this.scene.add(ring);
      }

      // pair of tall banners framing the king's courtyard
      for (const x of [-3.0, 3.0]) {
        const z = sign * 11.75;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.85, 6), poleMat);
        pole.position.set(x, 1.42, z);
        pole.castShadow = true;
        this.scene.add(pole);
        const finial = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), goldMat);
        finial.position.set(x, 2.87, z);
        finial.castShadow = true;
        this.scene.add(finial);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.06), goldMat);
        bar.position.set(x, 2.72, z);
        bar.castShadow = true;
        this.scene.add(bar);
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.75), this.bannerMaterials![team]);
        banner.position.set(x, 1.82, z + 0.02);
        banner.castShadow = true;
        this.scene.add(banner);
      }
    }
  }

  private buildLanePaths(): void {
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x756548, roughness: 1, flatShading: true });
    const pathMat = new THREE.MeshStandardMaterial({
      map: this.paverTexture,
      color: 0xd8c7a6,
      roughness: 0.93,
      flatShading: true,
    });
    for (const x of [-ARENA.bridgeX, ARENA.bridgeX]) {
      for (const sign of [-1, 1]) {
        const shoulder = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5.25), shoulderMat);
        shoulder.rotation.x = -Math.PI / 2;
        shoulder.position.set(x, 0.06, sign * 4.62);
        shoulder.receiveShadow = true;
        this.scene.add(shoulder);
        const path = new THREE.Mesh(new THREE.PlaneGeometry(2.72, 5.0), pathMat);
        path.rotation.x = -Math.PI / 2;
        path.position.set(x, 0.072, sign * 4.55);
        path.receiveShadow = true;
        this.scene.add(path);
      }
    }
  }

  private buildCrests(): void {
    for (const team of [0, 1] as const) {
      const tex = this.makeCrestTexture(team);
      const crest = new THREE.Mesh(
        new THREE.PlaneGeometry(5.2, 5.2),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        }),
      );
      crest.rotation.x = -Math.PI / 2;
      crest.position.set(0, 0.055, team === 0 ? 5.6 : -5.6);
      crest.renderOrder = 1;
      this.scene.add(crest);
    }
  }

  private buildFlora(): void {
    const rand = seededRandom(6109);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    // grass tufts
    const tuftGeo = new THREE.ConeGeometry(0.07, 0.34, 4);
    tuftGeo.translate(0, 0.17, 0);
    const tufts = new THREE.InstancedMesh(
      tuftGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }),
      150,
    );
    for (let i = 0; i < 150; i += 1) {
      let x = 0;
      let z = 0;
      const side = i % 4;
      if (side === 0) { x = -8.35 + rand() * 0.5; z = -15 + rand() * 30; }
      else if (side === 1) { x = 8.35 - rand() * 0.5; z = -15 + rand() * 30; }
      else if (side === 2) { x = -8 + rand() * 16; z = -15.35 + rand() * 0.5; }
      else { x = -8 + rand() * 16; z = 15.35 - rand() * 0.5; }
      dummy.position.set(x, 0.02, z);
      dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI, (rand() - 0.5) * 0.25);
      dummy.scale.setScalar(0.6 + rand() * 1.1);
      dummy.updateMatrix();
      tufts.setMatrixAt(i, dummy.matrix);
      col.setHex(0x4f8f43).multiplyScalar(0.75 + rand() * 0.4);
      tufts.setColorAt(i, col);
    }
    tufts.receiveShadow = true;
    this.scene.add(tufts);

    // flowers along the field edge
    const flowerGeo = new THREE.IcosahedronGeometry(0.075, 0);
    const flowers = new THREE.InstancedMesh(
      flowerGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }),
      90,
    );
    const palette = [0xffd873, 0xf6f1dd, 0xe88ab0, 0x9ecbff, 0xff9d63];
    for (let i = 0; i < 90; i += 1) {
      let x = 0;
      let z = 0;
      if (i % 2 === 0) {
        x = (rand() < 0.5 ? -1 : 1) * (8.25 - rand() * 0.35);
        z = -15.2 + rand() * 30.4;
      } else {
        x = -8 + rand() * 16;
        z = (rand() < 0.5 ? -1 : 1) * (15.25 - rand() * 0.35);
      }
      dummy.position.set(x, 0.15 + rand() * 0.08, z);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.setScalar(0.7 + rand() * 0.7);
      dummy.updateMatrix();
      flowers.setMatrixAt(i, dummy.matrix);
      col.setHex(palette[Math.floor(rand() * palette.length)]);
      flowers.setColorAt(i, col);
    }
    this.scene.add(flowers);

    // a handful of low bushes just outside the wall
    const bushGeo = new THREE.IcosahedronGeometry(0.5, 0);
    const bushes = new THREE.InstancedMesh(
      bushGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }),
      34,
    );
    for (let i = 0; i < 34; i += 1) {
      const side = i % 4;
      let x = 0;
      let z = 0;
      if (side === 0) { x = -11.2 - rand() * 4; z = -15 + rand() * 30; }
      else if (side === 1) { x = 11.2 + rand() * 4; z = -15 + rand() * 30; }
      else if (side === 2) { x = -10 + rand() * 20; z = -18.6 - rand() * 3; }
      else { x = -10 + rand() * 20; z = 18.6 + rand() * 3; }
      dummy.position.set(x, 0.18 + rand() * 0.12, z);
      dummy.rotation.set(rand(), rand() * Math.PI, rand());
      dummy.scale.set(0.55 + rand() * 1.1, 0.45 + rand() * 0.8, 0.55 + rand() * 1.1);
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      col.setHex(0x3e7d3f).multiplyScalar(0.7 + rand() * 0.5);
      bushes.setColorAt(i, col);
    }
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    this.scene.add(bushes);
  }

  private buildForest(): void {
    const rand = seededRandom(9901);
    const count = 76;
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 1.0, 5);
    trunkGeo.translate(0, 0.5, 0);
    const cone1 = new THREE.ConeGeometry(1.02, 1.55, 6);
    cone1.translate(0, 1.5, 0);
    const cone2 = new THREE.ConeGeometry(0.78, 1.3, 6);
    cone2.translate(0, 2.16, 0);
    const cone3 = new THREE.ConeGeometry(0.52, 1.05, 6);
    cone3.translate(0, 2.8, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3427, roughness: 0.98, flatShading: true });
    const leafMatA = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const leafMatB = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const leafMatC = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const leavesA = new THREE.InstancedMesh(cone1, leafMatA, count);
    const leavesB = new THREE.InstancedMesh(cone2, leafMatB, count);
    const leavesC = new THREE.InstancedMesh(cone3, leafMatC, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      let x = 0;
      let z = 0;
      const side = i % 4;
      if (side === 0) { x = -13 - rand() * 16; z = -24 + rand() * 48; }
      else if (side === 1) { x = 13 + rand() * 16; z = -24 + rand() * 48; }
      else if (side === 2) { x = -18 + rand() * 36; z = -21 - rand() * 14; }
      else { x = -18 + rand() * 36; z = 21 + rand() * 14; }
      const scale = 0.75 + rand() * 1.35;
      dummy.position.set(x, -0.1, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.85 + rand() * 0.35), scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      leavesA.setMatrixAt(i, dummy.matrix);
      leavesB.setMatrixAt(i, dummy.matrix);
      leavesC.setMatrixAt(i, dummy.matrix);
      const shade = 0.7 + rand() * 0.45;
      col.setHex(0x2e6a3f).multiplyScalar(shade);
      leavesA.setColorAt(i, col);
      col.setHex(0x397b46).multiplyScalar(shade);
      leavesB.setColorAt(i, col);
      col.setHex(0x468c4e).multiplyScalar(shade);
      leavesC.setColorAt(i, col);
    }
    trunks.castShadow = false;
    leavesA.castShadow = false;
    leavesB.castShadow = false;
    leavesC.castShadow = false;
    this.scene.add(trunks, leavesA, leavesB, leavesC);

    // a few detailed trees near the corners
    for (let i = 0; i < 6; i += 1) {
      const tree = instantiate('prop_tree');
      const angle = (i / 6) * Math.PI * 2 + 0.3;
      tree.position.set(Math.cos(angle) * (15 + rand() * 4), -0.12, Math.sin(angle) * (20 + rand() * 4));
      tree.scale.setScalar(0.85 + rand() * 0.65);
      tree.rotation.y = rand() * Math.PI * 2;
      tree.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      this.scene.add(tree);
    }
  }

  private buildGrandstand(): void {
    const stand = new THREE.Group();
    const rand = seededRandom(31415);
    const stone = new THREE.MeshStandardMaterial({ color: 0xa38f6a, roughness: 0.96, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x6f5e45, roughness: 0.98, flatShading: true });
    const base = new THREE.Mesh(new THREE.BoxGeometry(19, 0.7, 4.2), dark);
    base.position.set(0, 0.35, 0);
    base.receiveShadow = true;
    stand.add(base);
    for (let i = 0; i < 3; i += 1) {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(18.4, 0.52, 0.95), stone);
      tier.position.set(0, 0.72 + i * 0.48, -0.3 + i * 0.9);
      tier.castShadow = true;
      tier.receiveShadow = true;
      stand.add(tier);
    }
    const crowdGeo = new THREE.SphereGeometry(0.115, 6, 4);
    const crowd = new THREE.InstancedMesh(
      crowdGeo,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }),
      78,
    );
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const palette = [0xd94b4b, 0xf0d18a, 0xe9e2cf, 0x4d7fd1, 0x8f3d3d];
    let idx = 0;
    for (let row = 0; row < 3; row += 1) {
      for (let i = 0; i < 26; i += 1) {
        dummy.position.set(-7.8 + i * 0.625, 1.1 + row * 0.48, 0.08 + row * 0.9);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.setScalar(0.8 + rand() * 0.5);
        dummy.updateMatrix();
        crowd.setMatrixAt(idx, dummy.matrix);
        col.setHex(palette[Math.floor(rand() * palette.length)]);
        crowd.setColorAt(idx, col);
        idx += 1;
      }
    }
    stand.add(crowd);

    // Open-air royal stand: rear wall with banners and tall pennants, so the
    // top-down camera sees a lively crowd instead of a giant roof slab.
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b4c2c, roughness: 0.9, flatShading: true });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xc53a3a, roughness: 0.8, side: THREE.DoubleSide });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe3bd6a, roughness: 0.4, metalness: 0.45, flatShading: true });
    const back = new THREE.Mesh(new THREE.BoxGeometry(18.8, 2.55, 0.42), stone);
    back.position.set(0, 1.55, -2.35);
    back.castShadow = true;
    back.receiveShadow = true;
    stand.add(back);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.13, 0.5), goldMat);
    trim.position.set(0, 2.86, -2.35);
    stand.add(trim);
    const bannerGeo = new THREE.PlaneGeometry(1.08, 1.55);
    for (const x of [-6.6, -3.3, 0, 3.3, 6.6]) {
      const banner = new THREE.Mesh(bannerGeo, this.bannerMaterials![1]);
      banner.position.set(x, 1.85, -2.13);
      stand.add(banner);
    }
    for (const x of [-7.6, 0, 7.6]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.7, 5), poleMat);
      pole.position.set(x, 3.7, -2.35);
      stand.add(pole);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 5, 4), goldMat);
      finial.position.set(x, 4.58, -2.35);
      stand.add(finial);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.55), flagMat);
      flag.position.set(x + 0.5, 4.25, -2.35);
      stand.add(flag);
    }

    stand.position.set(0, -0.1, -19.6);
    this.scene.add(stand);
  }

  private buildTorches(): void {
    const torchPositions: [number, number][] = [
      [-3.35, -2.35], [3.35, -2.35], [-3.35, 2.35], [3.35, 2.35],
      [-7.7, -2.35], [7.7, -2.35], [-7.7, 2.35], [7.7, 2.35],
    ];
    torchPositions.forEach(([x, z], i) => {
      const torch = instantiate('prop_torch');
      torch.position.set(x, 0.0, z);
      torch.rotation.y = Math.random() * Math.PI * 2;
      torch.scale.setScalar(1.08);
      torch.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.castShadow = true;
      });
      this.scene.add(torch);
      // Only the four outer torches carry real lights; the inner pair stays
      // emissive-only so the shader light count stays sane.
      if (i >= 4) {
        const light = new THREE.PointLight(0xffad62, 2.0, 7.0, 2);
        light.position.set(x, 1.6, z);
        this.scene.add(light);
        this.torchLights.push(light);
      }
    });
  }

  private buildMotes(): void {
    const count = 70;
    const cvs = document.createElement('canvas');
    cvs.width = 32;
    cvs.height = 32;
    const c = cvs.getContext('2d')!;
    const grad = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,244,200,1)');
    grad.addColorStop(0.4, 'rgba(255,236,170,.55)');
    grad.addColorStop(1, 'rgba(255,230,160,0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const rand = seededRandom(808);
    for (let i = 0; i < count; i += 1) {
      const x = -9 + rand() * 18;
      const y = 0.4 + rand() * 3.4;
      const z = -15 + rand() * 30;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: tex,
      size: 0.17,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      sizeAttenuation: true,
    });
    this.motes = new THREE.Points(geo, mat);
    this.moteBase = base;
    this.scene.add(this.motes);
  }

  // ------------------------------------------------------------------- view
  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    if (this.battleView) this.fitBattleCamera();
  }

  /**
   * Fit the whole arena (both king towers included) between the top HUD and
   * the hand bar. The camera distance is derived from the current aspect so
   * portrait / narrow iframe windows still show the complete battlefield.
   */
  private fitBattleCamera(): void {
    const target = new THREE.Vector3(0, 0.55, -0.4);
    const pitch = THREE.MathUtils.degToRad(63);
    const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const points: THREE.Vector3[] = [];
    // Keep a small visual margin around the playable core.
    for (const z of [-ARENA.halfLength + 0.4, ARENA.halfLength - 0.4]) {
      for (const x of [-ARENA.halfWidth + 0.3, ARENA.halfWidth - 0.3]) points.push(new THREE.Vector3(x, 0, z));
    }
    for (const sign of [-1, 1]) {
      for (const x of [-ARENA.princessX, ARENA.princessX]) {
        points.push(new THREE.Vector3(x, 4.7, sign * ARENA.princessZ));
      }
      points.push(new THREE.Vector3(0, 5.7, sign * ARENA.kingZ));
    }
    const safeX = 0.95;
    const safeTop = 0.86;
    const safeBottom = 0.68;
    let dist = 50;
    const cam = this.camera.clone();
    for (let i = 0; i < 10; i += 1) {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);
      let ratio = 1;
      for (const p of points) {
        const ndc = p.clone().project(cam);
        ratio = Math.max(ratio, Math.abs(ndc.x) / safeX);
        ratio = Math.max(ratio, ndc.y > 0 ? ndc.y / safeTop : -ndc.y / safeBottom);
      }
      if (Math.abs(ratio - 1) < 0.008) break;
      dist *= ratio * 1.01;
    }
    this.cameraPos.copy(target).addScaledVector(dir, dist);
    this.cameraTarget.copy(target);
  }

  setBattleCamera(instant = false): void {
    this.battleView = true;
    this.fitBattleCamera();
    if (instant) {
      this.camera.position.copy(this.cameraPos);
      this.camera.lookAt(this.cameraTarget);
    }
  }

  menuCamera(t: number): void {
    this.battleView = false;
    const a = Math.sin(t * 0.08) * 0.4;
    this.cameraPos.set(18.0 + Math.sin(a) * 2.5, 22.5, 33.0 + Math.cos(a) * 2.5);
    this.cameraTarget.set(-2.8, 1.2, 0.2 + Math.sin(a * 0.7) * 1.2);
  }

  update(dt: number, elapsed: number, menu: boolean): void {
    // river waves
    this.riverTime += dt;
    const pos = this.riverMesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = this.riverBase[i * 3];
      const z = this.riverBase[i * 3 + 2];
      pos.setY(i, Math.sin(x * 0.9 + this.riverTime * 1.5) * 0.026 + Math.cos(z * 2.4 + this.riverTime * 1.0) * 0.02);
    }
    pos.needsUpdate = true;
    this.riverMesh.geometry.computeVertexNormals();

    for (const ripple of this.ripples) {
      ripple.position.x += (ripple.userData.speed as number) * dt;
      if (ripple.position.x > 8.8) ripple.position.x = -8.8;
    }
    for (let i = 0; i < this.foam.length; i += 1) {
      const mat = this.foam[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.24 + Math.sin(elapsed * 1.6 + i * 1.7) * 0.08;
    }
    for (let i = 0; i < this.torchLights.length; i += 1) {
      const light = this.torchLights[i];
      light.intensity = 1.85 + Math.sin(elapsed * 9.5 + i * 1.7) * 0.32 + Math.sin(elapsed * 23 + i) * 0.1;
    }
    for (const cloud of this.cloudGroup.children) {
      cloud.position.x += (cloud.userData.speed as number) * dt;
      if (cloud.position.x > 48) cloud.position.x = -48;
    }
    if (this.motes && this.moteBase) {
      const arr = this.motes.geometry.attributes.position.array as Float32Array;
      for (let i = 0; i < arr.length / 3; i += 1) {
        const bx = this.moteBase[i * 3];
        const by = this.moteBase[i * 3 + 1];
        const bz = this.moteBase[i * 3 + 2];
        arr[i * 3] = bx + Math.sin(elapsed * 0.21 + i * 1.7) * 0.55;
        arr[i * 3 + 1] = by + Math.sin(elapsed * 0.7 + i * 0.9) * 0.3;
        arr[i * 3 + 2] = bz + Math.cos(elapsed * 0.17 + i * 1.3) * 0.45;
      }
      this.motes.geometry.attributes.position.needsUpdate = true;
    }

    // camera easing / shake
    if (menu) this.menuCamera(elapsed);
    const ease = 1 - Math.exp(-3.2 * dt);
    this.camera.position.lerp(this.cameraPos, ease);
    const look = this.cameraTarget.clone();
    if (this.shakeEnergy > 0.001) {
      this.shakeTime += dt;
      this.shakeEnergy *= Math.exp(-4.5 * dt);
      const s = this.shakeEnergy;
      look.x += Math.sin(this.shakeTime * 42) * s;
      look.y += Math.cos(this.shakeTime * 37) * s * 0.5;
      look.z += Math.sin(this.shakeTime * 31) * s;
    }
    this.camera.lookAt(look);
  }

  shake(power: number): void {
    this.shakeEnergy = Math.max(this.shakeEnergy, power);
  }

  setQuality(quality: 'high' | 'low'): void {
    this.usePost = quality === 'high';
    this.renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = quality === 'high';
    this.sunLight.castShadow = quality === 'high';
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.resize();
  }

  screenToArena(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x, z: hit.z };
  }

  render(): void {
    if (this.usePost) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
