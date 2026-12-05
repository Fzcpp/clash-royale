import * as THREE from 'three';
import type { CardDef, Team } from '../core/cards';
import type { AudioEngine } from './audio';
import type { Effects } from './effects';
import { getBlobShadowTexture, instantiate, UnitRig, type AttackStyle } from './modelLib';
import { ARENA } from './arena';

let nextId = 1;

function attackStyleFor(cardId: string): AttackStyle {
  if (cardId === 'archers' || cardId === 'musketeer') return 'shoot';
  if (cardId === 'wizard' || cardId === 'witch' || cardId === 'dragon') return 'cast';
  if (cardId === 'bomber') return 'throw';
  if (cardId === 'giant') return 'smash';
  if (cardId === 'prince') return 'thrust';
  return 'slash';
}

export interface BattleContext {
  scene: THREE.Scene;
  units: Unit[];
  towers: Tower[];
  projectiles: Projectile[];
  spells: SpellCast[];
  effects: Effects;
  audio: AudioEngine;
  time: number;
  dealAreaDamage(team: Team, x: number, z: number, radius: number, damage: number, towerMultiplier: number, hitAir: boolean): void;
  spawnSummon(cardId: string, team: Team, x: number, z: number): Unit | null;
  onUnitDied(unit: Unit): void;
  onTowerDestroyed(tower: Tower): void;
}

// ---------------------------------------------------------------- health bar
export class HealthBar {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private texture: THREE.CanvasTexture;
  private width: number;

  constructor(width = 1.0, height = 0.14, private fill = '#60d66a') {
    this.width = width;
    this.canvas.width = 160;
    this.canvas.height = 24;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.sprite = new THREE.Sprite(material);
    this.sprite.scale.set(width, height, 1);
    this.sprite.renderOrder = 20;
    this.set(1, 1);
  }

  set(value: number, max: number): void {
    const k = Math.max(0, Math.min(1, value / Math.max(1, max)));
    const c = this.ctx;
    c.clearRect(0, 0, 160, 24);
    c.fillStyle = 'rgba(8,10,14,.85)';
    c.fillRect(0, 2, 160, 20);
    c.fillStyle = '#0d1117';
    c.fillRect(3, 5, 154, 14);
    const grad = c.createLinearGradient(0, 0, 0, 24);
    const base = k > 0.55 ? this.fill : k > 0.25 ? '#ffd35a' : '#ff6d5e';
    grad.addColorStop(0, base);
    grad.addColorStop(0.55, base);
    grad.addColorStop(1, k > 0.55 ? this.fill : k > 0.25 ? '#e09a24' : '#c9332b');
    c.fillStyle = grad;
    c.fillRect(4, 6, 152 * k, 12);
    c.fillStyle = 'rgba(255,255,255,.22)';
    c.fillRect(4, 6, 152 * k, 3);
    c.strokeStyle = 'rgba(255,255,255,.28)';
    c.lineWidth = 1;
    c.strokeRect(3.5, 5.5, 153, 13);
    this.texture.needsUpdate = true;
  }

  setPosition(x: number, y: number, z: number): void {
    this.sprite.position.set(x, y, z);
  }

  dispose(): void {
    this.texture.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}

// -------------------------------------------------------------------- tower
export class Tower {
  readonly id = nextId++;
  readonly team: Team;
  readonly type: 'princess' | 'king';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly maxHp: number;
  hp: number;
  dead = false;
  active: boolean;
  readonly group = new THREE.Group();
  readonly bar: HealthBar;
  private ctx: BattleContext;
  private attackTimer = 0;
  private activationTimer = 0;
  private target: Unit | null = null;
  private model: THREE.Object3D;
  private barHeight: number;
  private flash = 0;
  private recoil = 0;
  private deathAge = 0;

