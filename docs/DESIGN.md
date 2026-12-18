# 主备配置对照系统 · 设计说明（Design Notes）

> 令牌真源：`src/renderer/styles/tokens.css`
> 硬约束：`uis/UI_BASELINE.md`
> 初稿来源：`python3 cf_ui_ref.py --design-system -p "主备配置对照系统" --query "desktop ops console dense comparison table dual site diff" --stack electron --out .`（生成于 round 根 `design-system/default/` 与 round 根 `docs/DESIGN.md`，作为**初稿留档**，不发布）

本文件说明**初稿哪一 项被改写、为什么改、依据在哪**，以及令牌自检结果。界面任务（id 3 骨架、id 51 打磨）只允许 `var(--…)` 取值，不得另起色值。

---

## 一、三条不可谈判的落地方式

| 基线条款 | 本项目的落地 |
|---|---|
| 令牌先行 | 全部色值 / 字号 / 间距 / 圆角 / 阴影 / 时长收敛到 `tokens.css`（123 条自定义属性）。组件层只写 `var(--…)` |
| 一屏一个主角 | 主屏主角 = **差异清单表格**。批次状态条、依据行抽屉、影响面聚合均为配角；每屏只允许一个 primary 按钮（提交整改单） |
| 七态齐备 | 焦点环与 `tabular-nums` 已在令牌层的基线块里就位；七态的具体样式由 id 3 骨架任务落地，不在令牌层重复实现 |

---

## 二、初稿 → 落地 逐项改写

| 项 | 初稿（cf_ui_ref.py 生成） | 落地值 | 改写理由与依据 |
|---|---|---|---|
| 主色 | `#059669`（emerald） | `#0f6e6e`（机构深青） | 基线 §四「主色：一个。默认取机构识别色（多数医院是深青或深蓝）」。初稿是通用分类色，无医院语境 |
| 主色大面积底 | `--color-background: #ECFDF5`（淡绿整页底） | `--color-bg-page: #f7f8f8`（中性灰） | 基线 §四「不要给主色配大面积背景」。初稿把主色同时当页面底与 success 用，主色与语义色不分 |
| 前景色 | `#064E3B`（墨绿） | `#1a1f24` / `#5b6670` / `#98a2ac` 三级 | 基线 §四中性层四角色：主文字 `#1A1F24`（不用纯黑）、次要 `#5B6670`、占位 `#98A2AC`；「正文 4.5:1」。初稿只有 2 级文字层级，本产品有 4 级（标题 / 区块标题 / 正文 / 辅助） |
| 边框 | `#A7F3D0`（绿） | `#e3e7ea` hairline + `#cfd6da` 强边框 | 基线 §四「分隔线 1px」+ §五「靠 hairline 与轻微阴影区分层，不靠大色块」 |
| 语义色 | 仅 `#DC2626` 一个 destructive，主色兼当 success | 四色独立：`success #2e7d32` / `warning #b26a00` / `danger #c62828` / `info #1565c0` | 基线 §四「语义四色（状态专用，不得挪用为装饰）」+「超过 5 个语义色」为上限。本产品状态多（一致 / 漏同步 / 故意不同 / 待确认 / 取数失败），四色必须各自独立 |
| 字体 | `Outfit` + `Work Sans`，`@import` Google Fonts | 中文系统字体栈 `-apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Source Han Sans SC", "Microsoft YaHei", system-ui` | 基线 §二「不引入需要联网加载的中文字体（院内网通常出不去）」。且 Outfit / Work Sans 无中文字形，中文会随机落到 fallback，逐行字重不统一 |
| 字号 | 无阶梯（初稿只给字体族） | `--text-2xs` 0.6875rem 起、基数 0.875rem（14px）、到 `--text-3xl` 2rem | 基线 §二字号阶梯，基数 14 不是 16；且「Web 端用 px 写 font-size，必须用 rem」→ 全部 rem |
| 间距 | `--space-xs` 4 / `sm` 8 / `md` 16 / `lg` 24 / `xl` 32 / `2xl` 48 / `3xl` 64（7 档，跳档不均） | `--space-1` 4 → `--space-10` 40（8 档，4 基数 8 主格） | 基线 §三 8 档栅格。初稿 48 / 64 两档超出基线（页面最大宽 1280 内用不到），且 4→8→16 跳了 12，栅格不闭合 |
| 圆角 | 无 | `--radius-sm` 4 / `md` 6 / `lg` 8 / `xl` 12 / `dot` 50% | 基线 §五「按钮圆角 6px」。6px 是按钮基准，故 md=6、控件以下用 4、卡片 8、浮层 12 |
| 阴影 | 无 | `--shadow-card` / `--shadow-raised` / `--shadow-overlay` 三级 | 基线 §五「卡片 / 浮层 / 模态三级」；基线 §四「靠 hairline 与轻微阴影区分层」 |
| 动效 | 无 | `--dur-1` 120 / `--dur-2` 180 / `--dur-3` 240 / `--dur-4` 320ms + 三条缓动 | 基线 §六四档时长与缓动取值（入场 `cubic-bezier(.2,.8,.2,1)`、出场 `cubic-bezier(.4,0,1,1)`、位移 `ease-in-out`） |
| 深色模式 | 无 | `@media (prefers-color-scheme: dark)` **独立令牌组** | 基线 §四「深色模式靠反相实现，必须走独立令牌」。本轮直接落独立色值，不做反相 |
| 焦点环 | 无 | `--color-ring` + `--ring-width` 0.125rem + `--ring-offset` 0.125rem，基线块内置 `:focus-visible` | 基线 §五「`outline: 2px solid var(--color-ring); outline-offset: 2px`，不准 outline:none 了事」 |
| 数字对齐 | 无 | 基线块内置 `.numeric { font-variant-numeric: tabular-nums }` | 基线 §二「所有表格数值列必须 tabular-nums」。本产品表格里全是条数 / 行号 / 版本号，不加会跳字 |
| 动效降级 | 无 | `@media (prefers-reduced-motion: reduce)` 把四档时长归零 | 基线 §六「必须有降级块」 |

