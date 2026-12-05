import {
  CARDS, CARD_MAP, DEFAULT_DECK, DECK_PRESETS, ENEMY_DECKS, RARITY_LABEL,
  averageCost, cardById, type CardDef,
} from './core/cards';
import { AudioEngine } from './game/audio';
import { DIFFICULTY_LABEL, type Difficulty } from './game/ai';
import { Game, type GameEvent, type HudSnapshot, type MatchResult } from './game/game';
import { loadModels } from './game/modelLib';

type ScreenName = 'title' | 'deck' | 'help' | 'settings' | 'battle' | 'result';

interface SavedStats {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
}

interface Settings {
  sfx: boolean;
  music: boolean;
  quality: 'high' | 'low';
  difficulty: Difficulty;
}

const LS_DECK = 'clash-royale.deck.v1';
const LS_STATS = 'clash-royale.stats.v1';
const LS_SETTINGS = 'clash-royale.settings.v1';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

function validDeck(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length !== 8) return null;
  const deck = value.filter((id): id is string => typeof id === 'string' && CARD_MAP.has(id));
  if (deck.length !== 8 || new Set(deck).size !== 8) return null;
  return deck;
}

const storedDeck = (() => {
  try {
    const raw = localStorage.getItem(LS_DECK);
    const parsed = raw ? JSON.parse(raw) : null;
    return validDeck(parsed) ?? [...DEFAULT_DECK];
  } catch { return [...DEFAULT_DECK]; }
})();

const settings: Settings = readJson<Settings>(LS_SETTINGS, {
  sfx: true, music: true, quality: 'high', difficulty: 'normal',
});
if (!['easy', 'normal', 'hard'].includes(settings.difficulty)) settings.difficulty = 'normal';
if (!['high', 'low'].includes(settings.quality)) settings.quality = 'high';

const stats: SavedStats = readJson<SavedStats>(LS_STATS, {
  games: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0,
});

const audio = new AudioEngine();
audio.setSfx(settings.sfx);
audio.setMusic(settings.music);

const canvas = $<HTMLCanvasElement>('#stage');
const screens: Record<ScreenName, HTMLElement> = {
  title: $('#screen-title'),
  deck: $('#screen-deck'),
  help: $('#screen-help'),
  settings: $('#screen-settings'),
  battle: $('#screen-battle'),
  result: $('#screen-result'),
};
const loading = $('#loading');
const loadingBar = $('#loading-bar');
const loadingNote = $('.loading-note');
const mainMenu = $('#main-menu');
const deckSlots = $('#deck-slots');
const cardCollection = $('#card-collection');
const presetList = $('#preset-list');
const difficultyPicker = $('#difficulty-picker');
const avgCostEl = $('#avg-cost');
const deckNote = $('#deck-note');
const startBattleBtn = $<HTMLButtonElement>('#start-battle');
const handEl = $('#hand');
const nextCardEl = $('#next-card');
const toastEl = $('#toast');
const noticeEl = $('#notice');
const countdownEl = $('#countdown');
const pauseModal = $('#pause-modal');
const resultCard = document.querySelector<HTMLElement>('.result-card')!;
const resultTitle = $('#result-title');
const resultReason = $('#result-reason');
const resultCrowns = $('#result-crowns');
const resultStats = $('#result-stats');
const flashEl = $('#flash');

let game: Game;
let currentScreen: ScreenName = 'title';
let deck: string[] = storedDeck;
let enemyDeck: string[] = ENEMY_DECKS[0];
let handSignature = '';
let handCardEls: HTMLButtonElement[] = [];
let toastTimer = 0;
let noticeTimer = 0;
let resultTimer = 0;
let matchToken = 0;
let lastResult: MatchResult | null = null;