  constructor(ctx: BattleContext, team: Team, type: 'princess' | 'king', x: number, z: number) {
    this.ctx = ctx;
    this.team = team;
    this.type = type;
    this.x = x;
    this.z = z;
    this.radius = type === 'king' ? 2.0 : 1.5;
    this.maxHp = type === 'king' ? 2400 : 1400;
    this.hp = this.maxHp;
    this.active = type === 'princess';

    this.model = instantiate(type === 'king' ? 'tower_king' : 'tower_princess', team, 1);
    this.model.rotation.y = team === 0 ? 0 : Math.PI;
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    this.group.add(this.model);
    this.group.position.set(x, 0, z);
    ctx.scene.add(this.group);

    const box = new THREE.Box3().setFromObject(this.model);
    this.barHeight = box.max.y - box.min.y + 0.45;
    this.bar = new HealthBar(type === 'king' ? 2.9 : 2.2, type === 'king' ? 0.26 : 0.21, team === 0 ? '#2f8fff' : '#f04444');
    this.bar.setPosition(x, this.barHeight, z);
    ctx.scene.add(this.bar.sprite);

    // A soft base ring, tinted per team.
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(this.radius + 0.05, this.radius + 0.25, 32),
      new THREE.MeshBasicMaterial({ color: team === 0 ? 0x3d9cff : 0xff4d4d, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.075;
    this.group.add(ring);
  }

  get dmg(): number { return 50; }
  get hitSpeed(): number { return this.type === 'king' ? 1.0 : 0.8; }
  get range(): number { return this.type === 'king' ? 7.0 : 7.5; }

  activate(): void {
    if (this.active) return;
    this.active = true;
    this.activationTimer = 4.0;
    this.ctx.effects.ring(this.x, this.z, 1, this.radius + 1.2, 0xffd35a, 0.6);
    this.ctx.audio.play('crown');
  }

  showBar(visible: boolean): void {
    this.bar.sprite.visible = visible && !this.dead;
  }

  update(dt: number): void {
    if (this.dead) {
      this.deathAge += dt;
      if (this.deathAge < 12 && Math.random() < dt * 2.2) {
        this.ctx.effects.spawn(this.x + (Math.random() - 0.5) * 0.7, 0.4, this.z + (Math.random() - 0.5) * 0.7, 1, new THREE.Color(0x3c3a35), { speed: 0.35, up: 1.1, size: 0.35, life: 1.2, gravity: -0.2, spread: 0.2 });
        if (Math.random() < 0.25) this.ctx.effects.spawn(this.x, 0.5, this.z, 1, new THREE.Color(0xff8a3a), { speed: 0.4, up: 1.2, size: 0.12, life: 0.5, gravity: 0.5 });
      }
      return;
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5);
      this.model.position.y = Math.sin(this.flash * 40) * 0.035;
    }
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil - dt * 6);
      this.model.position.z = -Math.sin(this.recoil * Math.PI) * 0.14;
    }
    if (!this.active) return;
    if (this.activationTimer > 0) {
      this.activationTimer = Math.max(0, this.activationTimer - dt);
      return;
    }
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    if (!this.target || this.target.dead) this.target = this.acquire();
    if (!this.target) return;
    const dist = Math.hypot(this.target.x - this.x, this.target.z - this.z);
    if (dist > this.range + this.target.radius) {
      this.target = null;
      return;
    }
    if (this.attackTimer <= 0) {
      this.attackTimer = this.hitSpeed;
      const from = new THREE.Vector3(this.x, this.barHeight - 0.7, this.z);
      const to = new THREE.Vector3(this.target.x, this.target.flying ? 1.7 : 0.8, this.target.z);
      this.ctx.projectiles.push(new Projectile(this.ctx, this.team, from, to, 13, this.dmg, 'arrow', this.target));
      this.ctx.audio.play('arrow');
      this.recoil = 1;
    }
  }

  private acquire(): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const unit of this.ctx.units) {
      if (unit.dead || unit.team === this.team) continue;
      const d = Math.hypot(unit.x - this.x, unit.z - this.z);
      if (d <= this.range + unit.radius && d < bestDist) {
        best = unit;
        bestDist = d;
      }
    }
    return best;
  }

  takeDamage(amount: number): void {
    if (this.dead) return;
    this.hp = Math.max(0, this.hp - amount);
    this.bar.set(this.hp, this.maxHp);
    this.flash = 1;
    if (amount >= 30) this.ctx.effects.floatText(this.x, this.barHeight - 0.15, this.z, String(Math.round(amount)), 0xffe2a6);
    if (this.type === 'king' && this.hp < this.maxHp) this.activate();
    if (this.hp <= 0) this.die();
  }

  private die(): void {
    this.dead = true;
    this.active = false;
    this.bar.sprite.visible = false;
    this.model.visible = false;
    this.ctx.effects.explosion(this.x, 1.2, this.z, this.type === 'king' ? 3 : 2.2);
    this.ctx.effects.dust(this.x, this.z, 0x8d8a78, 32);
    this.ctx.audio.play('towerdown');
    this.addRubble();
    this.ctx.onTowerDestroyed(this);
  }

  private addRubble(): void {
    const stone = new THREE.MeshStandardMaterial({ color: 0x7e7b70, roughness: 0.95, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x5a584f, roughness: 1, flatShading: true });
    const count = this.type === 'king' ? 10 : 7;
    for (let i = 0; i < count; i += 1) {
      const w = 0.25 + Math.random() * 0.55;
      const h = 0.15 + Math.random() * 0.4;
      const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.7 + Math.random() * 0.6)), i % 3 ? stone : dark);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * this.radius * 1.7;
      block.position.set(Math.cos(a) * r, h / 2 + 0.03, Math.sin(a) * r);
      block.rotation.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.5);
      block.userData.rubble = true;
      block.castShadow = true;
      block.receiveShadow = true;
      this.group.add(block);
    }
  }
}

// --------------------------------------------------------------------- unit
/**
 * Troop models were tuned for the old close camera. The battle camera now
 * frames the whole 18x32 arena, so make every troop 45% larger while keeping
 * collision radii, ranges and tower footprints at their official values.
 */
export const UNIT_VISUAL_SCALE = 1.45;

type UnitState = 'idle' | 'walk' | 'attack' | 'die';