---

## 三、色彩层与对比度实测

对比度按 WCAG 2.x 相对亮度公式实测（`#RRGGBB` → sRGB 线性化 → L → `(L1+0.05)/(L2+0.05)`），非估算。

### 3.1 浅色模式

| 用途 | 前景 | 背景 | 实测 | 判定 |
|---|---|---|---|---|
| 主按钮文字 | `#ffffff` | `#0f6e6e` | **6.04:1** | 正文达标（≥4.5） |
| 主色文字（选中态 / 链接） | `#0f6e6e` | `#ffffff` | **6.04:1** | 达标 |
| 主色焦点环 vs 页面底 | `#0f6e6e` | `#f7f8f8` | **5.68:1** | 非文本 ≥3:1 达标 |
| 正文 | `#1a1f24` | `#ffffff` | **16.60:1** | 达标 |
| 次要文字（时间 / 来源） | `#5b6670` | `#ffffff` | **5.87:1** | 达标 |
| 占位文字 / 禁用态 | `#98a2ac` | `#ffffff` | 2.59:1 | 仅用于 placeholder 与禁用态，**不作正文** |
| success | `#2e7d32` | `#ffffff` | **5.13:1** | 达标 |
| warning | `#b26a00` | `#ffffff` | 4.24:1 | **低于 4.5**，见 3.3 |
| warning-ink（小字用） | `#8a4f00` | `#ffffff` | **6.56:1** | 达标 |
| danger | `#c62828` | `#ffffff` | **5.62:1** | 达标 |
| info | `#1565c0` | `#ffffff` | **5.75:1** | 达标 |

### 3.2 深色模式（独立令牌，不反相）

