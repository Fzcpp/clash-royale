export type Team = 0 | 1;

/** Team 0 is the player (blue, south side), team 1 is the enemy (red, north side). */
export const TEAM_COLORS = ['#3d9cff', '#ff4d4d'] as const;
export const TEAM_COLORS_HEX = [0x3d9cff, 0xff4d4d] as const;

export type CardKind = 'troop' | 'building' | 'spell';
export type Rarity = 'common' | 'rare' | 'epic';
export type TargetMask = 'ground' | 'all' | 'buildings';

export interface CardDef {
  id: string;
  name: string;
  cost: number;
  kind: CardKind;
  rarity: Rarity;
  icon: string;
  model?: string;
  desc: string;
  /** troop / building stats */
  count?: number;
  hp?: number;
  dmg?: number;
  hitSpeed?: number;
  range?: number;
  speed?: number;
  radius?: number;
  targets?: TargetMask;
  flying?: boolean;
  /** splash radius in metres (0 = single target) */
  splash?: number;
  deployTime?: number;
  lifetime?: number;
  charge?: { distance: number; multiplier: number };
  spawner?: { cardId: string; interval: number; max: number };
  deathArea?: { radius: number; damage: number; towerMultiplier: number };
  /** spell stats */
  spell?: {
    radius: number;
    damage: number;
    delay: number;
    towerMultiplier: number;
    style: 'fireball' | 'arrows' | 'zap';
    stun?: number;
  };
  /** visual scale of the GLB */
  scale?: number;
  /** height of the model for healthbar placement */
  height?: number;
}

export const RARITY_LABEL: Record<Rarity, string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
};

export const RARITY_COLOR: Record<Rarity, string> = {
  common: '#7fa8c9',
  rare: '#f2a33c',
  epic: '#b05cff',
};