export class Unit {
  readonly id = nextId++;
  readonly card: CardDef;
  readonly team: Team;
  x: number;
  z: number;
  y = 0;
  radius: number;
  maxHp: number;
  hp: number;
  dead = false;
  gone = false;
  readonly isBuilding: boolean;
  readonly flying: boolean;
  readonly group = new THREE.Group();
  readonly bar: HealthBar;
  rig: UnitRig | null = null;
  private ctx: BattleContext;
  private deployTimer: number;
  private attackTimer = 0;
  private target: Unit | Tower | null = null;
  private retarget = 0;
  private state: UnitState = 'idle';
  private facing = 0;
  private moved = 0;
  private chargeReady = false;
  private lifetime: number;
  private spawnTimer = 0;
  private shadow: THREE.Mesh;
  private teamRing: THREE.Mesh;
  private animTime = Math.random() * 10;
  private dieTimer = 0;
  private hitPulse = 0;
  private trailTimer = 0;
  private stunTimer = 0;
  private deployTotal = 1;
  private footTimer = 0;
  private visualScale = 1;

  constructor(ctx: BattleContext, card: CardDef, team: Team, x: number, z: number, opts: { deployTime?: number; summoned?: boolean } = {}) {
    this.ctx = ctx;
    this.card = card;
    this.team = team;
    this.x = x;
    this.z = z;
    this.radius = card.radius ?? 0.28;
    this.maxHp = card.hp ?? 100;
    this.hp = this.maxHp;
    this.flying = Boolean(card.flying);
    this.isBuilding = card.kind === 'building';
    this.deployTimer = opts.deployTime ?? card.deployTime ?? 1.0;
    this.deployTotal = Math.max(0.001, this.deployTimer);
    this.lifetime = card.lifetime ?? 0;
    this.x = Math.max(-ARENA.halfWidth + this.radius, Math.min(ARENA.halfWidth - this.radius, x));
    this.z = Math.max(-ARENA.halfLength + this.radius, Math.min(ARENA.halfLength - this.radius, z));

    this.visualScale = card.kind === 'troop' ? UNIT_VISUAL_SCALE : 1;
    const scale = (card.scale ?? 1) * (card.kind === 'troop' ? 0.97 + Math.random() * 0.06 : 1) * this.visualScale;
    this.rig = new UnitRig(instantiate(card.model!, team, scale), attackStyleFor(card.id));
    this.group.add(this.rig.root);
    this.group.position.set(this.x, 0, this.z);
    ctx.scene.add(this.group);

    const barWidth = card.kind === 'building' ? 0.9 : Math.max(0.55, Math.min(1.28, 0.72 * scale + 0.25));
    this.bar = new HealthBar(barWidth, 0.11, team === 0 ? '#54c9ff' : '#ff6b6b');
    const h = card.height !== undefined ? card.height * this.visualScale : this.rig.height;
    this.bar.setPosition(this.x, (this.flying ? 1.15 : 0) + h + 0.3, this.z);
    ctx.scene.add(this.bar.sprite);

    const visualRadius = this.radius * this.visualScale;
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(visualRadius * 3.1, visualRadius * 3.1),
      new THREE.MeshBasicMaterial({ map: getBlobShadowTexture(), transparent: true, opacity: 0.9, depthWrite: false, color: 0x08110a }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(this.x, 0.018, this.z);
    ctx.scene.add(this.shadow);

    this.teamRing = new THREE.Mesh(
      new THREE.RingGeometry(visualRadius * 1.02, visualRadius * 1.2, 20),
      new THREE.MeshBasicMaterial({ color: team === 0 ? 0x4aa8ff : 0xff5b5b, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.teamRing.rotation.x = -Math.PI / 2;
    this.teamRing.position.set(this.x, 0.026, this.z);
    ctx.scene.add(this.teamRing);

    if (!opts.summoned && this.deployTimer > 0) {
      ctx.effects.ring(this.x, this.z, 0.2, this.radius * 2.4, team === 0 ? 0x65c6ff : 0xff6b6b, 0.55);
      ctx.effects.dust(this.x, this.z, team === 0 ? 0x78c8ff : 0xff9a9a, 10);
      ctx.audio.play('deploy');
    }
    this.facing = team === 0 ? 0 : Math.PI;
    this.rig.root.rotation.y = this.facing;
  }

  get isDefensiveBuilding(): boolean {
    return this.isBuilding;
  }

  update(dt: number): void {
    this.animTime += dt;
    if (this.dead) {
      this.dieTimer += dt;
      this.rig?.update(dt);
      if (this.dieTimer > 1.0) this.remove();
      return;
    }
    if (this.lifetime > 0) {
      this.lifetime -= dt;
      if (this.lifetime <= 0) {
        this.die(false);
        return;
      }
    }
    if (this.hitPulse > 0) {
      this.hitPulse = Math.max(0, this.hitPulse - dt * 4);
      this.group.scale.setScalar(1 + Math.sin(this.hitPulse * 30) * 0.06 * this.hitPulse);
    }
    if (this.deployTimer > 0) {
      this.deployTimer -= dt;
      const k = 1 - Math.max(0, this.deployTimer) / this.deployTotal;
      const ease = 1 - Math.pow(1 - k, 3);
      if (this.rig) {
        this.rig.root.position.y = (this.flying ? -0.8 : -0.35) * (1 - ease);
        this.rig.root.scale.setScalar(0.82 + 0.18 * ease);
      }
      this.rig?.setState('idle');
      this.rig?.update(dt);
      return;
    }
    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      this.rig?.setState('idle');
      this.rig?.update(dt);
      this.ctx.effects.spawn(this.x, this.flying ? 1.15 : 0.55, this.z, 1, new THREE.Color(0x8fe6ff), { speed: 0.2, up: 0.8, size: 0.12, life: 0.25, gravity: 0 });
      return;
    }

    if (this.spawnTimer > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.card.spawner) {
        this.spawnTimer = this.card.spawner.interval;
        for (let i = 0; i < 3; i += 1) {
          const summon = this.ctx.spawnSummon(this.card.spawner.cardId, this.team, this.x + (i - 1) * 0.45, this.z + (Math.random() - 0.5) * 0.5);
          if (summon) summon.bar.sprite.visible = true;
        }
        this.ctx.effects.ring(this.x, this.z, 0.2, 0.9, 0xb05cff, 0.4);
      }
    } else if (this.card.spawner) {
      this.spawnTimer = this.card.spawner.interval;
    }

    if (this.isBuilding) {
      this.updateBuilding(dt);
      return;
    }

    this.retarget -= dt;
    if (this.retarget <= 0 || !this.target || (this.target as Unit).dead) {
      this.retarget = 0.22 + Math.random() * 0.12;
      this.target = this.acquire();
    }

    const target = this.target;
    if (!target) {
      this.rig?.setState('idle');
      this.rig?.update(dt);
      return;
    }
    const tx = (target as Unit).x;
    const tz = (target as Unit).z;
    const tr = (target as Unit).radius ?? 1.4;
    const dist = Math.hypot(tx - this.x, tz - this.z);
    const range = (this.card.range ?? 0.7) + tr + this.radius * 0.4;

    if (dist <= range) {
      this.face(tx, tz, dt);
      this.attackTimer = Math.max(0, this.attackTimer - dt);
      if (this.attackTimer <= 0) {
        this.attackTimer = this.card.hitSpeed ?? 1;
        this.performAttack(target);
      }
      this.rig?.setState('attack');
    } else {
      this.moveToward(tx, tz, dt);
      this.rig?.setState('walk');
    }
    this.rig?.update(dt);
    this.syncVisual();

    if (this.card.charge && this.moved > this.card.charge.distance && !this.chargeReady) {
      this.chargeReady = true;
      this.ctx.effects.ring(this.x, this.z, 0.2, 1.1, 0xffd35a, 0.5);
    }
    if (this.chargeReady) {
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.09;
        this.ctx.effects.spawn(this.x, 0.2, this.z, 2, new THREE.Color(0xffd35a), { speed: 0.7, up: 0.8, size: 0.12, life: 0.35, gravity: 1 });
      }
    }
  }

  private updateBuilding(dt: number): void {
    this.retarget -= dt;
    if (this.retarget <= 0 || !this.target || (this.target as Unit).dead) {
      this.retarget = 0.25;
      this.target = this.acquireBuildingTarget();
    }
    const target = this.target as Unit | null;
    if (target && !target.dead && !target.flying) {
      const dist = Math.hypot(target.x - this.x, target.z - this.z);
      if (dist <= (this.card.range ?? 5.5) + target.radius) {
        this.attackTimer = Math.max(0, this.attackTimer - dt);
        if (this.attackTimer <= 0) {
          this.attackTimer = this.card.hitSpeed ?? 1;
          this.ctx.projectiles.push(new Projectile(this.ctx, this.team, new THREE.Vector3(this.x, 0.9, this.z), new THREE.Vector3(target.x, 0.5, target.z), 11, this.card.dmg ?? 100, 'cannonball', target));
          this.ctx.audio.play('cannon');
          this.ctx.effects.spawn(this.x, 0.95, this.z, 4, new THREE.Color(0xffd08a), { speed: 1.2, up: 1.4, size: 0.12, life: 0.3 });
        }
      }
    }
    this.rig?.setState('idle');
    this.rig?.update(dt);
  }

  private acquireBuildingTarget(): Unit | null {
    let best: Unit | null = null;
    let bestDist = Infinity;
    for (const u of this.ctx.units) {
      if (u.dead || u.team === this.team || u.flying) continue;
      const d = Math.hypot(u.x - this.x, u.z - this.z);
      if (d < bestDist && d <= (this.card.range ?? 5.5) + u.radius) {
        best = u; bestDist = d;
      }
    }
    return best;
  }

  private acquire(): Unit | Tower | null {
    const canHitAir = this.card.targets === 'all';
    const onlyBuildings = this.card.targets === 'buildings';
    if (!onlyBuildings) {
      let best: Unit | null = null;
      let bestDist = Infinity;
      const aggro = Math.max(4.5, (this.card.range ?? 0.7) + 3.5);
      for (const u of this.ctx.units) {
        if (u.dead || u.team === this.team) continue;
        if (u.flying && !canHitAir) continue;
        if (u.isBuilding && u.team === this.team) continue;
        const d = Math.hypot(u.x - this.x, u.z - this.z);
        if (d < bestDist && d <= aggro + u.radius) {
          best = u; bestDist = d;
        }
      }
      if (best) return best;
    }
    // Defensive buildings never march at towers.
    if (this.isBuilding) return null;

    const enemyTowers = this.ctx.towers.filter((t) => !t.dead && t.team !== this.team);
    const princesses = enemyTowers.filter((t) => t.type === 'princess');
    const pool = princesses.length ? princesses : enemyTowers;
    let bestTower: Tower | null = null;
    let bestDist = Infinity;
    for (const t of pool) {
      const d = Math.hypot(t.x - this.x, t.z - this.z);
      if (d < bestDist) { bestTower = t; bestDist = d; }
    }
    return bestTower;
  }

  private moveToward(tx: number, tz: number, dt: number): void {
    const ownSide = this.team === 0 ? 1 : -1;
    const targetSide = tz > ARENA.riverHalf ? 1 : tz < -ARENA.riverHalf ? -1 : 0;
    const ownOnSide = this.z > ARENA.riverHalf ? 1 : this.z < -ARENA.riverHalf ? -1 : 0;
    let gx = tx;
    let gz = tz;
    if (!this.flying && targetSide !== 0 && ownOnSide !== targetSide) {
      const bridgeX = this.x < 0 ? -ARENA.bridgeX : ARENA.bridgeX;
      const nearBridge = Math.abs(this.z) < ARENA.riverHalf + 1.1 && Math.abs(this.x - bridgeX) < ARENA.bridgeHalf + 0.45;
      if (nearBridge) {
        gx = bridgeX;
        gz = targetSide * (ARENA.riverHalf + 0.8);
      } else {
        gx = bridgeX;
        gz = ownSide * (ARENA.riverHalf + 0.45);
      }
    } else if (!this.flying && ownOnSide === 0 && targetSide !== 0) {
      const bridgeX = this.x < 0 ? -ARENA.bridgeX : ARENA.bridgeX;
      gx = bridgeX;
      gz = targetSide * (ARENA.riverHalf + 1.0);
    }

    let dx = gx - this.x;
    let dz = gz - this.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) return;
    dx /= len;
    dz /= len;

    // Separation from other units and buildings.
    let sx = 0;
    let sz = 0;
    for (const u of this.ctx.units) {
      if (u === this || u.dead || u.flying !== this.flying) continue;
      const ddx = this.x - u.x;
      const ddz = this.z - u.z;
      const d = Math.hypot(ddx, ddz);
      const min = this.radius + u.radius + (u.isBuilding ? 0.2 : 0.05);
      if (d > 0.001 && d < min) {
        const push = (min - d) / min;
        sx += (ddx / d) * push;
        sz += (ddz / d) * push;
      }
    }
    for (const t of this.ctx.towers) {
      if (t.dead) continue;
      const ddx = this.x - t.x;
      const ddz = this.z - t.z;
      const d = Math.hypot(ddx, ddz);
      const min = this.radius + t.radius + 0.12;
      if (d > 0.001 && d < min) {
        const push = (min - d) / min;
        sx += (ddx / d) * push * 1.4;
        sz += (ddz / d) * push * 1.4;
      }
    }

    const speed = this.card.speed ?? 1;
    let vx = dx + sx * 1.8;
    let vz = dz + sz * 1.8;
    const vlen = Math.hypot(vx, vz) || 1;
    vx /= vlen;
    vz /= vlen;
    const step = speed * dt;
    this.x += vx * step;
    this.z += vz * step;
    this.moved += step;
    const margin = this.radius + 0.1;
    this.x = Math.max(-ARENA.halfWidth + margin, Math.min(ARENA.halfWidth - margin, this.x));
    this.z = Math.max(-ARENA.halfLength + margin, Math.min(ARENA.halfLength - margin, this.z));
    if (!this.flying && Math.abs(this.z) < ARENA.riverHalf + 0.35) {
      const bridgeX = this.x < 0 ? -ARENA.bridgeX : ARENA.bridgeX;
      if (Math.abs(this.x - bridgeX) < ARENA.bridgeHalf + 0.7) {
        const inner = ARENA.bridgeHalf - this.radius * 0.6;
        this.x = Math.max(bridgeX - inner, Math.min(bridgeX + inner, this.x));
      }
    }
    this.face(tx, tz, dt);
    if (this.card.id === 'giant' || this.card.id === 'hog' || this.card.id === 'mini-pekka' || this.card.id === 'prince') {
      this.footTimer -= dt;
      if (this.footTimer <= 0) {
        this.footTimer = 0.22;
        this.ctx.effects.dust(this.x, this.z, 0xc9b98a, 2);
      }
    }
  }