| 用途 | 前景 | 背景 | 实测 | 判定 |
|---|---|---|---|---|
| 正文 | `#e6ecef` | `#0f1417` | **15.55:1** | 达标 |
| 次要文字 | `#a3b0b8` | `#0f1417` | **8.35:1** | 达标 |
| 主色文字 | `#35a3a3` | `#0f1417` | **6.11:1** | 达标 |
| 主按钮填充 vs 卡片底 | `#35a3a3` | `#161c20` | **5.67:1** | 非文本 ≥3:1 达标 |
| success | `#52b788` | `#0f1417` | **7.49:1** | 达标 |
| warning | `#e0a33e` | `#0f1417` | **8.37:1** | 达标 |
| danger | `#f0776b` | `#0f1417` | **6.67:1** | 达标 |
| info | `#6ba6f0` | `#0f1417` | **7.36:1** | 达标 |

**为什么浅色主色不能直接进深色模式**：浅色 `#0f6e6e` 对深色卡片底 `#161c20` 只有 **2.85:1**，低于非文本对比 3:1（WCAG 1.4.11）。深色模式改用 `#35a3a3`，并把深色下的主按钮文字反转为深色（`--color-on-primary: #0f1417`），保证 6.11:1。

### 3.3 语义四色「基色 / ink」双值

四个语义色各有 `-ink`（更深的文字用色）与 `-surface`（浅底用色）两个派生值。原因是 **`#b26a00` 在白底只有 4.24:1**，小于字号的正文门槛 4.5:1。

规则：**填充 / 边框 / 图标用基色，正文小字用 ink，浅底用 surface**。四个语义色同时出现时各自独立，不挪用为装饰色（基线 §四）。

### 3.4 不靠颜色单独承载含义

基线 §四 WCAG 1.4.1：色盲用户看不出红绿差别。状态标签一律「颜色 + 图标 + 文字」三重编码，图标用 Lucide 内联 SVG，**禁止 emoji 当图标**。该纪律由 id 3 骨架任务落实。

---

## 四、字体与排版

| 令牌 | 值 | 用途 |
|---|---|---|
| `--font-sans` | 中文系统栈（PingFang SC / 微软雅黑 / 思源） | 界面正文、表头、按钮 |
| `--font-mono` | `ui-monospace, "SF Mono", Menlo, Consolas` | **依据行号、原文片段、批次号、diff_id** —— 本产品的证据片段必须等宽，行号才能对齐 |

- 字号阶梯：`--text-2xs` 0.6875rem / `--text-xs` 0.75rem / `--text-sm` 0.8125rem / `--text-base` 0.875rem / `--text-lg` 1rem / `--text-xl` 1.25rem / `--text-2xl` 1.625rem / `--text-3xl` 2rem
- 行高：标题 1.25（`--leading-tight`）、正文 1.5（`--leading-normal`）、表格 1.35（`--leading-table`）、数字卡片 1.1（`--leading-figure`）
- 字重只用 400 / 500 / 600（中文 700 以上会糊）
- 全部 `font-size` 用 rem，不用 px（基线 §二 + `cf_ui_ref.py --audit` 的 `PX_FONT_SIZE` 检查）

---

## 五、间距、栅格与数据密度

| 令牌 | 值 | 用途 |
|---|---|---|
| `--space-1` … `--space-10` | 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40px | 4 基数，8 主格 |
| `--layout-sidebar-width` | 15rem（240px） | 左侧栏固定宽 |
| `--layout-content-max` | 80rem（1280px） | 内容区最大宽，居中 |
| `--layout-gutter` | 1.5rem（24px） | 页面左右留白 |
| `--row-height-compact` | 2rem（32px） | 紧凑行 |
| `--row-height-standard` | 2.25rem（36px） | 标准行 |
| `--row-height-clickable` | 2.75rem（44px） | 可点击行 |
| `--row-height-header` | 2.5rem（40px） | 表头（粘性） |

密度取向：视觉北极星是「像 Stripe Dashboard 的数据密度」——标准行高取 36px 而不是 44px，靠 1px hairline 与行悬停分层，而不是靠大行高与重阴影。依据行抽屉里的原文片段用 `--row-height-compact` 与等宽字体。

