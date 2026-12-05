import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TEAM_COLORS_HEX, type Team } from '../core/cards';

const loader = new GLTFLoader();
const templates = new Map<string, THREE.Group>();
const styledMaterials = new Map<string, THREE.Material>();

/** View-space Fresnel rim so team silhouettes read against the arena. */
function addRimLight(material: THREE.MeshStandardMaterial, color: THREE.ColorRepresentation, strength: number): void {
  if (material.userData.lowpolyRim) return;
  material.userData.lowpolyRim = true;
  const rimColor = new THREE.Color(color);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: rimColor };
    shader.uniforms.rimStrength = { value: strength };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;')
      .replace(
        '#include <output_fragment>',
        `float lowpolyRim = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 2.2);
        outgoingLight += rimColor * (lowpolyRim * rimStrength);
        #include <output_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'clash-lowpoly-rim-v1';
  material.needsUpdate = true;
}

function styleMaterials(root: THREE.Object3D, team: Team): void {
  const color = TEAM_COLORS_HEX[team];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material as THREE.Material | THREE.Material[];
    const apply = (mat: THREE.Material): THREE.Material => {
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
      const key = `${mat.uuid}:${color}`;
      let styled = styledMaterials.get(key);
      if (!styled) {
        styled = mat.clone();
        const std = styled as THREE.MeshStandardMaterial;
        std.flatShading = true;
        addRimLight(std, color, 0.26);
        styledMaterials.set(key, styled);
      }
      return styled;
    };
    mesh.material = Array.isArray(source) ? source.map(apply) : apply(source);
  });
}

export const MODEL_KEYS = [
  'unit_skeleton', 'unit_goblin', 'unit_archer', 'unit_knight', 'unit_barbarian',
  'unit_giant', 'unit_musketeer', 'unit_hog', 'unit_dragon', 'unit_wizard',
  'unit_minion', 'unit_valkyrie', 'unit_prince', 'unit_witch', 'unit_minipekka', 'unit_balloon', 'unit_bomber',
  'building_cannon', 'tower_princess', 'tower_king', 'prop_arena_tower',
  'prop_tree', 'prop_bush', 'prop_rock', 'prop_bridge', 'prop_torch',
  'spell_fireball', 'spell_arrows',
];

export async function loadModels(onProgress?: (loaded: number, total: number) => void): Promise<void> {
  let loaded = 0;
  await Promise.all(MODEL_KEYS.map(async (key) => {
    const gltf = await loader.loadAsync(`assets/models/generated/${key}.glb`);
    const scene = gltf.scene;
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.frustumCulled = true;
      }
    });
    templates.set(key, scene);
    loaded += 1;
    onProgress?.(loaded, MODEL_KEYS.length);
  }));
}

export function modelTemplate(key: string): THREE.Group {
  const model = templates.get(key);
  if (!model) throw new Error(`model ${key} not loaded`);
  return model;
}

let blobTexture: THREE.CanvasTexture | null = null;

export function getBlobShadowTexture(): THREE.CanvasTexture {
  if (blobTexture) return blobTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  blobTexture = new THREE.CanvasTexture(canvas);
  blobTexture.colorSpace = THREE.SRGBColorSpace;
  return blobTexture;
}

export function instantiate(key: string, team?: Team, scale = 1): THREE.Group {
  const root = modelTemplate(key).clone(true);
  root.scale.setScalar(scale);
  if (team !== undefined) {
    tintTeam(root, TEAM_COLORS_HEX[team]);
    styleMaterials(root, team);
  }
  return root;
}

/** Clone team materials once per source material + colour, so all instances share them. */
const teamMaterials = new Map<string, THREE.Material>();

export function tintTeam(root: THREE.Object3D, color: number): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const source = mesh.material as THREE.Material | THREE.Material[];
    const apply = (mat: THREE.Material): THREE.Material => {
      if (mat.name !== 'team') return mat;
      const key = `${mat.uuid}:${color}`;
      let clone = teamMaterials.get(key);
      if (!clone) {
        clone = mat.clone();
        const std = clone as THREE.MeshStandardMaterial;
        if (std.color) std.color.setHex(color);
        if (std.emissive) {
          std.emissive.setHex(color);
          std.emissiveIntensity = 0.12;
        }
        teamMaterials.set(key, clone);
      }
      return clone;
    };
    mesh.material = Array.isArray(source) ? source.map(apply) : apply(source);
  });
}

const JOINTS = ['torso', 'head', 'armL', 'armR', 'legL', 'legR', 'wingL', 'wingR'] as const;
type JointName = typeof JOINTS[number];

interface Joint {
  group: THREE.Group;
  rest: THREE.Euler;
}

function sideOf(name: string): 'l' | 'r' | null {
  if (/(^|_)l($|_)/.test(name)) return 'l';
  if (/(^|_)r($|_)/.test(name)) return 'r';
  return null;
}

/**
 * Rebuild a lightweight pivot rig from the named Forma parts. No skinning is
 * required: each mesh is baked into a joint group positioned at its natural
 * pivot (hips, shoulders, wing roots), then rotated procedurally.
 */
export type AttackStyle = 'slash' | 'thrust' | 'shoot' | 'cast' | 'throw' | 'smash';

export class UnitRig {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly joints = new Map<JointName, Joint>();
  readonly height: number;
  private model: THREE.Object3D;
  private attackStyle: AttackStyle;
  private phase = Math.random() * Math.PI * 2;
  private t = Math.random() * 10;
  private state: 'idle' | 'walk' | 'attack' | 'die' = 'idle';
  private attackT = 0;
  private dieT = 0;
  private cur = new Map<JointName, THREE.Euler>();
  private target = new Map<JointName, THREE.Euler>();
  private bob = 0;

  constructor(model: THREE.Object3D, attackStyle: AttackStyle = 'slash') {
    this.model = model;
    this.attackStyle = attackStyle;
    model.updateMatrixWorld(true);
    this.root.add(this.body);
    this.body.add(model);

    const box = new THREE.Box3().setFromObject(model);
    this.height = Math.max(0.4, box.max.y - box.min.y);

    // Collect every mesh with its baked model-space bounding box.
    interface Part { mesh: THREE.Mesh; name: string; box: THREE.Box3 }
    const parts: Part[] = [];
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geom = mesh.geometry as THREE.BufferGeometry;
      geom.computeBoundingBox();
      const b = geom.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
      parts.push({ mesh, name: mesh.name || '', box: b });
    });

    const find = (n: string) => parts.find((p) => p.name === n);
    const torsoPart = find('torso') ?? find('body') ?? parts.reduce((a, b) => (b.box.getCenter(new THREE.Vector3()).length() < a.box.getCenter(new THREE.Vector3()).length() ? b : a));
    const headPart = find('head');
    const torsoPivot = torsoPart.box.min.clone();
    torsoPivot.x = torsoPart.box.getCenter(new THREE.Vector3()).x;
    torsoPivot.y = torsoPart.box.min.y;
    torsoPivot.z = torsoPart.box.getCenter(new THREE.Vector3()).z;

    const headPivot = headPart ? headPart.box.min.clone() : torsoPart.box.max.clone();
    if (headPart) {
      headPivot.x = headPart.box.getCenter(new THREE.Vector3()).x;
      headPivot.z = headPart.box.getCenter(new THREE.Vector3()).z;
    }

    const makeJoint = (name: JointName, parent: THREE.Object3D, pos: THREE.Vector3) => {
      const g = new THREE.Group();
      g.name = `joint_${name}`;
      g.position.copy(pos);
      parent.add(g);
      const joint: Joint = { group: g, rest: new THREE.Euler() };
      this.joints.set(name, joint);
      this.cur.set(name, new THREE.Euler());
      this.target.set(name, new THREE.Euler());
      return joint;
    };

    const torsoJoint = makeJoint('torso', this.body, new THREE.Vector3(0, 0, 0));
    torsoJoint.group.position.copy(torsoPivot);
    if (headPart) {
      makeJoint('head', torsoJoint.group, headPivot.clone().sub(torsoPivot));
    }

    const armPivots: Record<'l' | 'r', THREE.Vector3> = {
      l: new THREE.Vector3(-0.2, box.max.y * 0.7, 0),
      r: new THREE.Vector3(0.2, box.max.y * 0.7, 0),
    };
    for (const p of parts) {
      if (p.name.startsWith('arm_')) {
        const side = p.name.endsWith('_l') ? 'l' : p.name.endsWith('_r') ? 'r' : null;
        if (side) {
          const c = p.box.getCenter(new THREE.Vector3());
          armPivots[side].set(c.x, p.box.max.y, c.z);
        }
      }
    }
    makeJoint('armL', torsoJoint.group, armPivots.l.clone().sub(torsoPivot));
    makeJoint('armR', torsoJoint.group, armPivots.r.clone().sub(torsoPivot));

    const legPivots: Record<'l' | 'r', THREE.Vector3> = {
      l: new THREE.Vector3(-0.1, torsoPivot.y, 0),
      r: new THREE.Vector3(0.1, torsoPivot.y, 0),
    };
    for (const p of parts) {
      if (p.name.startsWith('leg_')) {
        const side = p.name.endsWith('_l') ? 'l' : p.name.endsWith('_r') ? 'r' : null;
        if (side) {
          const c = p.box.getCenter(new THREE.Vector3());
          legPivots[side].set(c.x, p.box.max.y, c.z);
        }
      }
    }
    makeJoint('legL', this.body, legPivots.l);
    makeJoint('legR', this.body, legPivots.r);

    // Wings are optional; their root sits on the inner edge of the wing mesh.
    const wingPivot: Partial<Record<'l' | 'r', THREE.Vector3>> = {};
    for (const side of ['l', 'r'] as const) {
      const wing = parts.find((p) => p.name === `wing_${side}`);
      if (!wing) continue;
      const c = wing.box.getCenter(new THREE.Vector3());
      const innerX = side === 'l' ? wing.box.max.x : wing.box.min.x;
      const pivot = new THREE.Vector3(innerX, c.y, c.z);
      wingPivot[side] = pivot;
      makeJoint(side === 'l' ? 'wingL' : 'wingR', torsoJoint.group, pivot.clone().sub(torsoPivot));
    }

    const armL = this.joints.get('armL')!.group;
    const armR = this.joints.get('armR')!.group;
    const legL = this.joints.get('legL')!.group;
    const legR = this.joints.get('legR')!.group;
    const head = this.joints.get('head')?.group ?? torsoJoint.group;
    const wingL = this.joints.get('wingL')?.group;
    const wingR = this.joints.get('wingR')?.group;

    const attach = (part: Part, joint: THREE.Group, pivot: THREE.Vector3) => {
      const geom = part.mesh.geometry.clone();
      geom.applyMatrix4(part.mesh.matrixWorld);
      geom.translate(-pivot.x, -pivot.y, -pivot.z);
      part.mesh.geometry = geom;
      part.mesh.position.set(0, 0, 0);
      part.mesh.rotation.set(0, 0, 0);
      part.mesh.scale.set(1, 1, 1);
      joint.add(part.mesh);
    };

    const torsoTop = torsoPivot.y + (torsoPart.box.max.y - torsoPart.box.min.y);
    for (const p of parts) {
      if (p === torsoPart || p === headPart) {
        if (p === torsoPart) attach(p, torsoJoint.group, torsoPivot);
        else attach(p, head, headPivot);
        continue;
      }
      const n = p.name;
      if (n.startsWith('arm_')) {
        const side = n.endsWith('_l') ? 'l' : 'r';
        attach(p, side === 'l' ? armL : armR, armPivots[side]);
      } else if (n.startsWith('hand_')) {
        const side = n.endsWith('_l') ? 'l' : 'r';
        attach(p, side === 'l' ? armL : armR, armPivots[side]);
      } else if (n.startsWith('leg_')) {
        const side = n.endsWith('_l') ? 'l' : 'r';
        attach(p, side === 'l' ? legL : legR, legPivots[side]);
      } else if (n.startsWith('foot_')) {
        const side = n.endsWith('_l') ? 'l' : 'r';
        attach(p, side === 'l' ? legL : legR, legPivots[side]);
      } else if (n.startsWith('weapon') || n.startsWith('shield')) {
        const useLeft = n.startsWith('shield');
        const pivot = useLeft ? armPivots.l : armPivots.r;
        attach(p, useLeft ? armL : armR, pivot);
      } else if (n === 'wing_l' && wingL) {
        attach(p, wingL, wingPivot.l!);
      } else if (n === 'wing_r' && wingR) {
        attach(p, wingR, wingPivot.r!);
      } else if (n.startsWith('wing_') && (wingL || wingR)) {
        attach(p, n.endsWith('_l') ? wingL! : wingR!, n.endsWith('_l') ? wingPivot.l! : wingPivot.r!);
      } else if (n.startsWith('pauldron_')) {
        attach(p, n.endsWith('_l') ? armL : armR, n.endsWith('_l') ? armPivots.l : armPivots.r);
      } else if (n === 'tail') {
        attach(p, torsoJoint.group, torsoPivot);
      } else {
        const c = p.box.getCenter(new THREE.Vector3());
        const isHeadPart = ['helmet', 'visor', 'plume', 'hat', 'hat_', 'hood', 'hair', 'beard', 'eye', 'horn', 'ear', 'snout', 'jaw', 'brow', 'nose'].some((s) => n.startsWith(s));
        if (isHeadPart && head !== torsoJoint.group && c.y > torsoTop - 0.12) attach(p, head, headPivot);
        else attach(p, torsoJoint.group, torsoPivot);
      }
    }
  }

  setState(state: 'idle' | 'walk' | 'attack' | 'die'): void {
    if (this.state === 'die') return;
    if (state === 'attack' && this.state !== 'attack') this.attackT = 0;
    this.state = state;
  }

  update(dt: number): void {
    this.t += dt;
    if (this.state === 'die') {
      this.dieT += dt;
      const k = Math.min(1, this.dieT * 2.4);
      this.root.rotation.z = (Math.PI / 2) * k;
      this.root.position.y = -0.25 * k;
      return;
    }
    const walk = this.state === 'walk';
    const attack = this.state === 'attack';
    if (attack) this.attackT += dt;
    this.phase += dt * (walk ? 7.2 : 1.6);

    const target = (j: JointName, x: number, y: number, z: number) => {
      const e = this.target.get(j);
      if (!e) return;
      e.set(x, y, z);
    };
    const legSwing = walk ? Math.sin(this.phase) * 0.62 : 0;
    const armSwing = walk ? -Math.sin(this.phase) * 0.48 : Math.sin(this.t * 1.5) * 0.04;
    target('legL', legSwing, 0, 0);
    target('legR', -legSwing, 0, 0);
    target('armL', -armSwing, 0, 0.04);
    target('armR', armSwing, 0, -0.04);
    target('torso', walk ? 0.05 : 0.015, 0, 0);
    target('head', walk ? Math.sin(this.phase * 0.5) * 0.03 : Math.sin(this.t * 1.1) * 0.02, 0, 0);
    if (this.joints.has('wingL')) {
      const flap = Math.sin(this.t * 9) * 0.55;
      target('wingL', 0, 0, flap + 0.15);
      target('wingR', 0, 0, -flap - 0.15);
    }
    if (attack) {
      const wind = Math.min(1, this.attackT / 0.18);
      const hit = Math.max(0, 1 - Math.abs(this.attackT - 0.26) / 0.2);
      switch (this.attackStyle) {
        case 'thrust':
          target('armR', -0.85 * wind + 1.45 * hit, 0, 0);
          target('armL', -0.35 * wind, 0, 0.1);
          target('torso', 0.16 * hit, -0.1 * hit, 0);
          break;
        case 'shoot':
          target('armR', -1.25 * wind, 0, 0);
          target('armL', -0.65 * wind, 0, 0.12);
          target('torso', -0.04 * wind, 0.05 * wind, 0);
          break;
        case 'cast':
          target('armR', -2.15 * wind, 0, 0.05);
          target('armL', -0.75 * wind, 0, -0.08);
          target('torso', -0.09 * wind, 0.06 * wind, 0);
          break;
        case 'throw':
          target('armR', -2.35 * wind + 1.6 * hit, 0, 0);
          target('armL', -0.4 * wind, 0, 0);
          target('torso', 0.12 * hit, -0.12 * hit, 0);
          break;
        case 'smash':
          target('armR', -1.9 * wind + 2.8 * hit, 0, 0);
          target('armL', -1.7 * wind + 2.4 * hit, 0, 0);
          target('torso', 0.2 * hit, 0, 0);
          break;
        default:
          target('armR', -1.6 * wind + 2.4 * hit, 0, 0);
          target('torso', 0.12 * hit, -0.08 * hit, 0);
          break;
      }
    }
    this.bob = walk ? Math.abs(Math.sin(this.phase)) * 0.035 : Math.sin(this.t * 1.6) * 0.012;
    this.body.position.y = this.bob;

    const k = 1 - Math.exp(-12 * dt);
    for (const j of JOINTS) {
      const joint = this.joints.get(j);
      if (!joint) continue;
      const c = this.cur.get(j)!;
      const t = this.target.get(j)!;
      c.x += (t.x - c.x) * k;
      c.y += (t.y - c.y) * k;
      c.z += (t.z - c.z) * k;
      joint.group.rotation.copy(c);
    }
  }

  dispose(): void {
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Materials are shared with the model template (except team clones,
      // which are shared through the global cache), so only geometry is ours.
      mesh.geometry?.dispose();
    });
  }
}