  private face(tx: number, tz: number, dt: number): void {
    const desired = Math.atan2(-(tx - this.x), -(tz - this.z));
    let diff = desired - this.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facing += diff * Math.min(1, dt * 12);
    if (this.rig) this.rig.root.rotation.y = this.facing;
  }

  private performAttack(target: Unit | Tower): void {
    const isRanged = (this.card.range ?? 0) > 2 || this.card.kind === 'building';
    let damage = this.card.dmg ?? 10;
    if (this.card.charge && this.chargeReady) {
      damage *= this.card.charge.multiplier;
      this.chargeReady = false;
      this.moved = 0;
      this.ctx.effects.ring(this.x, this.z, 0.3, 1.7, 0xffd35a, 0.4);
    }
    const targetY = target instanceof Unit ? (target.flying ? 1.7 : 0.85) : 1.05;
    if (isRanged) {
      const style: ProjectileStyle =
        this.card.id === 'musketeer' ? 'bullet' :
        this.card.id === 'bomber' ? 'cannonball' :
        this.card.id === 'dragon' || this.card.id === 'wizard' ? 'fireball' :
        this.card.id === 'witch' ? 'magic' : 'arrow';
      const from = new THREE.Vector3(this.x, this.flying ? 1.15 : this.card.height ? this.card.height * this.visualScale * 0.55 : 0.7, this.z);
      this.ctx.projectiles.push(new Projectile(this.ctx, this.team, from, new THREE.Vector3((target as Unit).x, targetY, (target as Unit).z), style === 'arrow' ? 14 : 12, damage, style, target, this.card.splash, 1, this.card.targets === 'all'));
      this.ctx.audio.play(style === 'bullet' ? 'gun' : style === 'fireball' ? 'fireball' : style === 'cannonball' ? 'cannon' : 'arrow');
    } else {
      this.applyMeleeDamage(target, damage);
      this.ctx.audio.play('sword');
      this.ctx.effects.burst((target as Unit).x, 0.8, (target as Unit).z, 0xfff0c8, 5, 0.7);
      this.ctx.effects.slash((target as Unit).x, 0.95, (target as Unit).z, this.team === 0 ? 0x8fd0ff : 0xff8a7a, Math.random() * Math.PI * 2);
    }
    if (this.card.splash && !isRanged) {
      const t = target as Unit;
      for (const u of this.ctx.units) {
        if (u === target || u.dead || u.team === this.team || u.flying !== t.flying) continue;
        if (Math.hypot(u.x - t.x, u.z - t.z) <= this.card.splash + u.radius) {
          u.takeDamage(damage * 0.85);
        }
      }
    }
  }