---

## 六、动效

| 令牌 | 值 | 用途 |
|---|---|---|
| `--dur-1` | 120ms | 按钮按下、开关、勾选 |
| `--dur-2` | 180ms | 悬停、展开、tooltip |
| `--dur-3` | 240ms | 面板、抽屉、弹窗 |
| `--dur-4` | 320ms | 路由切换、视图过渡 |

缓动：`--ease-enter` `cubic-bezier(0.2,0.8,0.2,1)`、`--ease-exit` `cubic-bezier(0.4,0,1,1)`、`--ease-move` `ease-in-out`。
位移幅度上限 24px，只动 `transform` 与 `opacity`。
降级：`@media (prefers-reduced-motion: reduce)` 内四档时长全部归零，只保留透明度变化。

**本产品的动效只有三处**（基线「动效不超过三处」）：① 按钮按下 `translateY(1px)` + 阴影收紧；② 依据行抽屉进出 240ms；③ 路由 / 批次视图切换 320ms。其余保持静态。

---

## 七、令牌自检（grep 实跑结果）

命令（在 `main-standby-parity/` 下执行）：

```bash
T=src/renderer/styles/tokens.css
strip() { perl -0777 -pe 's{/\*.*?\*/}{}gs' "$T"; }

# [1] 裸色值：非 --x: 声明行、非 rgba 的 hex
strip | grep -E '#[0-9a-fA-F]{3,8}' | grep -vcE '^\s*--[a-z0-9-]+\s*:'
# [2] 裸字号
strip | grep -cE 'font-size\s*:\s*[0-9.]+px'
# [3] 除 1px 外的 px 裸值
strip | grep -oE '[0-9.]+px' | grep -v '^1px$' | wc -l
# [4] 必备关键词
grep -c 'focus-visible' "$T"; grep -c 'prefers-reduced-motion' "$T"; grep -c 'tabular-nums' "$T"
```

实测输出：

| 检查项 | 结果 | 判定 |
|---|---|---|
| 裸色值（剥注释后，非令牌声明行） | **0** | 通过 |
| 裸字号 `font-size: Npx` | **0** | 通过 |
| 除 `1px` 外的 px 裸值 | **0**（长度一律 rem） | 通过 |
| `rgba(` 出现次数 | 6（全部在 `--shadow-*` 令牌值内） | 通过 |
| `:focus-visible` | 1 处（基线块） | 通过 |
| `prefers-reduced-motion` | 1 处（降级块） | 通过 |
| `tabular-nums` | 1 处（基线块） | 通过 |
| `prefers-color-scheme` | 1 处（深色独立令牌） | 通过 |
| 自定义属性声明行数 | **123**（去重后 **86** 个令牌名；浅色 60 / 深色 37 条覆盖） | — |
| 令牌族分布 | 颜色 60 / 字号 8 / 间距 8 / 时长 8 / 圆角 5 / 阴影 6，其余为字重、行高、布局、层级 | — |
| 文件规模 | 222 行 / 8736 字符 | — |

内部一致性校验（脚本化）：

| 检查项 | 结果 |
|---|---|
| 花括号平衡 | OK（`{` 与 `}` 数量相等） |
| `var(--…)` 引用是否全部有定义 | **未定义引用 0 条** |
| 深色块是否覆盖全部 `--color-*` | **无遗漏**（深色块 37 条令牌） |
| 机检 `python3 cf_ui_ref.py --audit main-standby-parity` | id 2 当时为 **1 error / 0 warn**（唯一 error `NO_VISUAL_EVIDENCE`）；id 3 落地 7 张实拍截图后复测为 **全部通过（0 error / 0 warn）**；`NO_FOCUS_STYLE` / `NO_REDUCED_MOTION` / `PX_FONT_SIZE` / `BARE_HEX` / `EMOJI_ICON` 全程未触发 |

机检（Task 51 收尾时须 0 error）：