// ---------------------------------------------------------------- bootstrap
async function boot(): Promise<void> {
  $('#build-tag').textContent = 'BUILD 2026.12 · v1';
  renderTitleStats();
  bindUI();
  bindKeyboard();
  try {
    await loadModels((loaded, total) => {
      loadingBar.style.width = `${Math.round((loaded / total) * 100)}%`;
      loadingNote.textContent = `正在打造竞技场… ${loaded}/${total}`;
    });
    game = new Game(canvas, audio);
    game.on(handleGameEvent);
    (window as unknown as { __game: Game }).__game = game;
    game.setQuality(settings.quality);
    game.enterMenu();
    if (game) applyDifficultyUI();
    loading.classList.add('done');
    setTimeout(() => { loading.hidden = true; }, 520);
    if (window.parent !== window) window.parent.postMessage({ type: 'lowpoly:ready' }, '*');
    showScreen('title');
    const params = new URLSearchParams(location.search);
    if (params.has('battle')) startBattle();
    else if (params.has('deck')) showScreen('deck');
  } catch (error) {
    console.error(error);
    loadingNote.textContent = '竞技场加载失败，请刷新重试。';
    loadingNote.style.color = '#ff8d86';
  }
}

function renderTitleStats(): void {
  $('#stat-games').textContent = String(stats.games);
  $('#stat-record').textContent = `${stats.wins} / ${stats.losses} / ${stats.draws}`;
  $('#stat-streak').textContent = String(stats.bestStreak);
}

// ---------------------------------------------------------------- navigation
function showScreen(name: ScreenName): void {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  currentScreen = name;
  document.body.classList.toggle('in-battle', name === 'battle');
  document.body.classList.toggle('menu-open', name !== 'battle');
  if (name === 'title') {
    if (game && game.phase !== 'menu') game.enterMenu();
    if (audio.ctxReady) audio.startMusic('menu');
    renderTitleStats();
    setTimeout(() => mainMenu.querySelector<HTMLButtonElement>('[data-autofocus]')?.focus({ preventScroll: true }), 30);
  } else if (name === 'deck') {
    renderDeck();
  } else if (name === 'battle') {
    handSignature = '';
  }
  if (name !== 'battle') {
    pauseModal.hidden = true;
    if (game) game.paused = false;
    document.body.classList.remove('placing');
  }
}

function openDeck(): void {
  renderDeck();
  showScreen('deck');
}

// ---------------------------------------------------------------- deck UI
function renderDeck(): void {
  deckSlots.innerHTML = '';
  for (let i = 0; i < 8; i += 1) {
    const id = deck[i];
    if (id) {
      const card = cardById(id);
      const el = cardElement(card, { slot: true });
      el.dataset.slot = String(i);
      el.title = '点击移出卡组';
      deckSlots.appendChild(el);
    } else {
      const empty = document.createElement('div');
      empty.className = 'slot-empty';
      empty.textContent = `槽位 ${i + 1}`;
      deckSlots.appendChild(empty);
    }
  }

  cardCollection.innerHTML = '';
  for (const card of CARDS) {
    const el = cardElement(card, { inDeck: deck.includes(card.id) });
    el.dataset.cardId = card.id;
    el.title = `${card.desc}\n点击${deck.includes(card.id) ? '移出' : '加入'}卡组`;
    cardCollection.appendChild(el);
  }

  presetList.innerHTML = '';
  for (const preset of DECK_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.innerHTML = `<b>${preset.name}</b><small>${preset.note}</small>`;
    btn.addEventListener('click', () => {
      deck = [...preset.deck];
      persistDeck();
      renderDeck();
      audio.play('click');
    });
    presetList.appendChild(btn);
  }

  avgCostEl.textContent = averageCost(deck).toFixed(1);
  const ready = deck.length === 8;
  startBattleBtn.disabled = !ready;
  startBattleBtn.style.opacity = ready ? '1' : '.5';
  deckNote.textContent = ready ? `卡组就绪 · 平均 ${averageCost(deck).toFixed(1)} 圣水` : `还需选择 ${8 - deck.length} 张卡牌`;
  $('#collection-count').textContent = String(CARDS.length);
  applyDifficultyUI();
}