  private applyMeleeDamage(target: Unit | Tower, damage: number): void {
    if (target instanceof Unit) target.takeDamage(damage);
    else target.takeDamage(damage);
  }

  stun(seconds: number): void {
    if (this.dead) return;
    this.stunTimer = Math.max(this.stunTimer, seconds);
    this.ctx.effects.spawn(this.x, this.flying ? 1.15 : 0.55, this.z, 3, new THREE.Color(0x8fe6ff), { speed: 1.2, up: 1.2, size: 0.12, life: 0.3 });
  }

  takeDamage(amount: number): void {
    if (this.dead) return;
    this.hp = Math.max(0, this.hp - amount);
    this.bar.set(this.hp, this.maxHp);
    this.hitPulse = 1;
    if (amount >= 50) this.ctx.effects.floatText(this.x, (this.flying ? 1.35 : 0.75) + (this.card.height ?? 1) * this.visualScale * 0.35, this.z, String(Math.round(amount)), this.team === 0 ? 0xa8dcff : 0xffc0b4);
    if (this.hp <= 0) this.die(true);
  }

  die(byEnemy: boolean): void {
    if (this.dead) return;
    this.dead = true;
    this.state = 'die';
    this.bar.sprite.visible = false;
    this.shadow.visible = false;
    this.rig?.setState('die');
    this.ctx.effects.burst(this.x, this.flying ? 1.15 : 0.5, this.z, this.team === 0 ? 0x66aaff : 0xff6b6b, 8, 0.7);
    if (byEnemy) this.ctx.audio.play('hit');
    if (byEnemy && this.card.deathArea) {
      const area = this.card.deathArea;
      this.ctx.dealAreaDamage(this.team === 0 ? 1 : 0, this.x, this.z, area.radius, area.damage, area.towerMultiplier, true);
      this.ctx.effects.explosion(this.x, this.flying ? 1.0 : 0.35, this.z, area.radius, true);
      this.ctx.audio.play('explosion');
    }
    this.ctx.onUnitDied(this);
  }

