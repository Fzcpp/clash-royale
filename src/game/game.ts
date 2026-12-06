import * as THREE from 'three';
import { ARENA, Arena } from './arena';
import { Ai, DIFFICULTY_LABEL, type Difficulty } from './ai';
import type { AudioEngine } from './audio';
import { Effects } from './effects';
import { Projectile, SpellCast, Tower, Unit, UNIT_VISUAL_SCALE, type BattleContext } from './entities';
import { instantiate } from './modelLib';
import { cardById, type CardDef, type Team } from '../core/cards';

export type Phase = 'menu' | 'countdown' | 'normal' | 'overtime' | 'ended';

export interface MatchStats {
  cardsPlayed: [number, number];
  elixirSpent: [number, number];
  towersDestroyed: [number, number];
}

export interface MatchResult {
  winner: Team | null;
  crowns: [number, number];
  reason: string;
  duration: number;
  stats: MatchStats;
  difficulty: Difficulty;
}

export interface HudSnapshot {
  phase: Phase;
  timeLeft: number;
  countdown: number;
  crowns: [number, number];
  elixir: [number, number];
  elixirRate: number;
  hand: CardDef[];
  next: CardDef | null;
  selected: number;
  towerHp: { player: number[]; enemy: number[] };
  difficulty: Difficulty;
  stats: MatchStats;
}

export type GameEvent =
  | { type: 'end'; result: MatchResult }
  | { type: 'toast'; text: string }
  | { type: 'notice'; text: string; sub?: string }
  | { type: 'tower'; team: Team; towerType: 'princess' | 'king'; crowns: [number, number] }
  | { type: 'phase'; phase: Phase }
  | { type: 'selection'; index: number }
  | { type: 'hand'; team: Team }
  | { type: 'elixir'; team: Team; value: number };

export interface GameOptions {
  playerDeck: string[];
  enemyDeck: string[];
  difficulty: Difficulty;
}