export const CARDS: CardDef[] = [
  {
    id: 'skeletons', name: '骷髅兵', cost: 1, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_skeleton.png', model: 'unit_skeleton',
    count: 3, hp: 32, dmg: 32, hitSpeed: 1.0, range: 0.55, speed: 1.75, radius: 0.16,
    targets: 'ground', deployTime: 1.0, scale: 0.72, height: 1.0,
    desc: '三个脆弱的骷髅。便宜、跑得快，适合拉扯和围殴。',
  },
  {
    id: 'goblins', name: '哥布林', cost: 2, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_goblin.png', model: 'unit_goblin',
    count: 3, hp: 80, dmg: 50, hitSpeed: 1.1, range: 0.55, speed: 2.0, radius: 0.2,
    targets: 'ground', deployTime: 1.0, scale: 0.82, height: 1.0,
    desc: '三个快速的近战小哥布林，输出高但很怕范围伤害。',
  },
  {
    id: 'archers', name: '弓箭手', cost: 3, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_archer.png', model: 'unit_archer',
    count: 2, hp: 125, dmg: 40, hitSpeed: 1.2, range: 5.0, speed: 1.0, radius: 0.2,
    targets: 'all', deployTime: 1.0, scale: 0.9, height: 1.1,
    desc: '一对远程射手，可以对空。放在坦克后面持续输出。',
  },
  {
    id: 'knight', name: '骑士', cost: 3, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_knight.png', model: 'unit_knight',
    count: 1, hp: 660, dmg: 75, hitSpeed: 1.1, range: 0.75, speed: 1.0, radius: 0.3,
    targets: 'ground', deployTime: 1.0, scale: 0.96, height: 1.25,
    desc: '可靠的前排近战。血厚、伤害稳，几乎什么都能打。',
  },
  {
    id: 'barbarians', name: '野蛮人', cost: 5, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_barbarian.png', model: 'unit_barbarian',
    count: 4, hp: 300, dmg: 75, hitSpeed: 1.5, range: 0.6, speed: 1.0, radius: 0.26,
    targets: 'ground', deployTime: 1.0, scale: 1.0, height: 1.25,
    desc: '四个大汉一起冲。围住坦克能瞬间拆掉，但怕火球和溅射。',
  },
  {
    id: 'giant', name: '巨人', cost: 5, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_giant.png', model: 'unit_giant',
    count: 1, hp: 2000, dmg: 126, hitSpeed: 1.5, range: 0.9, speed: 0.62, radius: 0.55,
    targets: 'buildings', deployTime: 1.0, scale: 1.0, height: 1.85,
    desc: '只攻击建筑的超大肉盾。沉底放下，让他在后排掩护下推进。',
  },
  {
    id: 'musketeer', name: '火枪手', cost: 4, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_musketeer.png', model: 'unit_musketeer',
    count: 1, hp: 340, dmg: 100, hitSpeed: 1.1, range: 6.0, speed: 1.0, radius: 0.22,
    targets: 'all', deployTime: 1.0, scale: 0.9, height: 1.2,
    desc: '射程很远的单体枪手，防空和对地都很扎实。',
  },
  {
    id: 'hog', name: '野猪骑士', cost: 4, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_hog.png', model: 'unit_hog',
    count: 1, hp: 800, dmg: 150, hitSpeed: 1.5, range: 0.75, speed: 1.9, radius: 0.45,
    targets: 'buildings', deployTime: 1.0, scale: 0.95, height: 1.3,
    desc: '骑着野猪直冲建筑的快攻核心。对手不管就会掉一座塔。',
  },
  {
    id: 'dragon', name: '飞龙宝宝', cost: 4, kind: 'troop', rarity: 'epic',
    icon: 'assets/models/icons/unit_dragon.png', model: 'unit_dragon',
    count: 1, hp: 800, dmg: 100, hitSpeed: 1.8, range: 3.0, speed: 1.35, radius: 0.4,
    targets: 'all', flying: true, splash: 1.4, deployTime: 1.0, scale: 1.0, height: 1.2,
    desc: '飞行单位，喷出范围火球。能越过河流，清理人海很好用。',
  },
  {
    id: 'wizard', name: '法师', cost: 5, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_wizard.png', model: 'unit_wizard',
    count: 1, hp: 340, dmg: 130, hitSpeed: 1.6, range: 5.0, speed: 1.0, radius: 0.24,
    targets: 'all', splash: 1.6, deployTime: 1.0, scale: 0.95, height: 1.25,
    desc: '范围火球法师。一发能清掉成群小兵，但自己很脆。',
  },
  {
    id: 'skeleton-army', name: '骷髅军团', cost: 3, kind: 'troop', rarity: 'epic',
    icon: 'assets/models/icons/unit_skeleton.png', model: 'unit_skeleton',
    count: 15, hp: 32, dmg: 32, hitSpeed: 1.0, range: 0.5, speed: 1.8, radius: 0.15,
    targets: 'ground', deployTime: 1.0, scale: 0.7, height: 1.0,
    desc: '十五只骷髅一拥而上。围杀巨人、野猪的利器，怕范围法术。',
  },
  {
    id: 'cannon', name: '加农炮', cost: 3, kind: 'building', rarity: 'common',
    icon: 'assets/models/icons/building_cannon.png', model: 'building_cannon',
    count: 1, hp: 450, dmg: 127, hitSpeed: 1.0, range: 5.5, radius: 0.55,
    targets: 'ground', lifetime: 30, deployTime: 1.0, scale: 1.0, height: 1.1,
    desc: '只打地面建筑的防守炮台，持续 30 秒。用来拉扯野猪和巨人。',
  },
  {
    id: 'minions', name: '亡灵', cost: 3, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_minion.png', model: 'unit_minion',
    count: 3, hp: 90, dmg: 40, hitSpeed: 1.0, range: 2.5, speed: 1.6, radius: 0.2,
    targets: 'all', flying: true, deployTime: 1.0, scale: 0.9, height: 1.1,
    desc: '三只飞行小恶魔，速度快、能对空。怕箭雨和法师。',
  },
  {
    id: 'valkyrie', name: '女武神', cost: 4, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_valkyrie.png', model: 'unit_valkyrie',
    count: 1, hp: 880, dmg: 120, hitSpeed: 1.5, range: 0.8, speed: 1.0, radius: 0.3,
    targets: 'ground', splash: 1.3, deployTime: 1.0, scale: 0.96, height: 1.25,
    desc: '旋转斧头的范围近战。人海和骷髅军团的天敌。',
  },
  {
    id: 'prince', name: '王子', cost: 5, kind: 'troop', rarity: 'epic',
    icon: 'assets/models/icons/unit_prince.png', model: 'unit_prince',
    count: 1, hp: 1100, dmg: 240, hitSpeed: 1.5, range: 0.85, speed: 1.05, radius: 0.34,
    targets: 'ground', charge: { distance: 2.6, multiplier: 2 }, deployTime: 1.0, scale: 1.0, height: 1.3,
    desc: '蓄力冲锋造成双倍伤害。从后排冲出来，能一击撞碎防线。',
  },
  {
    id: 'witch', name: '女巫', cost: 5, kind: 'troop', rarity: 'epic',
    icon: 'assets/models/icons/unit_witch.png', model: 'unit_witch',
    count: 1, hp: 500, dmg: 49, hitSpeed: 0.7, range: 5.0, speed: 1.0, radius: 0.24,
    targets: 'all', splash: 1.0, deployTime: 1.0, scale: 0.95, height: 1.25,
    spawner: { cardId: 'skeletons', interval: 7.5, max: 6 },
    desc: '持续召唤骷髅的女巫，攻击频率高。站桩越久越难处理。',
  },
  {
    id: 'mini-pekka', name: '迷你皮卡', cost: 4, kind: 'troop', rarity: 'rare',
    icon: 'assets/models/icons/unit_minipekka.png', model: 'unit_minipekka',
    count: 1, hp: 600, dmg: 325, hitSpeed: 1.6, range: 0.75, speed: 1.5, radius: 0.3,
    targets: 'ground', deployTime: 1.0, scale: 0.95, height: 1.3,
    desc: '高速高单体的机械杀手。一刀砍碎法师和火枪手，但怕人海和拉扯。',
  },
  {
    id: 'balloon', name: '气球', cost: 5, kind: 'troop', rarity: 'epic',
    icon: 'assets/models/icons/unit_balloon.png', model: 'unit_balloon',
    count: 1, hp: 1050, dmg: 600, hitSpeed: 2.0, range: 0.6, speed: 0.9, radius: 0.45,
    targets: 'buildings', flying: true, deployTime: 1.0, scale: 1.0, height: 2.3,
    deathArea: { radius: 2.5, damage: 150, towerMultiplier: 0.3 },
    desc: '飞行的建筑杀手，只攻塔。被击落时会掉下炸弹，造成范围伤害。',
  },
  {
    id: 'bomber', name: '炸弹人', cost: 2, kind: 'troop', rarity: 'common',
    icon: 'assets/models/icons/unit_bomber.png', model: 'unit_bomber',
    count: 1, hp: 119, dmg: 83, hitSpeed: 1.8, range: 4.5, speed: 1.0, radius: 0.22,
    targets: 'ground', splash: 1.5, deployTime: 1.0, scale: 0.85, height: 1.15,
    desc: '两费的地面范围投弹手。清骷髅、哥布林很划算，但完全打不了空中。',
  },
  {
    id: 'fireball', name: '火球', cost: 4, kind: 'spell', rarity: 'rare',
    icon: 'assets/models/icons/spell_fireball.png',
    spell: { radius: 2.5, damage: 325, delay: 0.55, towerMultiplier: 0.30, style: 'fireball' },
    desc: '范围内高额伤害，对皇家塔只有 30%。也能用来斩杀残血塔。',
  },
  {
    id: 'arrows', name: '箭雨', cost: 3, kind: 'spell', rarity: 'common',
    icon: 'assets/models/icons/spell_arrows.png',
    spell: { radius: 4.0, damage: 115, delay: 0.7, towerMultiplier: 0.30, style: 'arrows' },
    desc: '大面积箭雨，清理骷髅、哥布林和亡灵军团最划算。',
  },
  {
    id: 'zap', name: '电击', cost: 2, kind: 'spell', rarity: 'common',
    icon: 'assets/models/icons/spell_zap.png',
    spell: { radius: 2.5, damage: 80, delay: 0.25, towerMultiplier: 0.40, style: 'zap', stun: 1.0 },
    desc: '小范围电击，伤害不高但能让范围内的敌军短暂瘫痪，适合打断和保塔。',
  },
];