  private remove(): void {
    if (this.gone) return;
    this.gone = true;
    this.ctx.scene.remove(this.group);
    this.ctx.scene.remove(this.bar.sprite);
    this.ctx.scene.remove(this.shadow);
    this.ctx.scene.remove(this.teamRing);
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.teamRing.geometry.dispose();
    (this.teamRing.material as THREE.Material).dispose();
    this.bar.dispose();
    this.rig?.dispose();
  }

  private syncVisual(): void {
    const hover = this.flying ? 1.15 + Math.sin(this.animTime * 2.2) * 0.07 : 0;
    // The bridge deck sits above the river; lift ground units so they walk over
    // the planks instead of clipping through them.
    const onBridge = !this.flying
      && Math.abs(this.z) < 2.42
      && Math.abs(Math.abs(this.x) - ARENA.bridgeX) < ARENA.bridgeHalf + 0.18;
    const lift = onBridge ? 0.4 : 0;
    this.group.position.set(this.x, hover + lift, this.z);
    if (this.rig) {
      this.rig.root.rotation.z = this.hitPulse > 0 ? Math.sin(this.hitPulse * 22) * 0.055 * this.hitPulse : 0;
    }
    const barHeight = this.card.height !== undefined ? this.card.height * this.visualScale : this.rig?.height ?? 1;
    this.bar.setPosition(this.x, hover + lift + barHeight + 0.3, this.z);
    this.shadow.position.set(this.x, 0.018 + lift, this.z);
    this.teamRing.position.set(this.x, 0.026 + lift, this.z);
    this.teamRing.visible = !this.dead;
  }