const REGULAR = 180;
const OVERTIME = 120;
const FIXED = 1 / 60;

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Game implements BattleContext {
  readonly arena: Arena;
  readonly effects = new Effects();
  readonly audio: AudioEngine;
  readonly scene: THREE.Scene;
  units: Unit[] = [];
  towers: Tower[] = [];
  projectiles: Projectile[] = [];
  spells: SpellCast[] = [];
  phase: Phase = 'menu';
  elixir: [number, number] = [5, 5];
  hand: string[][] = [[], []];
  nextCard: string[] = ['', ''];
  crowns: [number, number] = [0, 0];
  timeLeft = REGULAR;
  countdown = 0;
  time = 0;
  difficulty: Difficulty = 'normal';
  stats: MatchStats = { cardsPlayed: [0, 0], elixirSpent: [0, 0], towersDestroyed: [0, 0] };

  private canvas: HTMLCanvasElement;
  private deckQueue: string[][] = [[], []];
    private ai: Ai | null = null;
  private accum = 0;
  private menuTime = 0;
  private listeners: ((event: GameEvent) => void)[] = [];
  private selected = -1;
  private pointer: { x: number; z: number } | null = null;
  private ghost: THREE.Group | null = null;
  private ghostRing: THREE.Mesh | null = null;
  private ghostBodyMat: THREE.MeshBasicMaterial | null = null;
  private ghostMats: THREE.Material[] = [];
  private overlay: THREE.Mesh;
  private pocketOverlays: THREE.Mesh[] = [];
  private lastRate = 1;
  private resultSent = false;
  paused = false;
  private tiebreaking = false;

  constructor(canvas: HTMLCanvasElement, audio: AudioEngine) {
    this.canvas = canvas;
    this.audio = audio;
    this.arena = new Arena(canvas, this.effects.group);
    this.scene = this.arena.scene;

    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = 64;
    overlayCanvas.height = 64;
    const c = overlayCanvas.getContext('2d')!;
    c.clearRect(0, 0, 64, 64);
    c.fillStyle = 'rgba(64,176,220,.12)';
    c.fillRect(0, 0, 64, 64);
    c.strokeStyle = 'rgba(180,244,255,.9)';
    c.lineWidth = 2;
    c.strokeRect(1, 1, 62, 62);
    const tex = new THREE.CanvasTexture(overlayCanvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 14);
    this.overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA.halfWidth * 2 - 0.8, ARENA.deployMaxZ - ARENA.deployMinZ),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.3, depthWrite: false, depthTest: false, color: 0x8fe4ff, blending: THREE.NormalBlending, toneMapped: false }),
    );
    this.overlay.rotation.x = -Math.PI / 2;
    this.overlay.position.set(0, 0.18, (ARENA.deployMinZ + ARENA.deployMaxZ) / 2);
    this.overlay.renderOrder = 3;
    this.overlay.visible = false;
    this.scene.add(this.overlay);

    // "Pocket" deploy zones appear on the enemy side after a Princess Tower falls.
    const pocketTex = tex.clone();
    pocketTex.repeat.set(7, 10);
    pocketTex.needsUpdate = true;
    for (const side of [-1, 1] as const) {
      const pocket = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, ARENA.pocketFarZ - ARENA.pocketNearZ),
        new THREE.MeshBasicMaterial({ map: pocketTex, transparent: true, opacity: 0.45, depthWrite: false, depthTest: false, color: 0xffc85a, blending: THREE.NormalBlending, toneMapped: false }),
      );
      pocket.rotation.x = -Math.PI / 2;
      pocket.position.set(side * ARENA.princessX, 0.19, -(ARENA.pocketNearZ + ARENA.pocketFarZ) / 2);
      pocket.renderOrder = 3;
      pocket.visible = false;
      this.scene.add(pocket);
      this.pocketOverlays.push(pocket);
    }

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointerleave', () => { this.pointer = null; this.updateGhost(); });
    canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.clearSelection(); });
  }

  on(fn: (event: GameEvent) => void): void {
    this.listeners.push(fn);
  }

  private emit(event: GameEvent): void {
    for (const fn of this.listeners) fn(event);
  }

  // ------------------------------------------------------------- lifecycle
  enterMenu(): void {
    this.clearBattle();
    this.phase = 'menu';
    this.menuTime = 0;
    this.createTowers();
    for (const t of this.towers) t.showBar(false);
    const demo: [string, Team, number, number][] = [
      ['knight', 0, -3.4, 7.0],
      ['archers', 0, -5.4, 4.3],
      ['barbarians', 0, 4.6, 5.6],
      ['giant', 1, 1.8, -5.2],
      ['dragon', 1, -4.6, -6.2],
      ['wizard', 1, 4.8, -4.0],
    ];
    for (const [id, team, x, z] of demo) {
      const card = cardById(id);
      const u = new Unit(this, card, team, x, z, { summoned: true, deployTime: 0 });
      u.bar.sprite.visible = false;
      this.units.push(u);
    }
    this.emit({ type: 'phase', phase: 'menu' });
  }

  start(options: GameOptions): void {
    this.clearBattle();
    this.difficulty = options.difficulty;
    this.deckQueue = [shuffle(options.playerDeck), shuffle(options.enemyDeck)];
    this.hand = [this.deckQueue[0].slice(0, 4), this.deckQueue[1].slice(0, 4)];
    this.nextCard = [this.deckQueue[0][4], this.deckQueue[1][4]];
    this.deckQueue[0] = this.deckQueue[0].slice(5);
    this.deckQueue[1] = this.deckQueue[1].slice(5);
    this.elixir = [5, 5];
    this.crowns = [0, 0];
    this.timeLeft = REGULAR;
    this.countdown = 3.0;
    this.time = 0;
    this.stats = { cardsPlayed: [0, 0], elixirSpent: [0, 0], towersDestroyed: [0, 0] };
    this.resultSent = false;
    this.lastResult = null;
    this.paused = false;
    this.tiebreaking = false;
    this.createTowers();
    this.ai = new Ai(this, options.difficulty);
    this.phase = 'countdown';
    this.arena.setBattleCamera(false);
    this.audio.startMusic('battle');
    this.emit({ type: 'phase', phase: 'countdown' });
    this.emit({ type: 'hand', team: 0 });
    this.emit({ type: 'notice', text: '准备战斗', sub: DIFFICULTY_LABEL[options.difficulty] + ' AI' });
  }

  enterResultScreen(): void {
    this.audio.stopMusic();
  }

  setQuality(quality: 'high' | 'low'): void {
    this.arena.setQuality(quality);
  }

  private clearBattle(): void {
    for (const u of this.units) u.disposeNow();
    this.units = [];
    for (const t of this.towers) {
      this.scene.remove(t.group);
      this.scene.remove(t.bar.sprite);
      t.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.rubble) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      t.bar.dispose();
    }
    this.towers = [];
    for (const p of this.projectiles) p.dispose();
    this.projectiles = [];
    for (const s of this.spells) s.dispose();
    this.spells = [];
    this.effects.clear();
    const hadSelection = this.selected >= 0;
    this.selected = -1;
    this.removeGhost();
    this.overlay.visible = false;
    for (const p of this.pocketOverlays) p.visible = false;
    if (hadSelection) this.emit({ type: 'selection', index: -1 });
  }

  private createTowers(): void {
    for (const team of [0, 1] as const) {
      const sign = team === 0 ? 1 : -1;
      this.towers.push(new Tower(this, team, 'princess', -ARENA.princessX, sign * ARENA.princessZ));
      this.towers.push(new Tower(this, team, 'princess', ARENA.princessX, sign * ARENA.princessZ));
      this.towers.push(new Tower(this, team, 'king', 0, sign * ARENA.kingZ));
    }
  }

  // -------------------------------------------------------------- snapshot
  getHud(): HudSnapshot {
    return {
      phase: this.phase,
      timeLeft: Math.max(0, this.timeLeft),
      countdown: Math.max(0, this.countdown),
      crowns: [...this.crowns] as [number, number],
      elixir: [...this.elixir] as [number, number],
      elixirRate: this.lastRate,
      hand: this.hand[0].map((id) => cardById(id)),
      next: this.nextCard[0] ? cardById(this.nextCard[0]) : null,
      selected: this.selected,
      towerHp: {
        player: this.towers.filter((t) => t.team === 0).map((t) => (t.dead ? 0 : t.hp)),
        enemy: this.towers.filter((t) => t.team === 1).map((t) => (t.dead ? 0 : t.hp)),
      },
      difficulty: this.difficulty,
      stats: this.stats,
    };
  }

  getResult(): MatchResult | null {
    return this.lastResult;
  }

  private lastResult: MatchResult | null = null;

  // ------------------------------------------------------------- deployment
  selectCard(index: number): void {
    if (this.phase !== 'normal' && this.phase !== 'overtime') return;
    if (index < 0 || index >= 4) return;
    if (this.selected === index) {
      this.clearSelection();
      return;
    }
    this.selected = index;
    this.buildGhost(cardById(this.hand[0][index]));
    this.updateOverlay(cardById(this.hand[0][index]));
    this.audio.play('select');
    this.emit({ type: 'selection', index });
    this.updateGhost();
  }

  clearSelection(): void {
    if (this.selected < 0) return;
    this.selected = -1;
    this.removeGhost();
    this.overlay.visible = false;
    for (const p of this.pocketOverlays) p.visible = false;
    this.emit({ type: 'selection', index: -1 });
  }

  private updateOverlay(card?: CardDef): void {
    const current = card ?? (this.selected >= 0 ? cardById(this.hand[0][this.selected]) : null);
    const show = Boolean(current && current.kind !== 'spell');
    this.overlay.visible = show;
    for (let i = 0; i < this.pocketOverlays.length; i += 1) {
      const side = i === 0 ? -1 : 1;
      const towerX = side * ARENA.princessX;
      const fallen = this.towers.some((t) => t.team !== 0 && t.type === 'princess' && t.dead && Math.sign(t.x) === side);
      this.pocketOverlays[i].visible = show && fallen;
      this.pocketOverlays[i].position.x = towerX;
    }
  }

  private buildGhost(card: CardDef): void {
    this.removeGhost();
    if (card.kind === 'spell') {
      const radius = card.spell?.radius ?? 2;
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.88, 1, 48),
        new THREE.MeshBasicMaterial({ color: 0x6dff8b, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, depthTest: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.setScalar(radius);
      mesh.position.y = 0.18;
      this.ghostRing = mesh;
      this.scene.add(mesh);
      return;
    }
    if (!card.model) return;
    const ghostScale = (card.scale ?? 1) * (card.kind === 'troop' ? UNIT_VISUAL_SCALE : 1);
    const group = instantiate(card.model, 0, ghostScale);
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x74e7ff, transparent: true, opacity: 0.42,
      depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
    });
    this.ghostMats.push(ghostMat);
    this.ghostBodyMat = ghostMat;
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.renderOrder = 6;
      mesh.material = ghostMat;
      mesh.frustumCulled = false;
    });
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.5, (card.radius ?? 0.3) * 1.35), Math.max(0.62, (card.radius ?? 0.3) * 1.8), 28),
      new THREE.MeshBasicMaterial({ color: 0x6dff8b, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, depthTest: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.16;
    ring.renderOrder = 5;
    ring.userData.ghostOwn = true;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x74e7ff, transparent: true, opacity: 0.22, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    beam.position.y = 1.2;
    beam.renderOrder = 5;
    beam.userData.ghostOwn = true;
    this.ghostMats.push(beam.material as THREE.Material);
    this.ghostRing = ring;
    this.scene.add(ring);
    this.ghost = new THREE.Group();
    this.ghost.add(beam);
    this.ghost.add(group);
    this.scene.add(this.ghost);
  }

  private removeGhost(): void {
    if (this.ghost) {
      this.scene.remove(this.ghost);
      this.ghost.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.userData.ghostOwn) mesh.geometry?.dispose();
      });
      this.ghost = null;
      this.ghostBodyMat = null;
    }
    if (this.ghostRing) {
      this.scene.remove(this.ghostRing);
      this.ghostRing.geometry.dispose();
      (this.ghostRing.material as THREE.Material).dispose();
      this.ghostRing = null;
    }
    for (const mat of this.ghostMats) mat.dispose();
    this.ghostMats = [];
  }

  private updateGhost(): void {
    this.updateOverlay();
    if (this.selected < 0 || !this.pointer) {
      if (this.ghost) this.ghost.visible = false;
      if (this.ghostRing) this.ghostRing.visible = false;
      return;
    }
    const card = cardById(this.hand[0][this.selected]);
    const valid = this.canDeploy(card, 0, this.pointer.x, this.pointer.z);
    const color = valid ? 0x6dff8b : 0xff5a5a;
    if (this.ghostBodyMat) this.ghostBodyMat.color.setHex(valid ? 0x74e7ff : 0xff5a5a);
    if (this.ghost) {
      const y = card.flying ? 1.15 : 0.16;
      this.ghost.position.set(this.pointer.x, y, this.pointer.z);
      this.ghost.visible = true;
    }
    if (this.ghostRing) {
      (this.ghostRing.material as THREE.MeshBasicMaterial).color.setHex(color);
      this.ghostRing.visible = true;
      this.ghostRing.position.set(this.pointer.x, 0.18, this.pointer.z);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.selected < 0) return;
    const p = this.arena.screenToArena(e.clientX, e.clientY);
    if (!p) { this.pointer = null; this.updateGhost(); return; }
    this.pointer = p;
    this.updateGhost();
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button === 2) { this.clearSelection(); return; }
    if (this.selected < 0) return;
    const p = this.arena.screenToArena(e.clientX, e.clientY);
    if (!p) return;
    this.pointer = p;
    this.tryPlaySelected();
  }

  /** Update the placement ghost while a hand card is being dragged. */
  dragTo(clientX: number, clientY: number): boolean {
    if (this.selected < 0) return false;
    const p = this.arena.screenToArena(clientX, clientY);
    if (!p) {
      this.pointer = null;
      this.updateGhost();
      return false;
    }
    this.pointer = p;
    this.updateGhost();
    return true;
  }

  /** Drop the currently selected card at a screen position. */
  dropAt(clientX: number, clientY: number): boolean {
    if (this.selected < 0) return false;
    const card = cardById(this.hand[0][this.selected]);
    const p = this.arena.screenToArena(clientX, clientY);
    if (!p) {
      this.emit({ type: 'toast', text: card.kind === 'spell' ? '请在竞技场内释放' : '只能部署在我方半场' });
      this.audio.play('click');
      return false;
    }
    this.pointer = p;
    if (this.elixir[0] < card.cost) {
      this.emit({ type: 'toast', text: '圣水不足' });
      this.audio.play('click');
      return false;
    }
    if (!this.canDeploy(card, 0, p.x, p.z)) {
      this.emit({ type: 'toast', text: card.kind === 'spell' ? '请在竞技场内释放' : '只能部署在我方半场' });
      this.audio.play('click');
      return false;
    }
    const ok = this.playCard(0, this.selected, p.x, p.z);
    if (ok) this.clearSelection();
    else this.audio.play('click');
    return ok;
  }

  tryPlaySelected(): void {
    if (this.selected < 0) return;
    const card = cardById(this.hand[0][this.selected]);
    if (this.elixir[0] < card.cost) {
      this.emit({ type: 'toast', text: '圣水不足' });
      this.audio.play('click');
      return;
    }
    if (!this.pointer || !this.canDeploy(card, 0, this.pointer.x, this.pointer.z)) {
      this.emit({ type: 'toast', text: card.kind === 'spell' ? '请在竞技场内释放' : '只能部署在我方半场' });
      this.audio.play('click');
      return;
    }
    if (this.playCard(0, this.selected, this.pointer.x, this.pointer.z)) this.clearSelection();
  }

  canDeploy(card: CardDef, team: Team, x: number, z: number): boolean {
    const margin = 0.4;
    if (x < -ARENA.halfWidth + margin || x > ARENA.halfWidth - margin) return false;
    if (z < -ARENA.halfLength + margin || z > ARENA.halfLength - margin) return false;
    if (card.kind === 'spell') return true;

    const min = team === 0 ? ARENA.deployMinZ : -ARENA.deployMaxZ;
    const max = team === 0 ? ARENA.deployMaxZ : -ARENA.deployMinZ;
    let allowed = z >= min && z <= max;

    if (!allowed) {
      // Pocket: after a Princess Tower falls, troops may be placed in a small
      // rectangle on that lane of the enemy side.
      const side = Math.sign(x);
      if (side !== 0) {
        const fallen = this.towers.some((t) => t.team !== team && t.type === 'princess' && t.dead && Math.sign(t.x) === side);
        const laneX = side * ARENA.princessX;
        const pocketZ = team === 0
          ? z >= -ARENA.pocketFarZ && z <= -ARENA.pocketNearZ
          : z >= ARENA.pocketNearZ && z <= ARENA.pocketFarZ;
        allowed = fallen && Math.abs(x - laneX) <= 3.6 && pocketZ;
      }
    }
    if (!allowed) return false;

    // Troops and buildings cannot be dropped inside any standing tower.
    for (const tower of this.towers) {
      if (tower.dead) continue;
      if (Math.hypot(x - tower.x, z - tower.z) < tower.radius + (card.radius ?? 0.3) + 0.15) return false;
    }
    return true;
  }

  playCard(team: Team, handIndex: number, x: number, z: number): boolean {
    if (this.phase !== 'normal' && this.phase !== 'overtime') return false;
    const id = this.hand[team][handIndex];
    if (!id) return false;
    const card = cardById(id);
    if (this.elixir[team] < card.cost) return false;
    if (!this.canDeploy(card, team, x, z)) return false;
    this.elixir[team] -= card.cost;
    this.stats.cardsPlayed[team] += 1;
    this.stats.elixirSpent[team] += card.cost;
    if (card.kind === 'spell') {
      this.spells.push(new SpellCast(this, card, team, x, z));
    } else {
      const count = card.count ?? 1;
      const offsets = this.formation(count, card);
      for (const [ox, oz] of offsets) {
        const u = new Unit(this, card, team, x + ox, z + oz);
        this.units.push(u);
      }
    }
    const played = this.hand[team][handIndex];
    this.hand[team][handIndex] = this.nextCard[team];
    this.nextCard[team] = this.deckQueue[team].shift()!;
    this.deckQueue[team].push(played);
    this.emit({ type: 'hand', team });
    this.emit({ type: 'elixir', team, value: this.elixir[team] });
    return true;
  }

  private formation(count: number, card: CardDef): [number, number][] {
    const spacing = Math.max(0.42, (card.radius ?? 0.25) * 2.15);
    if (count <= 1) return [[0, 0]];
    if (count === 2) return [[-spacing / 2, 0], [spacing / 2, 0]];
    if (count === 3) return [[0, -spacing * 0.45], [-spacing * 0.55, spacing * 0.35], [spacing * 0.55, spacing * 0.35]];
    if (count === 4) return [[-spacing / 2, -spacing / 2], [spacing / 2, -spacing / 2], [-spacing / 2, spacing / 2], [spacing / 2, spacing / 2]];
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const out: [number, number][] = [];
    for (let i = 0; i < count; i += 1) {
      const cx = i % cols;
      const cz = Math.floor(i / cols);
      out.push([(cx - (cols - 1) / 2) * spacing, (cz - (rows - 1) / 2) * spacing]);
    }
    return out;
  }

  // -------------------------------------------------------------- combat API
  dealAreaDamage(victim: Team, x: number, z: number, radius: number, damage: number, towerMultiplier: number, hitAir: boolean): void {
    for (const u of this.units) {
      if (u.dead || u.team !== victim) continue;
      if (u.flying && !hitAir) continue;
      if (Math.hypot(u.x - x, u.z - z) <= radius + u.radius) u.takeDamage(damage);
    }
    for (const t of this.towers) {
      if (t.dead || t.team !== victim) continue;
      if (Math.hypot(t.x - x, t.z - z) <= radius + t.radius) t.takeDamage(damage * towerMultiplier);
    }
  }

  spawnSummon(cardId: string, team: Team, x: number, z: number): Unit | null {
    if (this.units.length > 90) return null;
    const card = cardById(cardId);
    const u = new Unit(this, card, team, x, z, { summoned: true, deployTime: 0.15 });
    this.units.push(u);
    return u;
  }

  onUnitDied(_unit: Unit): void {
    // Hooks for future quests / kill stats.
  }

  onTowerDestroyed(tower: Tower): void {
    if (this.phase === 'ended') return;
    const attacker: Team = tower.team === 0 ? 1 : 0;
    this.stats.towersDestroyed[attacker] += 1;
    if (tower.type === 'king') {
      this.crowns[attacker] = 3;
      this.emit({ type: 'tower', team: tower.team, towerType: 'king', crowns: [...this.crowns] as [number, number] });
      this.endMatch(attacker, '国王塔被摧毁');
      return;
    }
    this.crowns[attacker] = Math.min(3, this.crowns[attacker] + 1);
    this.audio.play('crown');
    this.emit({ type: 'tower', team: tower.team, towerType: 'princess', crowns: [...this.crowns] as [number, number] });
    // Activate the defending king tower.
    for (const t of this.towers) {
      if (t.team === tower.team && t.type === 'king' && !t.dead) t.activate();
    }
    this.arena.shake(0.45);
    if (this.phase === 'overtime') {
      this.endMatch(attacker, this.tiebreaking ? '决胜时刻 · 最弱的皇家塔先倒下' : '加时赛破塔');
    }
  }

  // ------------------------------------------------------------------ loop
  tick(dt: number): void {
    if (this.phase === 'menu') {
      this.menuTime += dt;
      for (const u of this.units) {
        u.rig?.setState('idle');
        u.rig?.update(dt);
      }
      this.arena.update(dt, this.menuTime, true);
      this.arena.render();
      return;
    }
    if (this.paused) {
      this.arena.update(0, this.time, false);
      this.arena.render();
      return;
    }
    this.accum = Math.min(this.accum + Math.min(dt, 0.1), 0.12);
    let steps = 0;
    while (this.accum >= FIXED && steps < 8) {
      this.step(FIXED);
      this.accum -= FIXED;
      steps += 1;
    }
    this.arena.update(dt, this.time, false);
    this.arena.render();
  }

  private step(dt: number): void {
    this.time += dt;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'normal';
        this.emit({ type: 'phase', phase: 'normal' });
      }
      this.effects.update(dt);
      return;
    }
    if (this.phase === 'ended') {
      this.effects.update(dt);
      return;
    }

    this.timeLeft -= dt;
    const rate = this.elixirRate();
    this.lastRate = rate;
    for (const team of [0, 1] as const) {
      if (this.elixir[team] < 10) this.elixir[team] = Math.min(10, this.elixir[team] + (dt * rate) / 2.8);
    }
    this.elixir[0] = Math.min(10, this.elixir[0]);
    this.elixir[1] = Math.min(10, this.elixir[1]);

    this.ai?.update(dt);

    for (const u of this.units) u.update(dt);
    for (const t of this.towers) t.update(dt);
    for (const p of this.projectiles) p.update(dt);
    for (const s of this.spells) s.update(dt);
    this.effects.update(dt);
    this.updateGhost();

    this.units = this.units.filter((u) => !u.gone);
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    this.spells = this.spells.filter((s) => !s.dead);

    if (this.phase === 'normal' && this.timeLeft <= 0) this.finishRegulation();
    else if (this.phase === 'overtime' && this.timeLeft <= 0) this.finishOvertime();
  }

  private elixirRate(): number {
    if (this.phase === 'overtime') {
      const elapsed = OVERTIME - this.timeLeft;
      return elapsed >= 60 ? 3 : 2;
    }
    return this.timeLeft <= 60 ? 2 : 1;
  }

  private finishRegulation(): void {
    if (this.crowns[0] !== this.crowns[1]) {
      this.endMatch(this.crowns[0] > this.crowns[1] ? 0 : 1, '常规时间皇冠领先');
      return;
    }
    this.phase = 'overtime';
    this.timeLeft = OVERTIME;
    this.emit({ type: 'phase', phase: 'overtime' });
    this.emit({ type: 'notice', text: '加时赛', sub: '先摧毁一座皇家塔的一方获胜' });
    this.audio.play('crown');
  }

  private finishOvertime(): void {
    const weakest = (team: Team) => {
      const list = this.towers.filter((t) => t.team === team && !t.dead);
      return list.reduce((min, t) => Math.min(min, t.hp), Infinity);
    };
    const a = weakest(0);
    const b = weakest(1);
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) < 0.001) {
      this.endMatch(null, '决胜时刻 · 双方最弱塔血量相同');
      return;
    }
    const loser: Team = a < b ? 0 : 1;
    const weakestTower = this.towers
      .filter((t) => t.team === loser && !t.dead)
      .sort((x, y) => x.hp - y.hp)[0];
    if (!weakestTower) {
      this.endMatch(loser === 0 ? 1 : 0, '决胜时刻 · 最弱的皇家塔先倒下');
      return;
    }
    this.tiebreaking = true;
    // Official tiebreaker: the weakest tower is the one that falls.
    weakestTower.takeDamage(weakestTower.hp);
  }

  private endMatch(winner: Team | null, reason: string): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.lastResult = {
      winner,
      crowns: [...this.crowns] as [number, number],
      reason,
      duration: this.time,
      stats: this.stats,
      difficulty: this.difficulty,
    };
    this.clearSelection();
    this.audio.play(winner === 0 ? 'win' : winner === 1 ? 'lose' : 'click');
    this.audio.stopMusic();
    this.emit({ type: 'phase', phase: 'ended' });
    if (!this.resultSent) {
      this.resultSent = true;
      this.emit({ type: 'end', result: this.lastResult });
    }
  }

  /** Called by the UI after the result overlay closes. */
  resetToMenu(): void {
    this.enterMenu();
  }
}



