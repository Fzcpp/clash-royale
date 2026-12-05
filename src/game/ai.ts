import type { CardDef, Team } from '../core/cards';
import { cardById } from '../core/cards';
import type { Game } from './game';
import type { Unit } from './entities';

export type Difficulty = 'easy' | 'normal' | 'hard';

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '简单',
  normal: '普通',
  hard: '困难',
};

const CONFIG: Record<Difficulty, { interval: number; minElixir: number; aggression: number; mistake: number }> = {
  easy: { interval: 1.7, minElixir: 4.5, aggression: 0.45, mistake: 0.25 },
  normal: { interval: 1.0, minElixir: 4.0, aggression: 0.68, mistake: 0.1 },
  hard: { interval: 0.55, minElixir: 3.4, aggression: 0.86, mistake: 0.02 },
};

export class Ai {
  private timer = 1.2;
  private lastLane = 1;
  constructor(private game: Game, public difficulty: Difficulty) {}

  update(dt: number): void {
    if (this.game.phase !== 'normal' && this.game.phase !== 'overtime') return;
    this.timer -= dt;
    if (this.timer > 0) return;
    const cfg = CONFIG[this.difficulty];
    this.timer = cfg.interval * (0.75 + Math.random() * 0.55);
    if (Math.random() < cfg.mistake) return;

    const elixir = this.game.elixir[1];
    const hand = this.game.hand[1].map(cardById);
    const affordable = hand
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => card.cost <= elixir);
    if (!affordable.length) return;

    const threats = this.game.units.filter((u) => !u.dead && u.team === 0 && !u.isBuilding && u.z < 5);
    const urgent = threats.filter((u) => {
      const tower = this.game.towers.find((t) => t.team === 1 && !t.dead && t.type === 'princess' && Math.sign(t.x) === Math.sign(u.x || 1));
      return tower ? Math.hypot(u.x - tower.x, u.z - tower.z) < 8 : false;
    });

    if (urgent.length || threats.length >= 3) {
      this.defend(affordable, threats.length ? threats : urgent, elixir);
      return;
    }

    if (elixir >= 9.7) {
      this.push(affordable, true);
      return;
    }

    if (elixir >= (this.difficulty === 'easy' ? 7.2 : this.difficulty === 'hard' ? 5.2 : 6.2) && Math.random() < cfg.aggression) {
      this.push(affordable, false);
      return;
    }

    if (elixir >= 8 && Math.random() < 0.45) this.chipTower(affordable);
  }

  private clusterOf(units: Unit[]): { x: number; z: number; count: number } {
    if (!units.length) return { x: 0, z: -6, count: 0 };
    let best = { x: units[0].x, z: units[0].z, count: 1 };
    for (const u of units) {
      const near = units.filter((v) => Math.hypot(v.x - u.x, v.z - u.z) < 3.2);
      if (near.length > best.count) {
        best = { x: near.reduce((s, v) => s + v.x, 0) / near.length, z: near.reduce((s, v) => s + v.z, 0) / near.length, count: near.length };
      }
    }
    return best;
  }

  private defend(pool: { card: CardDef; index: number }[], threats: Unit[], elixir: number): void {
    const cluster = this.clusterOf(threats);
    const hasAir = threats.some((u) => u.flying);
    const hasTank = threats.some((u) => (u.maxHp >= 700 && !u.flying) || u.card.targets === 'buildings');
    const swarm = threats.length >= 3;

    const scored = pool.map(({ card, index }) => {
      let score = 0;
      if (card.kind === 'spell') {
        if (swarm && card.spell) score = 7 + cluster.count * 1.4;
        else if (hasAir && card.id === 'arrows') score = 6;
        else score = 1.5;
        if (elixir < card.cost + 1.5) score -= 2;
      } else if (card.kind === 'building') {
        score = hasTank ? 8 : 4;
      } else {
        if (hasAir && card.targets !== 'all') score -= 8;
        if (hasAir && card.targets === 'all') score += 3;
        if (swarm && card.splash) score += 6;
        if (hasTank && (card.hp ?? 0) >= 600 && card.targets !== 'buildings') score += 5;
        if (card.id === 'skeleton-army' && hasTank) score += 7;
        if (card.id === 'knight' || card.id === 'valkyrie') score += 2;
        if (card.cost > elixir) score -= 20;
      }
      return { card, index, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const pick = scored[0];
    if (!pick || pick.score <= 0) return;

    if (pick.card.kind === 'spell' && pick.card.spell) {
      const x = Math.max(-8.5, Math.min(8.5, cluster.x));
      const z = Math.max(-15, Math.min(-2.5, cluster.z));
      this.game.playCard(1, pick.index, x, z);
      return;
    }
    let lane = cluster.x < 0 ? -1 : 1;
    if (Math.abs(cluster.x) < 1.5) lane = this.lastLane;
    this.lastLane = lane;
    if (pick.card.kind === 'building') {
      // Keep defensive buildings away from the Princess Tower footprint.
      this.game.playCard(1, pick.index, lane * 2.4, -9.0);
      return;
    }
    const nearRiver = cluster.z > -5.0;
    const x = lane * (nearRiver ? 4.4 : 3.6);
    const z = nearRiver ? -3.6 : -8.5;
    this.game.playCard(1, pick.index, x, z);
  }

  private push(pool: { card: CardDef; index: number }[], emergency: boolean): void {
    const lane = Math.random() < 0.5 ? -1 : 1;
    this.lastLane = lane;
    const find = (...ids: string[]) => pool.find((p) => ids.includes(p.card.id));
    const win = find('giant', 'hog', 'prince', 'barbarians', 'balloon');
    const support = find('musketeer', 'archers', 'wizard', 'dragon', 'witch');
    const spell = find('fireball', 'arrows');

    if (win) {
      if (win.card.id === 'balloon') {
        this.game.playCard(1, win.index, lane * 4.6, -12.0);
      } else if (win.card.id === 'hog') {
        this.game.playCard(1, win.index, lane * 5.5, -4.0);
      } else if (win.card.id === 'prince') {
        this.game.playCard(1, win.index, lane * 4.8, -9.0);
      } else {
        this.game.playCard(1, win.index, lane * 4.6, -13.0);
      }
      return;
    }
    if (support && !emergency) {
      this.game.playCard(1, support.index, lane * 5.0, -11.2);
      return;
    }
    if (spell && emergency && this.game.elixir[1] >= 8) {
      this.chipTower(pool);
      return;
    }
    const cheapest = [...pool].sort((a, b) => a.card.cost - b.card.cost)[0];
    if (cheapest && this.game.elixir[1] >= 9) this.game.playCard(1, cheapest.index, lane * 5.0, -10.5);
  }

  private chipTower(pool: { card: CardDef; index: number }[]): void {
    const spell = pool.find((p) => p.card.kind === 'spell');
    if (!spell) return;
    const targets = this.game.towers.filter((t) => t.team === 0 && !t.dead && t.type === 'princess');
    const target = targets.sort((a, b) => a.hp - b.hp)[0];
    if (!target) return;
    this.game.playCard(1, spell.index, target.x, target.z);
  }
}