function toggleCard(id: string): void {
  if (deck.includes(id)) {
    deck = deck.filter((x) => x !== id);
  } else if (deck.length >= 8) {
    showToast('卡组已满，先移出一张卡牌');
    return;
  } else {
    deck.push(id);
  }
  persistDeck();
  renderDeck();
  audio.play('click');
}

function persistDeck(): void {
  writeJson(LS_DECK, deck);
}

function applyDifficultyUI(): void {
  for (const btn of difficultyPicker.querySelectorAll<HTMLButtonElement>('button')) {
    btn.classList.toggle('active', btn.dataset.diff === settings.difficulty);
  }
}

function cardElement(card: CardDef, opts: { hand?: boolean; slot?: boolean; selected?: boolean; inDeck?: boolean; index?: number } = {}): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `card rarity-${card.rarity}`;
  if (opts.hand) btn.classList.add('hand-card');
  if (opts.slot) btn.classList.add('slot-card');
  if (opts.selected) btn.classList.add('is-selected');
  if (opts.inDeck) btn.classList.add('in-deck');
  btn.dataset.cardId = card.id;
  if (opts.index !== undefined) btn.dataset.index = String(opts.index);
  btn.innerHTML = `
    <span class="cost">${card.cost}</span>
    ${opts.hand ? '' : `<span class="rarity">${RARITY_LABEL[card.rarity]}</span>`}
    <span class="art"><img src="${card.icon}" alt="" draggable="false"></span>
    <span class="name">${card.name}</span>
    ${opts.hand ? `<span class="key">${(opts.index ?? 0) + 1}</span>` : ''}
  `;
  return btn;
}

// ---------------------------------------------------------------- battle
function startBattle(): void {
  matchToken += 1;
  lastResult = null;
  enemyDeck = ENEMY_DECKS[Math.floor(Math.random() * ENEMY_DECKS.length)];
  document.body.classList.remove('placing');
  showScreen('battle');
  game.paused = false;
  game.start({ playerDeck: deck, enemyDeck, difficulty: settings.difficulty });
  handSignature = '';
  updateHud();
  updateHand(true);
  hideToast();
  countdownEl.hidden = false;
}

function rematch(): void {
  screens.result.hidden = true;
  startBattle();
}

function pauseGame(): void {
  if (!game || (game.phase !== 'normal' && game.phase !== 'overtime' && game.phase !== 'countdown')) return;
  game.paused = true;
  pauseModal.hidden = false;
  audio.play('click');
}

function resumeGame(): void {
  game.paused = false;
  pauseModal.hidden = true;
  audio.play('click');
}

function quitBattleToMenu(): void {
  matchToken += 1;
  pauseModal.hidden = true;
  screens.result.hidden = true;
  game.enterMenu();
  audio.startMusic('menu');
  showScreen('title');
}

function updateHand(force = false): void {
  const hud = game.getHud();
  const sig = hud.hand.map((c) => c.id).join(',');
  if (!force && sig === handSignature) {
    for (let i = 0; i < handCardEls.length; i += 1) {
      const el = handCardEls[i];
      const card = hud.hand[i];
      if (!card) continue;
      el.classList.toggle('is-disabled', hud.elixir[0] < card.cost);
      el.classList.toggle('is-selected', hud.selected === i);
    }
    return;
  }
  handSignature = sig;
  handEl.innerHTML = '';
  handCardEls = [];
  hud.hand.forEach((card, i) => {
    const el = cardElement(card, { hand: true, index: i });
    el.classList.toggle('is-disabled', hud.elixir[0] < card.cost);
    el.classList.toggle('is-selected', hud.selected === i);
    el.addEventListener('click', () => {
      audio.unlock();
      game.selectCard(i);
      audio.play('click');
    });
    handEl.appendChild(el);
    handCardEls.push(el);
  });
  nextCardEl.innerHTML = '';
  if (hud.next) {
    const el = cardElement(hud.next, {});
    el.style.pointerEvents = 'none';
    nextCardEl.appendChild(el);
  }
}

