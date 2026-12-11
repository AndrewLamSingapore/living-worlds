[![LIVING WORLDS —— 一个记得你选择的世界。](docs/repository-banner.svg)](https://living-worlds-andrew-lam-singapore.vercel.app/)

# Living Worlds

> English: [README.md](README.md)

## 初次访问

Living Worlds 探索玩家选择能够影响游戏状态的互动叙事。从浏览器桌游练习开始，了解规则以及设备本地与托管游戏的区别。

[打开 Living Worlds](https://living-worlds-andrew-lam-singapore.vercel.app/) · [桌游练习](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice) · [全新安装](docs/FRESH_INSTALL.md)

**当前边界：** 这是原型；设备本地练习不同于服务器权威战役、商业采用或经验证的成果。

[浏览完整作品集](https://github.com/AndrewLamSingapore/AndrewLamSingapore/blob/main/README.zh-CN.md#精选项目)。


[**打开 Living Worlds ↗**](https://living-worlds-andrew-lam-singapore.vercel.app/) · [**讨论本项目**](https://authority-engine-app.vercel.app/contact?source=living-worlds) · [**认识 Andrew Lam**](https://authority-engine-app.vercel.app/about)

一个 AI 辅助持久角色扮演平台的独立工作原型。不声称商业采用或成果。

本产品独立实现 Shared Design Language v1 的概念。它拥有自己的运行时、数据库、密钥与部署。可选的作品集事件交换与公开导航将其连接到更广泛的工作，而不转移游戏权限。

## 持久世界智能——开发路线

Living Worlds 正在开发独立自主的计算世界模拟器，以角色扮演与桌游为首批应用。已合并的合成模拟整合见证范围内的记忆、感知、来源可追溯的知识、受规则约束的角色决策与派系演化。配对历史在一次初始互动后通过了 10,000 个平静世界时步的测试。独立的 Ashen 智能练习支持 64 个主动回合、确定性日志回放及本地移动端和桌面端浏览器测试。私有数据库日志通过了一次性数据库的并发与恢复测试。

**本地体验：** 运行 `npm run practice:ashen`，或运行 `npm run dev:tabletop` 后访问 `http://127.0.0.1:8766/_dev/ashen-practice`。这不是已托管的 Ashen Gate 叙事战役。NPC 建议不会自动执行，在线战役集成尚未验收。

[验收登记与证据（英文）](docs/WORLD_INTELLIGENCE_COMMISSIONING.md) · [开放验收事项 #92](https://github.com/AndrewLamSingapore/living-worlds/issues/92)。下一步是认证浏览器至 Edge 至数据库的端到端验收、实际 NPC 行动执行、旗舰世界集成及经独立批准的受保护暂存环境。源码与线上部署保持分离。

## 独立设备本地桌游练习

现有的无存档练习保持不变。一个显式的[设备本地练习模式](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice?save=local) 记录一份有界且经验证的操作日志，并使用所属确定性规则重建游戏状态。无需模型推理、账户、托管游戏 API 或数据库。这是一个仅限设备的教学冒险，而非服务器权威战役或竞技记录。请使用单个标签页；清除浏览器存储或显式清空日志会删除进度。日志最多允许 256 条操作，并拒绝格式错误或不兼容的数据，而不是静默恢复。运行 `npm run dev:tabletop` 并打开 `http://127.0.0.1:8766/tabletop/practice?save=local`；用 `node --test tests/tabletop-saved-practice.test.mjs` 验证。源码与部署验收仍是分开的。

## 独立智能替代方案

旁白现在无条件运行现有确定性基于规则的叙述器；环境供应商密钥无法激活外部模型。历史视频 API 退役新的生成与轮询，仅保留经授权的历史元数据。现有浏览器备好的电影级体验（`cinematics.js`）提供活动动画。托管战役仍需要认证、战役成员资格、配额与数据库持久化。设备本地桌游保持无数据库。这不是生成模型等效叙事或视频质量的声明。历史供应商代码仍保留在 Git 历史中。源码与部署行为必须分别验收；参见下方带日期的生产证据。

## 公开验证路径

[作品集公开信任中心](https://authority-engine-app.vercel.app/about#trust) · [带日期的公开浏览器审计历史](https://github.com/AndrewLamSingapore/authority-engine/actions/workflows/live-public-browser-evidence.yml) · [生态证据档案](https://github.com/AndrewLamSingapore)。

Authority Engine 的在线浏览器证据流水线使用 Chromium 与 WebKit 捕获其公开生产界面。其固定导航与定期检查记录在 [PR #181](https://github.com/AndrewLamSingapore/authority-engine/pull/181)。这些链接是共享的发现路径，并非声称本仓库的最新部署修订已通过该流水线测试。请分别检查所属项目的源码、当前 CI 与部署。不转移任何私有数据、运行时权限或产品所有权。

## 工作原理 —— 公开引擎与证据

**叙事 RPG 与桌游练习 —— 战役记忆设计、确定性游戏规则与有界创意协助。**

**决策/数据流：** 玩家选择 → 动作信封与策略 → 有界推理或确定性规则 → 状态更新 → 验证与旁白；浏览器桌游练习是独立的。

**查看实现：** [架构](#architecture)、[验证](#reproducible-verification-and-remaining-gates)、[全新安装](docs/FRESH_INSTALL.md)。

**复现并理解其边界：** 使用一次性战役。访客连续性绑定于浏览器；原始桌游棋盘只读；独立浏览器练习默认不存档，可显式选择设备本地日志存档。托管可存档桌游与竞技工作器尚未确立。

[公开 CI 历史](https://github.com/AndrewLamSingapore/living-worlds/actions)。源码、自动化检查、在线部署与独立验证结果是不同的事物。公开逻辑可供审查；私有记录、凭证与运行时内容保持受保护。AI 辅助开发并不等同于无人辅助的原创声明。

## 从这里开始

| 你想…… | 前往 |
| --- | --- |
| 探索原型 | [Living Worlds](https://living-worlds-andrew-lam-singapore.vercel.app/)、[仅浏览器桌游练习](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice) 与[访客预览限制](#current-release) |
| 运行或查看源码 | [架构](#architecture)、[验证](#reproducible-verification-and-remaining-gates) 与[全新安装](docs/FRESH_INSTALL.md) |
| 讨论或报告问题 | [Issues](https://github.com/AndrewLamSingapore/living-worlds/issues) 与 [Discussions](https://github.com/AndrewLamSingapore/living-worlds/discussions) · [Wiki](https://github.com/AndrewLamSingapore/living-worlds/wiki)；请附复现步骤，不含凭证或私有战役数据 |

[浏览项目与源码目录](https://github.com/AndrewLamSingapore/AndrewLamSingapore#selected-work) · [关于 Andrew](https://authority-engine-app.vercel.app/about)

## 关联工作

[**探索 ORQEVIA**](https://authority-engine-app.vercel.app/orqevia) · [**认识 Andrew**](https://authority-engine-app.vercel.app/about) · [**发起对话**](https://authority-engine-app.vercel.app/contact?source=living-worlds&intent=collaboration)

ORQEVIA 的公开演示将本项目连接到 Andrew 更广泛的工作。公开导航与咨询不会合并账户、数据或运行时权限。每个产品都拥有其源码与领域记录。当前运营需要其自身的部署与运行时证据；本 README 描述的是源码能力。

## 产品命题

一个持久的 AI 原生角色扮演宇宙：世界记得玩家做过什么，后果在战役状态中传播。

## 计划中的桌游模式

原创桌游冒险 **Ashen Gate — The Broken Seal** 正在分阶段开发。其首要目标是一个单人六区域棋盘，含十二张原创技能卡、三个任务目标、服务器校验回合与重载安全状态。现有叙事游戏与所有玩家数据保持独立。一个独立的**仅浏览器练习冒险**现支持移动、卡牌、日期变化、胜利/失败与重开。它使用相同的确定性情景规则，无需登录、网络操作、持久化或访问真实战役；**服务器权威的可存档桌游模式尚未公开可玩。** 练习操作引导候选版本使用相同确定性规则预览一次选定移动或卡牌，而不提交回合；它显示剩余行动点或确切的规则拒绝，并保持状态快照分离。源码变更需单独发布验证。

已实现的开发切片：服务器就绪的纯规则与原创情景内容（P1），随后是 [`/tabletop/`](tabletop/index.html) 处的只读响应式界面预览（P2）。其只读预览展示六个经规则验证的示例检查点、地图检视与卡牌描述。它不接受实时操作或保存数据。其独立的 [`/tabletop/practice`](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice) 路由是一次性纯客户端游戏，而非认证的 P4 发布。P3 增加**仅源码**认证操作编排、增量式会话/事件/私有状态迁移、原子修订校验保存与幂等重放回执。**P3 迁移与 Edge Function 尚未应用或部署。** P4A/B 增加使用相同规则与操作协议的**仅 localhost 可玩开发循环**：移动、出牌、日期转换、胜利/失败、幂等重试与重载恢复。这不对真实访客认证，也不使用托管 Postgres。P4C 增加**仅源码、预览门槛的暂存浏览器集成**：访客登录、专属桌游战役、所有者范围会话发现、认证请求与恢复。尚未委托独立暂存 Supabase 项目，因此真实访客游玩与发布门槛仍是未来工作。

架构与里程碑见 [Tabletop Mode 实现蓝图](docs/TABLETOP_IMPLEMENTATION_BLUEPRINT.md)，部署契约与剩余在线验收检查见 [P3 安全与暂存门槛](docs/TABLETOP_P3_SECURITY.md)。

本地运行隔离游戏见 [P4 localhost 试玩指南](docs/TABLETOP_LOCAL_PLAYTEST.md)。仅预览认证接线及其委托要求见 [P4C 暂存交接](docs/TABLETOP_P4C_STAGING_HANDOFF.md)。[P4D 一次性 PostgreSQL 门槛](docs/TABLETOP_P4D_POSTGRES_GATE.md) 为现有隔离 CI 恢复作业增加真实 SQL/RLS/并发提交与恢复断言；它不声称真实 Supabase Auth 或托管游玩。[P4E 隔离 Auth/Edge 门槛](docs/TABLETOP_P4E_AUTH_EDGE_GATE.md) 使用一次性本地 Supabase 栈来演练真实匿名 JWT、PostgREST 访问控制与 Deno 回合端点。[P4F 浏览器门槛](docs/TABLETOP_P4F_BROWSER_GATE.md) 在一次性仅 localhost 会话上增加真实桌面、390px 与 320px Chrome 游玩/重载/键盘/触摸测试；托管浏览器到 Edge 验收仍是分开的。[P4G 联合浏览器/Auth/Edge 门槛](docs/TABLETOP_P4G_BROWSER_AUTH_GATE.md) 在真实 Chrome 中经访客 GoTrue、PostgREST 与 Edge 操作驱动原始桌游界面进入全新一次性 SQL 数据库，然后重载服务器持久化状态。它不委托托管暂存或公开游玩。[P4H 私有暂存准备](docs/TABLETOP_P4H_PRIVATE_STAGING_PREP.md) 将暂存玩法锁定到一个显式受保护预览分支与一个新的独立 Supabase 项目引用，并附离线预检与托管验收清单。托管委托与功能启用保持关闭。

[11 月 29 日刷新与退役审计](docs/LIVING_WORLDS_REFRESH_AUDIT_20261129.md) 记录规范产品身份、已退役公开媒体、保留的兼容契约、在线安全顾问观察与剩余暂存决策。

## 架构

- GM 推理器：权威游戏机制与当前旁白端点的确定性规则叙述；该路径已禁用外部模型推理。
- 电影级体验：浏览器预制动画；历史供应商视频端点不再启动或轮询作业，仅提供经授权的历史元数据。
- 战役记忆：情节式、语义式、决策、任务与任务图谱。
- 活实体：玩家拥有的 PC、自主 NPC、派系与物品。
- Game Systems v2：多人角色/邀请、世界时钟、规则集、库存/装备、生命值与确定性战斗。
- 竞技 AI 原语：经验证的确定性 FSM、遥测、Elo/排名与风险库，以及数据库契约。可达成的比赛执行、匹配与异步评分/风险工作器尚未由本应用演示。
- 竞技集成契约：Living Characters 与 Game Master 必须处于任何未来权威竞技热路径之外。
- Stable Spine：Action Envelope → 分类 → 策略 → 执行 → 验证 → 审计。
- 策略状态：AUTO、BOUNDED_AUTO、GATED、PROHIBITED。
- 后果性外部操作保持门槛化。
- 专属 Supabase 项目，带战役隔离、RLS、服务器权威游戏操作与 JWT 强制的 Edge Functions。
- 临时公开访客预览使用 Supabase 匿名身份：无邮箱/密码登录，同时每个访客由 `auth.uid()` 所有权与成员资格策略隔离。

## 基础设施

专属 Supabase 项目：`vtrfgckzpjgtmqsnumur`（新加坡）。

生产网络应用：`living-worlds-andrew-lam-singapore.vercel.app`。
生产部署源码：`main`。

仓库有意不包含任何服务角色密钥或私有密钥。

## 当前发布

**Game Systems v2 —— 临时公开访客预览。** 访客以隔离的匿名身份进入，无需邮箱/密码登录即可创建私有战役。访客连续性绑定于浏览器；清除浏览器存储或更换设备可能失去访问。临时模式有意产生 Supabase 匿名访问顾问警告，同时所有权与战役成员资格谓词保持强制执行。

**生产基线已于 2026 年 11 月 29 日验证：** 规范 Vercel 生产部署与 `GET /`、`/tabletop/` 及 `/api/health` 在 `main` `ceb6696` 返回健康 HTTP 响应。叙事访客预览在线；现有 `/tabletop/` 路由仍仅检视。独立练习路由不是托管存档会话。在线数据库仍缺桌游会话表与 `tabletop-action` Edge Function。[生产部署记录与下一发布门槛](docs/PRODUCTION_DEPLOYMENT_STATUS_20261129.md) 将这些观测事实与剩余托管暂存及生产验收要求区分开。


## 状态与证据

> 当前 ORQEVIA 源码：[ORQEVIA-CURRENT-STATE.md](https://github.com/AndrewLamSingapore/orqevia/blob/main/ORQEVIA-CURRENT-STATE.md)，经作品集指针 [STATUS.md](https://github.com/AndrewLamSingapore/orqevia/blob/main/STATUS.md) 到达。每个产品都拥有其源码、配置、契约与领域记录。[运营清单](https://github.com/AndrewLamSingapore/orqevia/blob/main/governance/operational-manifest.json) 是带日期的历史参考。源码、CI、部署与运行时验收是分开的证据。

[ORQEVIA 技术接口退役登记册](docs/ORQEVIA_LEGACY_CONTRACT_RETIREMENT.md) 标识已弃用的线上别名、规范 portfolio-contract 3.0.0 消费方 pin，以及在任何在线 SQL 或凭证退役前所需的阶段性检查。


## 可复现验证与剩余门槛

角色智能的开放验收事项见 [Issue #92](https://github.com/AndrewLamSingapore/living-worlds/issues/92)。[验收登记](docs/WORLD_INTELLIGENCE_COMMISSIONING.md)记录已合并候选版本的证据与剩余端到端门槛；[原始验收记录](docs/WORLD_INTELLIGENCE_QUALIFICATION_20261209.md)保留带日期的审计基线。合成测试不代表托管 NPC 集成或自主执行已通过。

`npm ci && npm test` 验证本地候选。`npm run test:schema-recovery` 在一次离线容器中验证真实 PostgreSQL/pgvector 回放、隔离与转储/恢复；固定镜像与历史迁移冲突见 [DATABASE_RECOVERY.md](docs/DATABASE_RECOVERY.md)。它不部署服务或修复生产迁移历史。

[10 月 21 日工程审计](docs/SOVEREIGNTY_AUDIT_20261021.md) 将本产品归类为 **部分完成（PARTIALLY COMPLETE）**。候选凭证、模式恢复与可选转发修复通过本地测试。实际已部署的访客玩法、生产恢复与竞技集成仍是未通过的独立门槛。生产健康端点仅检查配置。

独立空数据库委托使用 [FRESH_INSTALL.md](docs/FRESH_INSTALL.md) 中的确定性分阶段 CLI 路径。现有安装保留其原始账本；无需生产重置或历史重写。

## 宣传视觉

仓库宣传创意，通过有界的 Higgsfield 活动生成（批次 2026-10-22，零重试，低于 US$0.03 上限）：

![Living Worlds 宣传视觉](docs/ads/ad-1600x900.png)

## 电影级体验标准

[共享 Authority 电影级设计标准](https://github.com/AndrewLamSingapore/authority-engine/blob/main/docs/CINEMATIC-STANDARD.md) · [电影级展示源码](https://github.com/AndrewLamSingapore/authority-engine/blob/main/src/pages/CinematicShowcase.jsx)。

三个插图开场世界与裁剪角色肖像为参考实现：[插画](assets/worlds)、[角色身份映射](experience.js)、[电影级序列](cinematics.js) 与[氛围样式](atmosphere.css)。[8 月 31 日角色发布](https://github.com/AndrewLamSingapore/living-worlds/pull/11) 先于 10 月 22 日的 Higgsfield 广告插画。当前浏览器驱动的 7.6 秒序列使用备好的图像与确定性动画；供应商视频生成已退役，历史元数据独立于该序列。叙事与游戏状态权限独立于视觉效果。

<!-- portfolio-cinematic-alignment-20261202 -->
## 更广阔的旅程 —— 从经验到可能

交互式叙事与仅浏览器桌游练习，可存档桌游发布门槛予以保留。这是 Andrew Lam 更广泛工作中的一章，连接运营经验、应用 AI、科学好奇心与持续的云工程学习。

[关注电影级旅程](https://authority-engine-app.vercel.app/cinematic) · [查看运营证据](https://authority-engine-app.vercel.app/evidence) · [浏览完整 GitHub 作品集](https://github.com/AndrewLamSingapore) · [在领英上联系](https://www.linkedin.com/in/lam-teck-sing-andrew-79886719/)

Sky Tablet 的 Project Genesis 与 Authority Engine 更新后的电影级旅程已在源码中合并；部署与独立验收仍是分开的。每个产品都保留其源码、数据、运行时与发布关卡的所有权。这一叙事对齐并不暗示任何新的私有集成、商业可用性或已验证成果。
<!-- /portfolio-cinematic-alignment-20261202 -->

## 中文桌游练习 · Chinese practice adventure

独立的 `tabletop/practice-zh.html` 候选以简体中文呈现原始六区域、五种卡牌类型、目标与已提交规则。默认为临时模式；`?save=local` 显式选择与英文练习相同的有界设备日志。无网络推理或托管战役访问。已添加自动化术语/规则测试；新棋盘仍需实际浏览器、键盘、屏幕阅读器与物理设备验收。不请求生产部署。

## 独立 Python 练习回放 / 独立 Python 桌游回放

独立脚本从 stdin 接受确切的版本 1 设备练习操作日志，回放原始策划种子 17，并返回包含全部派生状态与操作的 JSON。它不信任导入的快照、不更改浏览器存档、不连接托管战役、也不写文件。使用 Python 3.10+，无需依赖：

```sh
python -I -S scripts/portable-tabletop.py < practice-journal.json
node --test tests/portable-tabletop.test.mjs
```

日志形如 `{"version":1,"actions":[{"type":"MOVE","destination":"lantern-market"}]}`。无需凭证或私有记录。跨运行时测试将全部状态字段、历史、洗牌顺序、胜利、失败、重开与无效日志同所属 JS 引擎比较。Node 仅用于对等测试。这是一个独立回放工具，而非新的规则权威或交互式 Python 游戏。可移植读取器有意拒绝重复 JSON 键并施加 UTF-8 字节上限；它可能拒绝浏览器容忍的格式错误输入。不暗示任何物理设备或在线战役资质。

中文：独立回放本地练习行动记录，保留原版规则、随机种子及胜负判断。不联网、不调用模型、不修改存档。不是多人战役服务。