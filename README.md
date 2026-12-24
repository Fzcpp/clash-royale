# 皇室战争 3D · LOWPOLY CLASH

非官方、非商业的低多边形同人复刻，用 three.js 和 Sculta 手工搭建的 3D 竞技场，在浏览器里还原《皇室战争》最核心的八卡圣水对决。

## 玩法

- **八张卡组**：从 22 张原创低模卡牌中选 8 张，平均圣水会影响卡组节奏。
- **圣水系统**：起手 5、上限 10，每 2.8 秒回 1 点；最后一分钟双倍，加时赛三倍。
- **线路距离**：18×32 格竞技场，官方塔位（公主塔距底线 6.5 格、国王塔 3 格），2 格宽河道、3 格宽双桥；地面部队必须走桥，飞行单位可直穿河道。
- **口袋部署**：推掉敌方公主塔后，该侧敌方半场开放一块口袋部署区，可以跳过桥直接压上。
- **完整胜负**：3 分钟常规赛 + 2 分钟加时赛；公主塔 1 皇冠，国王塔直接 3 皇冠获胜；决胜时刻按双方最弱皇家塔血量判定。
- **22 张卡牌**：骷髅兵、哥布林、弓箭手、骑士、野蛮人、巨人、火枪手、野猪骑士、飞龙宝宝、法师、骷髅军团、加农炮、亡灵、女武神、王子、女巫、迷你皮卡、气球、炸弹人、火球、箭雨、电击。
- **三档 AI**：简单 / 普通 / 困难，会防守、赚费、桥头推进和用法术斩杀。
- **完整界面流程**：标题 → 卡组 → 对战 → 暂停 → 结算 → 再来一局；本地保存卡组、难度、音效设置与战绩。

## 操作

| 操作 | 说明 |
| --- | --- |
| 拖动手牌 / 点击手牌 / `1`–`4` | 选卡 |
| 拖到或点击我方半场 | 部署部队或建筑 |
| 拖到或点击任意位置 | 释放法术 |
| 右键 / `Esc` | 取消选卡 |
| `P` / `Esc` | 暂停 |
| `Esc` | 返回上一级 / 关闭结算 |

## 运行与构建

```powershell
npm install
npm run build     # esbuild 打包到 demo/game.js
npm run stage     # 只把运行时文件复制到 site/
npm run check     # typecheck + build + stage
python -m http.server 8765 --bind 127.0.0.1
# 打开 http://127.0.0.1:8765/game.html
```

作为 `lowpoly-game` 的子游戏时，从总站根目录执行 `npm run build` 即可自动发现并构建。

## 技术

- TypeScript + three.js 0.160（已打包，运行时无外部依赖）+ 原生 DOM/CSS。
- 所有角色、塔、桥、树木、法术图标均由 [`Sculta`](https://github.com/wrong-nebula/sculta) 参数化生成：
  - 源文件：`assets/models/src/*.forma`
  - 生成脚本：`assets/scripts/gen_models.py` → `build_models.py` → `build_icons.py`
  - 运行时：`assets/models/generated/*.glb`，程序化关节动画。
- 音效/音乐由 WebAudio 实时合成，没有外部音频文件。
- 固定 1/60 步长模拟；渲染与 UI 解耦，HUD 每帧从 `Game.getHud()` 取快照。

## 目录

```text
clash-royale/
├─ game.html                 入口 + 所有界面结构
├─ ui/game.css               UI 视觉
├─ src/
│  ├─ core/cards.ts          卡牌数值与卡组
│  ├─ game/game.ts           对局状态机
│  ├─ game/entities.ts       单位/塔/弹道/法术
│  ├─ game/ai.ts             三档 AI
│  ├─ game/arena.ts          3D 竞技场
│  ├─ game/modelLib.ts       GLB 加载与程序化骨骼
│  ├─ game/effects.ts        粒子与爆炸
│  ├─ game/audio.ts          合成音效
│  └─ main.ts                界面与输入
├─ assets/models/src/        Sculta 模型源文件
├─ assets/models/generated/  导出的 GLB（提交）
├─ assets/models/icons/      卡牌图标（提交）
├─ tools/stage-site.mjs      暂存脚本
└─ lowpoly.json              游戏厅接入清单
```

## 素材与版权

- 本项目是《部落冲突：皇室战争》（Supercell）的非官方同人复刻，与 Supercell 无任何关联。
- 不使用原作的美术、模型、音效或反编译资源；所有 3D 模型由本仓库的 Sculta 脚本原创生成，UI 由 CSS 手写，音效由 WebAudio 合成。
- 卡牌名称与玩法规则仅用于致敬与说明。若权利方要求，停止分发即可。

## License

代码按 **PolyForm Noncommercial License 1.0.0** 非商业许可发布（仅允许个人学习、研究及其他非商业用途，禁止任何商业用途；详见根目录 `LICENSE`）。此前已发布的旧版本曾以 MIT 授权，历史版本的既有授权不作追溯变更；游戏玩法、原作名称与相关知识产权归 Supercell 所有。