```bash
python3 cf_ui_ref.py --audit .
```

> 说明：`--audit` 当前 **0 error**（id 3 起）。`NO_VISUAL_EVIDENCE` 已由 `docs/screenshots/` 下的实拍截图消解；令牌层含基线块，焦点态 / 降级 / rem 字号三项检查不会触发。id 55 采集接入真实数据后的界面截图时，需保持 ≥2 张真实截图不被误删。

---

## 八、界面任务怎么用（给 id 3 / id 51）

- **id 3 视觉骨架**：只写 `var(--…)`；灰度容器用 `--color-bg-card` + `--color-border` + `--shadow-card`；七态分别用 `--color-primary`（按下 `--color-primary-active`）、`--color-text-placeholder`（禁用）、`--color-bg-inset`（加载骨架）、`--color-text-secondary`（空态 / 错态文案）。表格数值列挂 `.numeric`。
- **id 51 打磨**：不加新令牌；要新色先回本文件补理由。`cf_ui_ref.py --audit .` 必须 0 error。
- **状态三编码**：任何状态标签必须「颜色 + Lucide SVG 图标 + 文字」三重编码，不靠颜色单独承载含义。
- **emoji**：全渲染层 emoji 出现次数必须为 0（机检 `EMOJI_ICON` 阈值 3 处即 error）。

---

## 九、id 3 视觉骨架落地后的补充说明（2026-11-22）

### 9.1 骨架文件布局

```
src/renderer/
├── index.html              # 挂载点 #root + main.tsx
├── main.tsx                # 先 import 令牌层，再挂组件（令牌缺失会掉回浏览器默认样式）
├── app.tsx                 # 画面路由：/ 工作台、/?view=gallery 状态样例页、/?state=loading|empty|error
├── views/workbench.tsx     # 页头 + 批次状态条 + 差异清单 + 依据行抽屉
├── views/stateGallery.tsx  # 七态并排的样例页
├── components/             # batchBar / diffTable / basisDrawer / states / icons
├── data/skeletonFixtures.ts# 占位数据，不 import src/core/*
├── styles/tokens.css       # 令牌真源（id 2 产出，本任务只补了 4 条）
└── styles/app.css          # 组件样式，全部 var(--…)
```

构建：`npm run build:renderer`（Vite + `@preact/preset-vite`，产物在 `dist/renderer/`，`base: './'` 便于 Electron 以 `file://` 加载）。
类型：`src/renderer/tsconfig.json` 单独一套（DOM lib + `jsxImportSource: preact`），根 tsconfig 用 `exclude: ["src/renderer"]` 隔开，Node 侧代码不引入 DOM 类型。

### 9.2 本任务新增的 4 条令牌

| 令牌 | 取值 | 为什么需要 |
|------|------|-----------|
| `--border-width-accent` | `0.1875rem` | 差异行左侧 3px 语义色条。用 `border-left` 而不是 `box-shadow: inset` —— 表格单元格里 inset 阴影在部分渲染器上不显示（实拍验证过） |
| `--layout-drawer-width` | `26rem` | 依据行抽屉宽度（416px）；窄屏下抽屉改为覆盖式浮层 |
| `--skeleton-bar-width-xs/sm/md/lg` | `4rem / 6rem / 9rem / 14rem` | 加载骨架占位宽度，避免在 JSX 里写内联 `style="width:…"` 裸值 |
| `--progress`（运行期注入） | 百分比 | 进度条宽度是运行期数据不是设计令牌；组件写 `style="--progress:58%"`，取值仍由 CSS `width: var(--progress, 0%)` 接管 |

### 9.3 「强制态」机制：七态怎么一次截全

悬停 / 按下 / 焦点三态靠真人操作很难一次截全，骨架用 `data-state` 强制态出口：

```css
.btn:hover, .btn[data-state="hover"] { … }   /* 悬停 */
.btn:active, .btn[data-state="active"] { … } /* 按下：位移 1px */
```

