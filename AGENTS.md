# AGENTS.md — 皇室战争 3D（clash-royale）

## 硬约束

- 这是非官方、非商业的同人复刻；不使用 Supercell 的原画、原音效、模型或反编译资源。运行时所有模型、图标、音效均由本仓库原创生成。
- 运行时 UI 与文案保持全中文。视觉方向是深色低多边形街机风：皇家金 + 蓝红阵营色，不使用前端框架与外部字体。
- 游戏必须作为纯静态页面在 iframe 内运行；退出时用 `postMessage({ type: 'lowpoly:exit' })` 通知总站，不要操作 `window.top`。
- 所有资源使用相对路径；构建产物必须落在本仓库的 `site/`。

## 运行与构建

- 依赖安装：`npm install`；构建：`npm run build`（esbuild → `demo/game.js`）；暂存：`npm run stage`（输出 `site/`）；完整检查：`npm run check`。
- 本地预览：在仓库根目录 `python -m http.server 8765 --bind 127.0.0.1`，打开 `http://127.0.0.1:8765/game.html`。不要用 `file://` 打开，GLB 会被 CORS 拦截。
- three.js 0.160.0 已打进 `demo/game.js`，运行时完全离线。`demo/game.js` 是生成产物，不要手改。
- 修改 TS 后重新 `npm run build`；修改 `ui/game.css` 或 `game.html` 后 bump 对应的 `?v=`。
- `npm run typecheck` 使用 tsc 做类型检查（esbuild 本身不检查类型）。

## 机制事实（复刻基准）

- 标准 1v1：3 分钟常规赛 + 最多 2 分钟加时赛。普通时间每 2.8 秒 1 圣水，起手 5、上限 10；常规最后一分钟双倍；加时赛前 60 秒双倍、后 60 秒三倍。
- 摧毁公主塔得 1 皇冠，摧毁国王塔立即获胜并记 3 皇冠。常规时间皇冠多者胜；平局进加时，加时先破塔者胜；加时结束按**双方最弱皇家塔**剩余血量判定（最弱塔被摧毁、攻击方补 1 皇冠），完全相同才平局。
- 竞技场按官方 18×32 格缩放：公主塔中心距底线 6.5 格、国王塔中心距底线 3 格，河道 2 格宽，双桥 3 格宽；推掉公主塔后该侧开放“口袋”部署区（约在敌方半场该塔后方），可直接过河落兵。
- 公主塔被摧毁或国王塔受伤后，国王塔启动，约 4 秒后开始射击。地面部队必须走左右两座桥；飞行单位可直穿河道。
- 法术对皇家塔只造成 30% 伤害；国王塔同样吃减伤。所有部队/建筑部署时间为 1 秒。
- 8 张卡组：手牌 4 张 + 下一张可见，用掉的牌回到牌库末尾。
- 卡牌数值以经典 1 级数据为基准做等比缩放，见 `src/core/cards.ts`。不要把塔血/伤害随意调高，否则圣水交换会失真。

## 代码结构

- `src/core/cards.ts`：22 张卡牌的数值、稀有度、图标、预设卡组。改卡先改这里。
- `src/game/game.ts`：对局状态机（倒计时/常规/加时/结算）、圣水、手牌循环、部署合法性、皇冠与胜负判定；也是 `BattleContext` 的实现者。
- `src/game/entities.ts`：`Unit` / `Tower` / `Projectile` / `SpellCast` / 血条。单位寻路、过桥、仇恨、范围伤害都在这里。
- `src/game/ai.ts`：三档 AI 的防守/推进/法术决策。
- `src/game/arena.ts`：渲染器、相机、地形、河流、桥、塔基环境与屏幕→地面射线。
- `src/game/modelLib.ts`：GLB 加载、队伍材质染色、从命名部件重建程序化骨骼 `UnitRig`。
- `src/game/effects.ts`：粒子、冲击波、爆炸。`src/game/audio.ts`：WebAudio 合成音效与氛围音乐。
- `src/main.ts`：所有 DOM 界面、标题/卡组/设置/说明、HUD、暂停、结算、拖动/点击部署、卡牌筛选与详情弹层、localStorage。

## 资产生成

- 所有 3D 模型都在 `assets/models/src/*.forma`；由 `assets/scripts/gen_models.py` 生成这些 Sculta 源文件，再用 `assets/scripts/build_models.py` 调用全局 `sculta` 导出 GLB 到 `assets/models/generated/`。
- 图标由 `assets/scripts/build_icons.py` 把 `assets/models/previews/*.png` 去背裁切成 `assets/models/icons/*.png`。
- 角色部件命名约定：`torso` / `head` / `arm_l` / `arm_r` / `leg_l` / `leg_r` / `wing_l` / `wing_r` / `weapon_*` / `shield*`。`UnitRig` 依赖这些名字自动找关节枢轴；改模型时保持命名。
- 材质名 `team` 会被运行时按阵营染成蓝/红。塔顶、旗帜、披风等阵营色部件务必用 `team` 材质。
- 改模型后重新跑 `python assets/scripts/gen_models.py` → `build_models.py` → `build_icons.py`，再把生成的 GLB/PNG 一起提交。

## 验证方式

- 没有自动化玩法测试，必须做浏览器 smoke test：
  1. 加载无控制台报错，标题页 3D 竞技场可见；
  2. 卡组页能选满 8 张、筛选/详情/预设生效、平均圣水正确、移动端固定开战栏可用；
  3. 开局倒计时 → 拖动或点击出牌 → 圣水扣除/回复 → AI 出牌 → 塔掉血 → 皇冠变化；
  4. 暂停/继续/重开/返回主菜单；
  5. 打满三分钟进入加时，或直接打掉国王塔验证立即结束；
  6. 结算页数据、再来一局、返回主菜单；
  7. 窄屏（约 800×600）不溢出，触屏点选可用；
  8. `npm run check` 通过，`site/` 体积正常。
- `window.__game` 暴露当前 Game 实例，便于控制台快速检查（phase/elixir/units/towers）。

## 进一步文档

- `README.md`：玩法、运行、素材说明
- `docs/ROADMAP.md`：长期功能与规则清单
- `docs/ART_ROADMAP.md`：模型 / 渲染 / 动作 / 特效专项清单