  disposeNow(): void {
    this.remove();
  }
}

// ---------------------------------------------------------------- projectile
export type ProjectileStyle = 'arrow' | 'bullet' | 'cannonball' | 'fireball' | 'magic';

export class Projectile {
  readonly team: Team;
  readonly damage: number;
  dead = false;
  private ctx: BattleContext;
  private mesh: THREE.Object3D;
  private from: THREE.Vector3;
  private to: THREE.Vector3;
  private target: Unit | Tower | null;
  private speed: number;
  private style: ProjectileStyle;
  private splash: number;
  private towerMultiplier: number;
  private hitAir: boolean;
  private life = 3;
  private trail = 0;

  constructor(
    ctx: BattleContext, team: Team, from: THREE.Vector3, to: THREE.Vector3,
    speed: number, damage: number, style: ProjectileStyle, target: Unit | Tower | null, splash = 0,
    towerMultiplier = 1, hitAir = true,
  ) {
    this.ctx = ctx;
    this.team = team;
    this.from = from.clone();
    this.to = to.clone();
    this.speed = speed;
    this.damage = damage;
    this.style = style;
    this.target = target;
    this.splash = splash;
    this.towerMultiplier = towerMultiplier;
    this.hitAir = hitAir;

    let geo: THREE.BufferGeometry;
    let mat: THREE.Material;
    if (style === 'arrow') {
      geo = new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5);
      mat = new THREE.MeshBasicMaterial({ color: 0xe8dfc4 });
    } else if (style === 'bullet') {
      geo = new THREE.SphereGeometry(0.07, 6, 4);
      mat = new THREE.MeshBasicMaterial({ color: 0xffd35a });
    } else if (style === 'cannonball') {
      geo = new THREE.SphereGeometry(0.13, 6, 5);
      mat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.5, flatShading: true });
    } else if (style === 'fireball') {
      geo = new THREE.SphereGeometry(0.18, 7, 5);
      mat = new THREE.MeshBasicMaterial({ color: 0xff9a2e });
    } else {
      geo = new THREE.SphereGeometry(0.11, 6, 4);
      mat = new THREE.MeshBasicMaterial({ color: 0xc06bff });
    }
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(from);
    ctx.scene.add(this.mesh);
    this.orient();
  }

  update(dt: number): void {
    if (this.dead) return;
    this.life -= dt;
    if (this.target && !(this.target as Unit).dead && !(this.target as Tower).dead) {
      this.to.set((this.target as Unit).x, (this.target as Unit).flying ? 1.15 : 0.55, (this.target as Unit).z);
    }
    const dir = this.to.clone().sub(this.mesh.position);
    const dist = dir.length();
    const step = this.speed * dt;
    if (dist <= step || this.life <= 0) {
      this.mesh.position.copy(this.to);
      this.impact();
      return;
    }
    dir.normalize();
    this.mesh.position.addScaledVector(dir, step);
    this.orient(dir);
    this.trail -= dt;
    if (this.trail <= 0 && this.style !== 'arrow') {
      this.trail = this.style === 'fireball' || this.style === 'magic' ? 0.045 : 0.07;
      const color = this.style === 'fireball' ? 0xffa73a : this.style === 'magic' ? 0xb060ff : this.style === 'bullet' ? 0xffe6a0 : 0x9a8a7a;
      this.ctx.effects.spawn(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z, 1, new THREE.Color(color), { speed: 0.35, up: 0.25, size: this.style === 'cannonball' ? 0.16 : 0.09, life: 0.25, gravity: 0 });
    }
  }

  private orient(dir?: THREE.Vector3): void {
    const d = dir ?? this.to.clone().sub(this.from).normalize();
    if (this.style === 'arrow') this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  }

  private impact(): void {
    this.dead = true;
    this.ctx.scene.remove(this.mesh);
    const p = this.mesh.position;
    if (this.damage > 0) {
      if (this.splash > 0) {
        this.ctx.dealAreaDamage(this.team === 0 ? 1 : 0, p.x, p.z, this.splash, this.damage, this.towerMultiplier, this.hitAir);
        if (this.style === 'fireball') this.ctx.effects.explosion(p.x, p.y, p.z, this.splash * 0.85, true);
        else this.ctx.effects.dust(p.x, p.z, 0xe8fff2, 14);
      } else if (this.target && !(this.target as Unit).dead) {
        (this.target as Unit).takeDamage(this.damage);
        this.ctx.effects.burst(p.x, p.y, p.z, this.style === 'fireball' ? 0xffa73a : 0xfff2cc, 4, 0.6);
      }
    }
    (this.mesh as THREE.Mesh).geometry.dispose();
    ((this.mesh as THREE.Mesh).material as THREE.Material).dispose();
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.ctx.scene.remove(this.mesh);
    (this.mesh as THREE.Mesh).geometry.dispose();
    ((this.mesh as THREE.Mesh).material as THREE.Material).dispose();
  }
}