焦点态例外 —— `:focus-visible` 不可编程触发，故在 `tokens.css` 基线块里让 `[data-state="focus"]` 与 `:focus-visible` 共用同一条规则：

```css
:focus-visible, [data-state="focus"] { outline: var(--ring-width) solid var(--color-ring); … }
```

状态样例页（`/?view=gallery`）把七态并排摆出来。骨架阶段的历史截图已由真实数据截图替换，正式证据见 `docs/screenshots/runtime-*.png`。

### 9.4 骨架阶段的自检结果

| 检查 | 命令 | 结果 |
|------|------|------|
| 裸色值（令牌文件之外） | `grep -rnE '#[0-9a-fA-F]{6}' src/renderer --include='*.tsx' --include='*.css' \| grep -v tokens.css` | **0** |
| 裸字号 | `grep -rnE 'font-size\s*:\s*[0-9.]+px' src/renderer` | **0** |
| 裸 px（`app.css`） | `grep -oE '[0-9.]+px' src/renderer/styles/app.css` | 仅 `1px`（允许）与 `1280px` / `768px`（视口断点，非设计令牌） |
| emoji | 扫描 `U+1F300–U+1FAFF` 等区段 | **0** |
| 焦点态 / 降级 / 数字对齐 | `focus-visible`、`prefers-reduced-motion`、`tabular-nums` | 全部命中 |
| 界面机检 | `python3 cf_ui_ref.py --audit main-standby-parity` | **全部通过（0 error / 0 warn）**，视觉证据已由收尾阶段 `runtime-*.png` 真实数据截图消解 |

### 9.5 截图是怎么拍出来的（可复跑）

`scripts/shoot-skeleton.sh`：构建渲染层 → 起 `vite preview` → 用本机 Chrome 无头模式逐张截图 → 关服务。骨架阶段产物命名为 `skeleton-*.png`，收尾后由真实 payload 注入采集的 `runtime-*.png` 取代，后者才是随仓库发布的实测证据。

三个坑，都是实拍时才发现的：

| 坑 | 现象 | 处理 |
|---|---|---|
| 无头 Chrome 的 `prefers-color-scheme` **默认是 dark** | 浅色截图全变深色 | 显式传 `--blink-settings=preferredColorScheme=1`（浅）/ `=0`（深） |
| Chrome 会把新命令转发给**已在运行的实例** | 一张深色截图把后面 7 张全污染成深色 | 每张截图用独立的 `--user-data-dir`（临时目录，拍完删） |
| 截图抓到的是**入场动效第一帧** | 抽屉半透明、文字发灰，像坏掉了 | 传 `--virtual-time-budget=3000` 让 240ms 滑入动画跑完再截 |

`?drawer=main` 是本任务为截图联调加的画面出口（默认展开依据行抽屉并聚焦主站侧）—— 抽屉是产品最关键的一下，必须能单独留证。

### 9.6 窄屏（≤768）的列优先级

768 宽度下九列排不下，**收起影响面 / 依据 / 复拍次数三列**（这三列都能从依据行抽屉与导出件里取到），同时收窄单元格内边距与差异项列宽。该结论来自骨架阶段历史实拍；正式发布证据以 `runtime-*.png` 为准。

> >200 行的分页 / 虚拟滚动仍是 id 12 的活，骨架只证明「不塌」。

### 9.7 骨架与最终成品的差距（留给 id 12 / id 51 / id 55）

- 骨架里所有差异条目是 `data/skeletonFixtures.ts` 的占位样例（`.example` 域名 + 占位批次号），**不是**真实导出件的渲染结果。
- 抽屉里的差异高亮用「逐段文本比对」定位，id 16 会换成「内容指纹 + 上下文哈希」的行号漂移校正。
- 行数少，尚未验证 >200 行的分页 / 虚拟滚动（id 12 负责）。
- 提交预览、托盘气泡、回执展示均未接（id 52 负责）。
- 收尾任务会用接入真实数据后的界面**替换**这批骨架截图，README 的「概念 / 实测对照」已写明这一条。