export const CARD_MAP = new Map(CARDS.map((card) => [card.id, card]));

export const DEFAULT_DECK = ['knight', 'archers', 'skeletons', 'fireball', 'giant', 'musketeer', 'goblins', 'arrows'];

export const DECK_PRESETS: { id: string; name: string; note: string; deck: string[] }[] = [
  {
    id: 'balanced', name: '均衡推进', note: '新手推荐 · 攻守兼备',
    deck: ['knight', 'archers', 'skeletons', 'fireball', 'giant', 'musketeer', 'goblins', 'arrows'],
  },
  {
    id: 'beatdown', name: '巨人重推', note: '沉底巨人 · 后排跟进',
    deck: ['giant', 'musketeer', 'dragon', 'barbarians', 'arrows', 'skeletons', 'valkyrie', 'fireball'],
  },
  {
    id: 'cycle', name: '野猪速转', note: '快速循环 · 桥头施压',
    deck: ['hog', 'goblins', 'skeletons', 'fireball', 'knight', 'archers', 'cannon', 'arrows'],
  },
  {
    id: 'control', name: '防守控制', note: '先守后攻 · 赚费反击',
    deck: ['knight', 'cannon', 'musketeer', 'witch', 'fireball', 'skeletons', 'archers', 'prince'],
  },
  {
    id: 'air', name: '气球空袭', note: '空中重锤 · 死亡炸弹',
    deck: ['balloon', 'mini-pekka', 'bomber', 'zap', 'skeletons', 'musketeer', 'valkyrie', 'arrows'],
  },
];

export const ENEMY_DECKS: string[][] = [
  ['knight', 'archers', 'skeletons', 'fireball', 'giant', 'musketeer', 'goblins', 'arrows'],
  ['hog', 'goblins', 'skeletons', 'fireball', 'knight', 'archers', 'cannon', 'arrows'],
  ['giant', 'musketeer', 'dragon', 'barbarians', 'arrows', 'skeletons', 'valkyrie', 'fireball'],
  ['prince', 'witch', 'valkyrie', 'skeletons', 'arrows', 'musketeer', 'goblins', 'fireball'],
  ['balloon', 'mini-pekka', 'bomber', 'zap', 'skeletons', 'musketeer', 'valkyrie', 'arrows'],
];

export function averageCost(deck: string[]): number {
  const total = deck.reduce((sum, id) => sum + (CARD_MAP.get(id)?.cost ?? 0), 0);
  return deck.length ? total / deck.length : 0;
}

export function cardById(id: string): CardDef {
  const card = CARD_MAP.get(id);
  if (!card) throw new Error(`unknown card ${id}`);
  return card;
}