// -------------------------------------------------------------------- spell
export class SpellCast {
  readonly card: CardDef;
  readonly x: number;
  readonly z: number;
  readonly team: Team;
  readonly ctx: BattleContext;
  dead = false;
  private timer: number;
  private telegraph: THREE.Mesh;
  private light: THREE.PointLight;

  constructor(ctx: BattleContext, card: CardDef, team: Team, x: number, z: number) {
    this.ctx = ctx;
    this.card = card;
    this.team = team;
    this.x = x;
    this.z = z;
    this.timer = card.spell?.delay ?? 0.6;
    const color = card.spell?.style === 'arrows' ? 0xd9ffe9 : card.spell?.style === 'zap' ? 0x8fe6ff : 0xffa733;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.06, z);
    ring.scale.setScalar((card.spell?.radius ?? 2) * 0.2);
    this.telegraph = ring;
    ctx.scene.add(ring);
    this.light = new THREE.PointLight(color, 2.2, 9, 2);
    this.light.position.set(x, 3, z);
    ctx.scene.add(this.light);
    ctx.effects.ring(x, z, 0.2, (card.spell?.radius ?? 2) * 1.05, color, this.timer);
  }

  update(dt: number): void {
    if (this.dead) return;
    this.timer -= dt;
    const spell = this.card.spell!;
    const k = 1 - Math.max(0, this.timer / spell.delay);
    this.telegraph.scale.setScalar(spell.radius * (0.25 + 0.75 * k));
    (this.telegraph.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.35 * Math.sin(k * Math.PI * 4);
    this.light.intensity = 2.2 * (0.4 + k);
    if (this.timer <= 0) this.cast();
  }

  private cast(): void {
    this.dead = true;
    this.ctx.scene.remove(this.telegraph);
    (this.telegraph.material as THREE.Material).dispose();
    this.telegraph.geometry.dispose();
    this.ctx.scene.remove(this.light);
    const spell = this.card.spell!;
    const ringColor = spell.style === 'arrows' ? 0xd9ffe9 : spell.style === 'zap' ? 0x8fe6ff : 0xffa733;
    this.ctx.effects.ring(this.x, this.z, spell.radius * 0.3, spell.radius * 1.15, ringColor, 0.6);
    if (spell.style === 'fireball') {
      const from = new THREE.Vector3(this.x + 1.5, 14, this.z + 2);
      this.ctx.projectiles.push(new Projectile(this.ctx, this.team, from, new THREE.Vector3(this.x, 0.2, this.z), 26, spell.damage, 'fireball', null, spell.radius, spell.towerMultiplier));
      this.ctx.audio.play('fireball');
    } else if (spell.style === 'zap') {
      this.ctx.dealAreaDamage(this.team === 0 ? 1 : 0, this.x, this.z, spell.radius, spell.damage, spell.towerMultiplier, true);
      for (const u of this.ctx.units) {
        if (u.dead || u.team === this.team) continue;
        if (Math.hypot(u.x - this.x, u.z - this.z) <= spell.radius + u.radius) u.stun(spell.stun ?? 1);
      }
      this.ctx.effects.spawn(this.x, 0.7, this.z, 42, new THREE.Color(0x9fe9ff), { speed: 5.5, up: 5.5, size: 0.16, life: 0.5, gravity: 2, spread: 0.5 });
      this.ctx.effects.explosion(this.x, 0.5, this.z, 1.2, false);
      this.ctx.effects.lightning(this.x, this.z);
      this.ctx.effects.ring(this.x, this.z, 0.4, spell.radius * 1.15, 0x8fe6ff, 0.45);
      this.ctx.audio.play('zap');
    } else {
      const from = new THREE.Vector3(this.x, 15, this.z);
      this.ctx.projectiles.push(new Projectile(this.ctx, this.team, from, new THREE.Vector3(this.x, 0.15, this.z), 30, spell.damage, 'arrow', null, spell.radius, spell.towerMultiplier));
      for (let i = 0; i < 26; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * spell.radius;
        this.ctx.effects.spawn(this.x + Math.cos(a) * r, 6 + Math.random() * 4, this.z + Math.sin(a) * r, 1, new THREE.Color(0xe8fff2), { speed: 0.2, up: -8, size: 0.13, life: 0.5, gravity: 0, spread: 0 });
      }
      this.ctx.effects.dust(this.x, this.z, 0xe8fff2, 22);
      this.ctx.audio.play('arrow');
    }
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    this.ctx.scene.remove(this.telegraph);
    (this.telegraph.material as THREE.Material).dispose();
    this.telegraph.geometry.dispose();
    this.ctx.scene.remove(this.light);
  }
}