function updateHud(): void {
  if (!game) return;
  const hud = game.getHud();
  const time = Math.max(0, Math.ceil(hud.timeLeft));
  $('#timer').textContent = `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
  const rate = hud.phase === 'overtime' ? (hud.timeLeft < 60 ? 3 : 2) : hud.timeLeft <= 60 ? 2 : 1;
  $('#elixir-rate').textContent = `×${rate}`;
  const label = hud.phase === 'countdown' ? '准备'
    : hud.phase === 'ended' ? '对战结束'
    : hud.phase === 'overtime' ? (rate === 3 ? '三倍圣水' : '加时赛')
    : rate === 2 ? '双倍圣水' : '常规时间';
  $('#phase-label').textContent = label;

  const val = hud.elixir[0];
  $('#elixir-count').textContent = String(Math.floor(val));
  const segments = document.querySelectorAll<HTMLElement>('#elixir-bar i');
  segments.forEach((seg, i) => {
    const p = Math.max(0, Math.min(1, val - i));
    seg.style.setProperty('--p', String(p));
  });

  setCrowns($('#enemy-crowns'), hud.crowns[1]);
  setCrowns($('#player-crowns'), hud.crowns[0]);

  if (hud.phase === 'countdown') {
    countdownEl.hidden = false;
    countdownEl.textContent = hud.countdown > 0.35 ? String(Math.ceil(hud.countdown)) : '开战!';
  } else {
    countdownEl.hidden = true;
  }

  updateHand();
}

function setCrowns(el: HTMLElement, count: number): void {
  const key = `${count}`;
  if (el.dataset.count === key) return;
  el.dataset.count = key;
  el.innerHTML = [0, 1, 2].map((i) => `<span class="crown${i < count ? ' filled' : ''}">♛</span>`).join('');
}

function showResult(result: MatchResult): void {
  showScreen('result');
  lastResult = result;
  resultCard.classList.remove('defeat', 'draw');
  if (result.winner === 0) {
    resultTitle.textContent = '胜利';
    resultCard.classList.add('win');
  } else if (result.winner === 1) {
    resultTitle.textContent = '失败';
    resultCard.classList.add('defeat');
  } else {
    resultTitle.textContent = '平局';
    resultCard.classList.add('draw');
  }
  resultCrowns.innerHTML = [0, 1, 2].map((i) => `<span class="crown${i < result.crowns[0] ? ' filled' : ''}">♛</span>`).join('');
  resultReason.textContent = `你 ${result.crowns[0]} : ${result.crowns[1]} 对手 · ${result.reason}`;
  const mins = Math.floor(result.duration / 60);
  const secs = Math.floor(result.duration % 60);
  resultStats.innerHTML = [
    ['出牌数', String(result.stats.cardsPlayed[0])],
    ['消耗圣水', String(result.stats.elixirSpent[0])],
    ['摧毁皇家塔', String(result.stats.towersDestroyed[0])],
    ['对局时长', `${mins}:${String(secs).padStart(2, '0')}`],
  ].map(([k, v]) => `<div class="result-stat"><span>${k}</span><b>${v}</b></div>`).join('');
  audio.play(result.winner === 0 ? 'win' : result.winner === 1 ? 'lose' : 'click');
}

// ---------------------------------------------------------------- events
function handleGameEvent(event: GameEvent): void {
  switch (event.type) {
    case 'toast': showToast(event.text); break;
    case 'notice': showNotice(event.text, event.sub); break;
    case 'phase':
      if (event.phase === 'overtime') {
        setTimeout(() => showNotice('加时赛', '先摧毁一座皇家塔的一方获胜'), 30);
      }
      break;
    case 'tower':
      flash();
      if (event.towerType === 'princess' && event.team === 1) {
        showToast('敌方公主塔倒下 · 我方口袋部署区已开放');
      }
      break;
    case 'selection':
      document.body.classList.toggle('placing', event.index >= 0);
      if (event.index >= 0) hideToast();
      if (event.index < 0) updateHud();
      break;
    case 'elixir':
      if (event.team === 0) hideToast();
      break;
    case 'end': {
      const result = event.result;
      const key = String(matchToken);
      stats.games += 1;
      if (result.winner === 0) {
        stats.wins += 1;
        stats.streak += 1;
        stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
      } else if (result.winner === 1) {
        stats.losses += 1;
        stats.streak = 0;
      } else {
        stats.draws += 1;
      }
      writeJson(LS_STATS, stats);
      playResultFlash(result);
      window.clearTimeout(resultTimer);
      resultTimer = window.setTimeout(() => {
        if (key === String(matchToken) && game.phase === 'ended') showResult(result);
      }, 1200);
      break;
    }
    default: break;
  }
}

function playResultFlash(result: MatchResult): void {
  if (result.winner === 0) {
    document.documentElement.classList.add('result-win');
    setTimeout(() => document.documentElement.classList.remove('result-win'), 1600);
  }
}

function flash(): void {
  flashEl.classList.remove('on');
  void flashEl.offsetWidth;
  flashEl.classList.add('on');
  setTimeout(() => flashEl.classList.remove('on'), 380);
}

function showToast(text: string): void {
  toastEl.textContent = text;
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toastEl.hidden = true; }, 1900);
}

function hideToast(): void {
  toastEl.hidden = true;
  window.clearTimeout(toastTimer);
}

function showNotice(text: string, sub = ''): void {
  noticeEl.querySelector('b')!.textContent = text;
  noticeEl.querySelector('span')!.textContent = sub;
  noticeEl.hidden = false;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { noticeEl.hidden = true; }, 2600);
}

// ---------------------------------------------------------------- input
function bindUI(): void {
  mainMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (!btn) return;
    audio.unlock();
    audio.play('click');
    switch (btn.dataset.action) {
      case 'play': openDeck(); break;
      case 'deck': openDeck(); break;
      case 'help': showScreen('help'); break;
      case 'settings': showScreen('settings'); break;
      case 'quit': quitGame(); break;
      default: break;
    }
  });

  document.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.play('click');
      showScreen(btn.dataset.back as ScreenName);
    });
  });

  deckSlots.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]');
    if (!el) return;
    const id = el.dataset.cardId;
    if (id) { deck = deck.filter((x) => x !== id); persistDeck(); renderDeck(); audio.play('click'); }
  });

  cardCollection.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card-id]');
    if (el?.dataset.cardId) toggleCard(el.dataset.cardId);
  });

  difficultyPicker.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-diff]');
    if (!btn) return;
    settings.difficulty = btn.dataset.diff as Difficulty;
    writeJson(LS_SETTINGS, settings);
    applyDifficultyUI();
    audio.play('click');
  });

  startBattleBtn.addEventListener('click', () => {
    audio.unlock();
    if (deck.length !== 8) { showToast('请先选满 8 张卡牌'); return; }
    audio.play('click');
    startBattle();
  });

  $('#clear-deck').addEventListener('click', () => {
    deck = [];
    persistDeck();
    renderDeck();
    audio.play('click');
  });

  $('#pause-btn').addEventListener('click', pauseGame);
  $('#resume-btn').addEventListener('click', resumeGame);
  $('#restart-btn').addEventListener('click', () => { pauseModal.hidden = true; game.paused = false; startBattle(); });
  $('#quit-battle-btn').addEventListener('click', quitBattleToMenu);
  $('#rematch-btn').addEventListener('click', rematch);
  $('#result-menu-btn').addEventListener('click', quitBattleToMenu);

  $('#toggle-sfx').addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    settings.sfx = !settings.sfx;
    audio.setSfx(settings.sfx);
    applyToggle(btn, settings.sfx);
    writeJson(LS_SETTINGS, settings);
    if (settings.sfx) audio.play('click');
  });
  $('#toggle-music').addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    settings.music = !settings.music;
    audio.setMusic(settings.music);
    applyToggle(btn, settings.music);
    writeJson(LS_SETTINGS, settings);
    if (settings.music) audio.startMusic(currentScreen === 'battle' ? 'battle' : 'menu');
    else audio.stopMusic();
  });
  $('#quality-picker').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-quality]');
    if (!btn) return;
    settings.quality = btn.dataset.quality as 'high' | 'low';
    game?.setQuality(settings.quality);
    writeJson(LS_SETTINGS, settings);
    applyQualityUI();
    audio.play('click');
  });
  $('#reset-stats').addEventListener('click', () => {
    stats.games = 0; stats.wins = 0; stats.losses = 0; stats.draws = 0; stats.streak = 0; stats.bestStreak = 0;
    writeJson(LS_STATS, stats);
    renderTitleStats();
    showToast('战绩已重置');
    audio.play('click');
  });

  applyToggle($<HTMLButtonElement>('#toggle-sfx'), settings.sfx);
  applyToggle($<HTMLButtonElement>('#toggle-music'), settings.music);
  applyQualityUI();

  const unlock = () => {
    audio.unlock();
    if (audio.ctxReady && currentScreen !== 'battle') audio.startMusic('menu');
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: false });
  window.addEventListener('keydown', unlock, { once: false });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !location.search.includes('nopause') && currentScreen === 'battle' && game && (game.phase === 'normal' || game.phase === 'overtime')) pauseGame();
  });
}

function applyToggle(btn: HTMLButtonElement, on: boolean): void {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-checked', String(on));
}

function applyQualityUI(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('#quality-picker [data-quality]')) {
    btn.classList.toggle('active', btn.dataset.quality === settings.quality);
  }
}

function bindKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    audio.unlock();
    if (e.key === 'Escape') {
      if (!pauseModal.hidden) { resumeGame(); return; }
      if (currentScreen === 'result') { quitBattleToMenu(); return; }
      if (currentScreen === 'battle') {
        if (game && game.getHud().selected >= 0) { game.clearSelection(); return; }
        if (game && game.phase === 'ended') { quitBattleToMenu(); return; }
        pauseGame();
        return;
      }
      if (currentScreen === 'deck' || currentScreen === 'help' || currentScreen === 'settings') {
        showScreen('title');
        return;
      }
      return;
    }
    if (e.key === 'p' || e.key === 'P') {
      if (currentScreen === 'battle' && pauseModal.hidden && game?.phase !== 'ended') pauseGame();
      else if (!pauseModal.hidden) resumeGame();
      return;
    }
    if (currentScreen === 'battle' && pauseModal.hidden) {
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx >= 0) { e.preventDefault(); game.selectCard(idx); }
    }
    if (currentScreen === 'title' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const buttons = [...mainMenu.querySelectorAll<HTMLButtonElement>('button')];
      const active = document.activeElement as HTMLElement;
      const i = buttons.indexOf(active as HTMLButtonElement);
      const next = e.key === 'ArrowDown' ? (i + 1 + buttons.length) % buttons.length : (i - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
      e.preventDefault();
    }
  });
}

function quitGame(): void {
  if (window.parent !== window) {
    window.parent.postMessage({ type: 'lowpoly:exit' }, '*');
  } else {
    showToast('已退出 · 可直接关闭页面');
    setTimeout(() => window.close(), 300);
  }
}

// ------------------------------------------------------------------- loop
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (game) {
    game.tick(dt);
    if (currentScreen === 'battle') updateHud();
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
void boot();
