import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { instantiate } from './modelLib';

export const ARENA = {
  halfWidth: 9,
  halfLength: 16,
  riverHalf: 1.5,
  bridgeX: 5,
  bridgeHalf: 1.4,
  princessX: 5,
  princessZ: 6,
  kingZ: 14,
  deployMinZ: 1.8,
  deployMaxZ: 15.4,
} as const;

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
  private cameraTarget = new THREE.Vector3(0, 0.5, -1.5);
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

  constructor(canvas: HTMLCanvasElement, effectsGroup: THREE.Group) {
    this.canvas = canvas;
    this.effects = effectsGroup;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 220);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraTarget);

    this.scene.background = new THREE.Color(0x86c7d9);
    this.scene.fog = new THREE.Fog(0xd8c8a8, 96, 190);

    const hemi = new THREE.HemisphereLight(0xd8eeff, 0x42502c, 1.18);
    this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xffdfaa, 1.7);
    this.sunLight.position.set(16, 24, 11);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -24;
    this.sunLight.shadow.camera.right = 24;
    this.sunLight.shadow.camera.top = 28;
    this.sunLight.shadow.camera.bottom = -28;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 80;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.35, 1.0);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.effects);
    this.buildEnvironment();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------------------------------------------------------- scenery
  private ground(z0: number, z1: number, seed: number): THREE.Mesh {
    const len = z1 - z0;
    const geo = new THREE.PlaneGeometry(ARENA.halfWidth * 2, len, 24, Math.max(10, Math.round(len * 1.4)));
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, z0 + len / 2);
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const c1 = new THREE.Color(0x5aa34c);
    const c2 = new THREE.Color(0x4c9143);
    const c3 = new THREE.Color(0x6cb45a);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const edge = Math.min(1, (ARENA.halfWidth - Math.abs(x)) / 1.2);
      const h = Math.sin(x * 1.7 + seed) * 0.035 + Math.cos(z * 1.3 - seed) * 0.04 + Math.random() * 0.035;
      pos.setY(i, h * edge);
      const checker = (Math.floor((x + 12) / 1.25) + Math.floor((z + 20) / 1.25)) % 2 === 0;
      const c = (checker ? c1 : c2).clone().lerp(c3, Math.random() * 0.25);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private buildEnvironment(): void {
    // Gradient sky dome. The horizon is warm, the zenith stays cool; bloom
    // picks up the brightest sliver without washing out the arena.
    const skyGeo = new THREE.SphereGeometry(92, 20, 12);
    const skyPos = skyGeo.attributes.position;
    const skyColors: number[] = [];
    const zenith = new THREE.Color(0x3e7ea8);
    const horizon = new THREE.Color(0xf2c98a);
    const lower = new THREE.Color(0x8fa07a);
    const tmp = new THREE.Color();
    for (let i = 0; i < skyPos.count; i += 1) {
      const y = skyPos.getY(i) / 92;
      if (y >= 0) tmp.copy(horizon).lerp(zenith, Math.pow(y, 0.62));
      else tmp.copy(horizon).lerp(lower, Math.min(1, -y * 2));
      skyColors.push(tmp.r, tmp.g, tmp.b);
    }
    skyGeo.setAttribute('color', new THREE.Float32BufferAttribute(skyColors, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -10;
    this.scene.add(sky);

    // outside land
    const outside = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x33622f, roughness: 1 }),
    );
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = -0.28;
    outside.receiveShadow = true;
    this.scene.add(outside);

    this.ground(ARENA.riverHalf, ARENA.halfLength, 1.2);
    this.ground(-ARENA.halfLength, -ARENA.riverHalf, 4.6);

    // river banks
    for (const side of [-1, 1]) {
      const bank = new THREE.Mesh(
        new THREE.BoxGeometry(ARENA.halfWidth * 2, 0.32, 0.42),
        new THREE.MeshStandardMaterial({ color: 0xb9a77a, roughness: 0.95, flatShading: true }),
      );
      bank.position.set(0, 0.04, side * (ARENA.riverHalf + 0.18));
      bank.receiveShadow = true;
      this.scene.add(bank);
    }

    // river surface
    const riverGeo = new THREE.PlaneGeometry(ARENA.halfWidth * 2, ARENA.riverHalf * 2, 36, 6);
    riverGeo.rotateX(-Math.PI / 2);
    this.riverBase = (riverGeo.attributes.position.array as Float32Array).slice();
    const riverMat = new THREE.MeshStandardMaterial({
      color: 0x2b8db3, roughness: 0.18, metalness: 0.08, transparent: true, opacity: 0.9, flatShading: true,
    });
    this.riverMesh = new THREE.Mesh(riverGeo, riverMat);
    this.riverMesh.position.y = -0.08;
    this.riverMesh.receiveShadow = true;
    this.scene.add(this.riverMesh);

    // little foam ripples
    const rippleMat = new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.35 });
    for (let i = 0; i < 9; i += 1) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9 + Math.random() * 1.2, 0.08), rippleMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(-9 + Math.random() * 18, 0.01, -1.4 + Math.random() * 2.8);
      m.userData.speed = 0.25 + Math.random() * 0.4;
      this.ripples.push(m);
      this.scene.add(m);
    }

    // bridges
    for (const x of [-ARENA.bridgeX, ARENA.bridgeX]) {
      const bridge = instantiate('prop_bridge');
      bridge.position.set(x, 0.02, 0);
      bridge.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
      });
      this.scene.add(bridge);
    }

    // Warm torches flanking the river crossings. Bloom picks up their flames.
    for (const x of [-ARENA.bridgeX - 2.15, ARENA.bridgeX + 2.15]) {
      for (const z of [-2.65, 2.65]) {
        const torch = instantiate('prop_torch');
        torch.position.set(x, -0.05, z);
        torch.rotation.y = Math.random() * Math.PI * 2;
        torch.scale.setScalar(0.95);
        torch.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) mesh.castShadow = true;
        });
        this.scene.add(torch);
        const light = new THREE.PointLight(0xffad62, 2.4, 7.5, 2);
        light.position.set(x, 1.55, z);
        this.scene.add(light);
        this.torchLights.push(light);
      }
    }

    // perimeter rocks and trees
    const rand = (seed: number) => {
      let s = seed;
      return () => {
        s = (s * 16807) % 2147483647;
        return s / 2147483647;
      };
    };
    const r = rand(421);
    for (let i = 0; i < 26; i += 1) {
      const side = Math.floor(r() * 4);
      let x = 0;
      let z = 0;
      if (side === 0) { x = -ARENA.halfWidth - 1 - r() * 3; z = -ARENA.halfLength + 1 + r() * (ARENA.halfLength * 2 - 2); }
      else if (side === 1) { x = ARENA.halfWidth + 1 + r() * 3; z = -ARENA.halfLength + 1 + r() * (ARENA.halfLength * 2 - 2); }
      else if (side === 2) { x = -ARENA.halfWidth + 1 + r() * (ARENA.halfWidth * 2 - 2); z = -ARENA.halfLength - 1.5 - r() * 4; }
      else { x = -ARENA.halfWidth + 1 + r() * (ARENA.halfWidth * 2 - 2); z = ARENA.halfLength + 1.5 + r() * 4; }
      if (r() > 0.45) {
        const tree = instantiate('prop_tree');
        tree.position.set(x, -0.15, z);
        tree.scale.setScalar(0.7 + r() * 0.8);
        tree.rotation.y = r() * Math.PI * 2;
        tree.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        this.scene.add(tree);
      } else {
        const rock = instantiate('prop_rock');
        rock.position.set(x, -0.2, z);
        rock.scale.setScalar(0.6 + r() * 1.1);
        rock.rotation.y = r() * Math.PI * 2;
        rock.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        this.scene.add(rock);
      }
    }

    // low bushes and flowers soften the arena edges
    const bushRand = rand(921);
    for (let i = 0; i < 18; i += 1) {
      const side = i % 4;
      let x = 0;
      let z = 0;
      if (side === 0) { x = -ARENA.halfWidth - 0.7 - bushRand() * 2.2; z = -ARENA.halfLength + 2 + bushRand() * (ARENA.halfLength * 2 - 4); }
      else if (side === 1) { x = ARENA.halfWidth + 0.7 + bushRand() * 2.2; z = -ARENA.halfLength + 2 + bushRand() * (ARENA.halfLength * 2 - 4); }
      else if (side === 2) { x = -ARENA.halfWidth + 2 + bushRand() * (ARENA.halfWidth * 2 - 4); z = -ARENA.halfLength - 0.7 - bushRand() * 2; }
      else { x = -ARENA.halfWidth + 2 + bushRand() * (ARENA.halfWidth * 2 - 4); z = ARENA.halfLength + 0.7 + bushRand() * 2; }
      const bush = instantiate('prop_bush');
      bush.position.set(x, -0.16, z);
      bush.scale.setScalar(0.65 + bushRand() * 0.65);
      bush.rotation.y = bushRand() * Math.PI * 2;
      bush.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
      this.scene.add(bush);
    }

    // distant low-poly hills / mountains
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x487d52, roughness: 1, flatShading: true });
    const hillMat2 = new THREE.MeshStandardMaterial({ color: 0x355f45, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2;
      const dist = 46 + (i % 3) * 9;
      const h = 10 + (i % 5) * 3;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(9 + (i % 4) * 2, h, 6), i % 2 ? hillMat : hillMat2);
      hill.position.set(Math.cos(angle) * dist, h / 2 - 2, Math.sin(angle) * dist);
      hill.rotation.y = angle;
      this.scene.add(hill);
    }

    // a few slow clouds (flat blobs high above)
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
    for (let i = 0; i < 7; i += 1) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 4; j += 1) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(1.4 + Math.random(), 6, 4), cloudMat);
        puff.position.set(j * 1.6 - 2.4, Math.random() * 0.4, Math.random() * 0.8);
        puff.scale.y = 0.55;
        cloud.add(puff);
      }
      cloud.position.set(-30 + Math.random() * 60, 24 + Math.random() * 8, -35 + Math.random() * 25);
      cloud.userData.speed = 0.2 + Math.random() * 0.3;
      this.cloudGroup.add(cloud);
    }
    this.scene.add(this.cloudGroup);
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
    const target = new THREE.Vector3(0, 0.55, 0.4);
    const pitch = THREE.MathUtils.degToRad(56);
    const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const points: THREE.Vector3[] = [];
    // Keep a small visual margin around the playable core.
    for (const z of [-ARENA.halfLength + 0.4, ARENA.halfLength - 0.4]) {
      for (const x of [-ARENA.halfWidth + 0.3, ARENA.halfWidth - 0.3]) points.push(new THREE.Vector3(x, 0, z));
    }
    for (const z of [-ARENA.kingZ, ARENA.kingZ]) {
      points.push(new THREE.Vector3(0, 5.4, z));
      points.push(new THREE.Vector3(-ARENA.princessX, 4.4, z));
      points.push(new THREE.Vector3(ARENA.princessX, 4.4, z));
    }
    const safeX = 0.94;
    const safeTop = 0.82;
    const safeBottom = 0.72;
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
    const a = t * 0.12;
    this.cameraPos.set(Math.sin(a) * 18, 26.5, 25 + Math.cos(a) * 3);
    this.cameraTarget.set(0, 0.8, -2.0);
  }

  update(dt: number, elapsed: number, menu: boolean): void {
    // river waves
    this.riverTime += dt;
    const pos = this.riverMesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = this.riverBase[i * 3];
      const z = this.riverBase[i * 3 + 2];
      pos.setY(i, Math.sin(x * 0.9 + this.riverTime * 1.4) * 0.035 + Math.cos(z * 2.1 + this.riverTime * 0.9) * 0.025);
    }
    pos.needsUpdate = true;
    this.riverMesh.geometry.computeVertexNormals();

    for (const ripple of this.ripples) {
      ripple.position.x += (ripple.userData.speed as number) * dt;
      if (ripple.position.x > 9.5) ripple.position.x = -9.5;
    }
    for (let i = 0; i < this.torchLights.length; i += 1) {
      const light = this.torchLights[i];
      light.intensity = 2.15 + Math.sin(elapsed * 9.5 + i * 1.7) * 0.35 + Math.sin(elapsed * 23 + i) * 0.12;
    }
    for (const cloud of this.cloudGroup.children) {
      cloud.position.x += (cloud.userData.speed as number) * dt;
      if (cloud.position.x > 38) cloud.position.x = -38;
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

