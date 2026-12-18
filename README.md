# 主备配置对照系统

> 信息科运维岗把主站与灾备站两份配置导出放进投递目录，系统列出带**两侧原文行号**的口径差异清单，逐条确认归类后提交院内工单系统生成整改单并拿回执号。

主站和灾备站是两套独立部署的系统，配置各管各的。切换演练当天，两个人摊开两份 Excel 逐行人工核，一轮全量对拍按现场量级是两人六小时，还常常第二天才发现漏掉一条。本产品把这件事变成每日凌晨自动跑批：几分钟跑完全部对拍项，每条差异都带主站和灾备站各自的**原文行**与**行号**，点开就能翻到原始片段，人只负责归类和点提交。

## 适用场景 / 目标岗位

| 岗位 | 什么时候用 | 得到什么 |
|---|---|---|
| 信息科运维岗 | 每天凌晨跑批后看一眼主备口径有没有漂 | 带两侧原文行号的差异清单，逐条可点回原始行 |
| 信息科运维岗 | 切换演练前加跑一次全量对拍 | 带批次号与规则集版本的就绪度结论，不靠口头保证 |
| 医保办结算专员 | 收到涉及医保结算口径的差异条目 | 两侧原始取值与依据行，用来判断该按哪边改 |
| 集成商工程师 | 厂商改完配置后确认主备是否同步 | 只看自己系统相关的差异，其余不打扰 |
| 科主任 / 演练评审组 | 评审会上要证据 | 批次号、规则集版本、销号状态齐全的可回溯材料 |

## 能力要点

- **差异带出处**：每条差异写明主站第几行、灾备站第几行，值对不上时直接翻原始片段。
- **一侧缺失也报出来**：主站有、灾备站没有，或反过来，单列一条差异等人工看，不静默跳过。
- **凭据只留指纹**：口令、密钥在比对时只留 sha256 指纹，明文不进清单、不进导出件、不进工单。
- **凭据共用会被揪出来**：两侧服务账号指纹相同，说明整份配置被搬过去了，单列成一类高风险差异。
- **导出件再脏也读得进**：多级合并表头、缺列脏行、GBK 与 GB18030 生僻字混编都能处理；读不出的明确报读不出。
- **归类留给人**：程序只负责找出对不上的项并摆上依据，漏同步、故意不同、待确认由人点确认。
- **失败不判差异**：来源不可用时标为未覆盖，该来源既不判一致也不判差异，更不生成整改单。

## 快速开始

### 依赖

- Node.js 22 或更高版本，使用内置 `node:sqlite` 与 TypeScript 类型擦除。
- 无需外部数据库、无需联网服务：对拍与跑批全部在本地完成。
- Electron 为可选运行时依赖，托盘常驻需要部署机安装；未安装时主进程明确报错退出，不静默降级成窗口模式。

### 安装
```bash
cd main-standby-parity
npm install
cp .env.example .env
```

`.env` 已被 `.gitignore` 排除，凭据只从环境变量注入，不写进代码和产物。

### 配置

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `DR_DB_HOST` / `DR_DB_USER` / `DR_DB_PASSWORD` | 无 | 配置库只读视图连接，账号必须无写权限 |
| `DR_DB_SITE` | `main` | 连接对应站点，`main` 或 `standby` |
| `DR_INBOX_DIR` | `./dr-inbox` | 文件投递根目录，结构为 `<站点>/<YYYY-MM-DD>/<导出件>` |
| `VENDOR_CONSOLE_BASE_URL` / `VENDOR_CONSOLE_TOKEN` | 无 | 厂商配置台接口与令牌 |
| `MODEL_BASE_URL` / `MODEL_API_KEY` / `MODEL_NAME` | 无 | OpenAI-compatible 模型端点配置 |
| `MODEL_TIMEOUT_MS` / `MODEL_MAX_RETRIES` | `20000` / `2` | 调用超时与最大重试次数，4xx 不重试 |
| `ITSM_BASE_URL` / `ITSM_TOKEN` | 无 | 院内工单系统与令牌 |
| `MSP_STATE_DIR` | `~/.msp` | 本地状态库目录，落 `state.db` |

非敏感调度参数见 `config/local.example.json`：每日跑批时刻、投递目录、来源开关、批处理大小、并发数。

### 构建与验证
```bash
npm run typecheck
npm test
npm run build:renderer
npm run benchmark
```

本项目直接跑 TypeScript 源码，不需要先编译后端。渲染层由 Vite 产出到 `dist/renderer/`，Electron 主进程以 `file://` 加载。

## 命令速查
```bash
# 读两侧导出件 → 对拍 → 落差异清单（slice 是 replay 的薄封装，不是第二套逻辑）
npm run slice -- --main tests/fixtures/export-main.xlsx --standby tests/fixtures/export-standby.xlsx

# 按批次号重放整批，或只回看某个对齐键
npm run replay -- --batch-ref B-20261215-17075176 --out-dir out
npm run replay -- --batch-ref B-20261215-17075176 --item 'INS-SETTLE::settle.endpoint'

# 逐项排障
npm run doctor

# 导出差异清单 / 整改单附件 / 复拍对比表
npm run export -- --batch-ref B-20261215-17075176 --kind all
npm run export -- --batch-ref B-20261215-17075176 --kind compare --previous B-20261214-001
```

## 命令 / API / 配置说明

### CLI 子命令

| 命令 | 用途 | 关键参数 |
|---|---|---|
| `npm run slice` | 兼容旧脚本的入口，内部转调 replay | `--main`、`--standby`、`--out`、`--batch-ref` |
| `npm run replay` | 按批号重放整批或指定对拍项 | `--batch-ref`、`--item`、`--out-dir`、`--db-path` |
| `npm run doctor` | 凭据位、投递目录、SQLite、模型端点逐项体检 | 无，失败项退出码为 1 |
| `npm run export` | 三类交付物导出 | `--batch-ref`、`--kind`、`--previous`、`--out-dir` |
| `npm run benchmark` | 金标准混淆矩阵与吞吐实测 | 无，门槛未达标退出码为 1 |
| `npm run fixtures` | 重新生成脱敏夹具 | 无，只造数据不产判定 |

所有 CLI 输出为结构化 JSON 行，`level` 为 `info` 或 `error`，`code` 为稳定错误码。退出码非 0 表示存在失败项。

### 出站接口

`POST {ITSM_BASE_URL}/api/v1/tickets` 是本产品唯一真实外发写路径。认证为 `Authorization: Bearer $ITSM_TOKEN`，幂等键为 `Idempotency-Key: sha256(batch_ref|diff_id)`。请求体字段固定为批次号、差异号、站点对、归类、依据行号、影响面、责任系统、建议动作。

提交前由统一闸门逐条检查已人工确认、依据非空、未销号。未通过项不进入 body。部分成功时失败条目的草稿保留，续提复用同一幂等键，不产生第二张单。

### 错误与降级

| 场景 | 表现 | 处理方式 |
|---|---|---|
| 导出件读不出工作表 | `[E_SLICE_FAILED] 导出件读不出工作表` | 检查文件是否损坏；换用文件投递形态 |
| 表头缺关键列 | 来源标 `unparseable`，列出缺哪几列 | 与厂商核对导出模板；该来源不参与对拍 |
| 表头叶标签重复 | `[warn] 表头叶标签重复`，以首个为准 | 警告不中断，批次摘要留痕 |
| 编码混编 | 按 utf-8、gbk、gb18030 逐级回退 | 实际编码写进来源覆盖度 |
| 凭据类条目 | 清单里只出现 `sha256:` 指纹 | 明文从不落产物，指纹相同判高风险差异 |
| 单侧缺失 | `missing_on_main` 或 `missing_on_standby` | 单列一条差异，不当成一致 |
| 取值空 | `missing_value` | 标脏行待人工看，不按空值参与比对 |
| 模型不可达或 schema 失败 | 该项落 `needs_manual_alignment` | 既不判一致也不判差异，不写工单、不推进状态 |
| 工单提交超时 | 退避重试不超过 2 次，保留草稿 | 幂等键不变，重提复用既有回执 |
| 上一批未收口又到点 | `E_OVERLAP_RUN`，拒绝并发 | 不启动第二个 worker，日志留痕，界面可见失败批次 |
| Electron 未安装 | `E_ELECTRON_MISSING`，主进程退出 | 在部署机安装后启动；CLI 排障通道仍可用 |

## 对接现有系统

入站三种形态产出的内部结构完全一致，同一份样例走三路逐字段相等，差异只在 `source_ref` 与 `basis_line` 的来源指纹上。

| 形态 | 现场是什么 | 协议 | 凭据来源 |
|---|---|---|---|
| 配置库只读视图 | 院内配置库的只读视图 | 数据库只读查询 | `DR_DB_*` |
| 文件投递 | 厂商与业务系统每天导出的配置表 | xlsx / csv，GBK 与 GB18030 | 无 |
| 厂商配置台 | 厂商侧维护的配置查询接口 | `GET /api/v1/configs` | `VENDOR_CONSOLE_TOKEN` |

出站只有一条写路径，即院内工单系统。未人工确认的条目一律不进入提交体，这是产品唯一一次真正改变外部业务状态的地方。

### 差异类型对照

| 差异类型 | 含义 | 人工要判断什么 |
|---|---|---|
| `value_mismatch` | 同名配置项取值不一致 | 漏同步，还是两站点本就各自独立 |
| `version_mismatch` | 版本号不一致 | 哪一版是当期生效版本 |
| `missing_on_main` / `missing_on_standby` | 一侧没有这条配置 | 该补齐还是该下线 |
| `missing_value` | 取值为空的脏行 | 是漏填还是导出异常 |
| `credential_shared` | 两侧凭据指纹相同 | 口令是否被整份配置搬到了灾备站 |
| `ambiguous_key` | 同键多候选 | 人工重锚，程序拒绝自动配对 |

## 典型场景

### 场景 1：每日跑批后看一眼

值班机器到点自动触发一次全量对拍，长任务在 worker 线程执行，界面期间仍可翻看上一批清单。早上打开窗口，差异清单按对齐键排好，每行左侧挂着主站原文行与灾备站原文行两个角标。点角标看带行号的原始片段，确实对不上的逐条点确认并选归类。

### 场景 2：切换演练前加跑一次全量

演练前一天加跑全量对拍，拿到的不是口头保证而是带批次号的对拍结论。有取数失败的来源时，结论写存在未覆盖来源并把失败来源列出来，不写就绪。结论连同规则集版本一起进评审材料，事后能追回当时按哪一版口径判的。

### 场景 3：医保办结算专员确认口径类条目

运维岗把涉及医保结算口径的差异转给医保办，条目自带两侧原始取值与依据行。专员判断是漏同步还是故意不同，归类结果回写台账，下一批同类条目优先命中已确认结论。

### 场景 4：无人值守排障

值夜班的机器跑批异常时，先跑 `doctor` 看凭据位、投递目录、SQLite 与模型端点，再按批号 `replay` 复现同一批 diff_id，最后 `export` 出整改单附件交给厂商。三条通道与窗口共用同一套 core 模块，不会出现两个结论互相打架。

## 输出样例

### 差异清单

真实产物见 `docs/examples/diffs-sample.csv`，每行一条差异，两侧依据行号各自成列：

```csv
diff_id,batch_ref,site_pair,align_key,diff_type,left_value,right_value,left_basis_line,right_basis_line,rule_id
D-e9129e871664,B-20261215-17075176,main↔standby,EMR-DOC::archive.retention.years,value_mismatch,15,30,11,12,R0-VALUE
D-804a18ab739b,B-20261215-17075176,main↔standby,HIS-CORE::emergency.mode,missing_on_main,,standby_only,,10,R0-MISSING
```

### 终端回显

```text
{"level":"info","code":"I_REPLAY_COMPARE","detail":"对拍完成","batch_ref":"B-20261215-17075176","diff_count":12,"summary":{"total":12,"completed":12,"failed":0,"pending":0},"rule_set_version":"v2024-1"}
{"level":"info","code":"I_REPLAY_DONE","detail":"仍有 12 条未确认差异，需人工归类后再评审切换","status":"done"}
```

完整回显与整改单附件样例见 `docs/examples.md`。

## 验收基准

金标准是唯一准确率数据源，压力集只测吞吐，公开基准只作字段与规则参照。三项门槛固定在 `npm run benchmark` 中校验。

| 指标 | 门槛 | 实测 | 结论 |
|---|---|---|---|
| precision | ≥ 0.90 | 1.0000 | 通过 |
| recall | ≥ 0.85 | 1.0000 | 通过 |
| 拒判率 | ≤ 0.15 | 0.1500 | 通过 |
| 准确率 | 参考 | 1.0000 | 60 例全对 |
| 单批吞吐 | ≥ 2000 配置项 | 约 137 万行/秒 | 10990 配置项，3 次中位数，精确值见 reports/ |

混淆矩阵为 diff 17 对 17、same 34 对 34、needs_manual 9 对 9，无误判。人工基线按需求文档记录的两人六小时量级折算；倍数是同口径折算参考，不是本轮重新组织两人手工对拍得到的数字。完整数据、测试条件与逐条预测依据见 `reports/gold-matrix.md` 与 `reports/gold-matrix.json`。

```bash
cd main-standby-parity
npm install
npm run benchmark
```

## 概念 / 实测对照

### 视觉目标

视觉目标卡在 `docs/concepts/visual-goal.md`。一句话概括：像 Stripe Dashboard 的数据密度，加上本产品自己的那一下，每条差异行左侧直接挂着主站原文行与灾备站原文行两个可点开的角标，点开就是带行号的原始片段。

三个状态：起始态看昨晚跑批结论与铺满的差异清单；首个可用瞬间点开角标看两侧并排原文；成形态在抽屉里改归类并提交，回执号回到条目上。

### 实测证据

下列图片是金标准回归全绿后，用真实批次 payload 注入 `build:renderer` 的真实渲染层，由真实浏览器渲染采集的画面，不是设计稿或示意图。

![真实数据主屏](docs/screenshots/runtime-main-1440.png)

![依据行抽屉展开](docs/screenshots/runtime-drawer-1440.png)

![加载态](docs/screenshots/runtime-loading-1440.png)

![空态](docs/screenshots/runtime-empty-1440.png)

![错态](docs/screenshots/runtime-error-1440.png)

![真实 CLI 医生命令回显](docs/screenshots/cli-doctor-1440.png)

![真实导出的整改单附件片段](docs/screenshots/exported-ticket-1440.png)

CLI 与附件两张图把真实命令输出和真实导出 CSV 原样放进可视框留存，画面容器是取景页，文字内容未改写。原始回显另存 `docs/screenshots/cli-doctor.txt`、`cli-replay.txt`、`cli-export.txt`。本轮执行环境未安装 Electron，因此采集的是真实渲染层画面，不是 Electron 窗口截图；差距在托盘图标与系统菜单项，需要在部署机安装 Electron 后现场确认。

## 架构与数据流

```
 主站导出件        灾备站导出件       数据库视图 / 厂商接口
      │                 │                    │
      └────────┬────────┴────────┬───────────┘
               ▼                 ▼
       snapshot/ 取数适配   来源状态与覆盖度
               │
               ▼
       descriptor/ 统一描述（依据行 + 凭据指纹）
               │
               ▼
       align/ 确定性对拍（优先级短路，一条一键）
               │
       ┌───────┴───────┐
       ▼               ▼
   classify/ 归类   model/ 候选与拒判
       │               │
       └───────┬───────┘
               ▼
       ledger/ 台账 + 只追加审计
               │
       ┌───────┴───────┐
       ▼               ▼
   writeback/ 工单   export/ 整改单与复拍表
       │               │
       └───────┬───────┘
               ▼
       renderer/ 工作台 + main/ 托盘调度
```

关键不变量：

- **有结论必有出处**：规则号与两侧依据行缺一不给结论。
- **失败不改数据**：取数失败来源不参与对拍，不凭空造整改单。
- **凭据明文永不出库**：全链路只留 sha256 指纹。
- **同一对键只出一条差异**：算子固定优先级短路。
- **幂等重投不重复建单**：幂等键由批次号与差异号派生。
- **差异号跨批次稳定**：复拍时同一条差异仍是同一条。

批次状态为 `queued → running → done/error/interrupted/parked/max_steps/no_next_context`，差异状态为 `open → confirmed → submitted → ticketed → rechecked → closed`。停机原因由单一函数产出，界面、导出、审计同源。详细状态机、审计链、对接规范与规则依据表见 `docs/architecture.md`。

## 安全与合规边界

- 只读配置类数据，不触碰患者可识别明细；配置导出件本身不含患者信息。
- 不修改生产配置、不代持凭据、不自动关闭差异，归类与提交两步都要人确认。
- 模型只给对齐候选，不做终判；不可达或 schema 失败一律拒判转人工。
- 整改单由院内工单系统受理，本产品只负责把依据、影响面与建议动作一次带齐。

## 验收与自检

| 验收项 | 命令 | 期望结果 |
|---|---|---|
| 两套 TypeScript 配置零错误 | `npm run typecheck` | 0 error |
| 测试套件全绿 | `npm test` | 全部通过，0 fail |
| 一条命令跑出差异清单 | `npm run slice -- --main tests/fixtures/export-main.xlsx --standby tests/fixtures/export-standby.xlsx` | 退出码 0，`out/<批次号>/diffs.csv` 生成 12 条差异 |
| 凭据明文不进产物 | `grep -c 'drift-shared-pw' out/*/diffs.csv` | 命中数 0 |
| 金标准门槛 | `npm run benchmark` | precision、recall、拒判率三项通过 |
| 渲染层构建 | `npm run build:renderer` | 产物落在 `dist/renderer/`，0 error |
| 界面无裸色值 | `grep -rn '#[0-9a-fA-F]\{6\}' src/renderer --include='*.css' \| grep -v tokens.css` | 命中数 0 |
| worker 跑批 | `node -e "import('./src/main/workerRunner.ts').then(m=>m.runBatchInWorker({mainFile:'tests/fixtures/export-main.xlsx',standbyFile:'tests/fixtures/export-standby.xlsx',outDir:'out',dbPath:':memory:'})).then(r=>console.log(r.batchRef))"` | 输出批次号，diff 数 12 |
| 实测截图在位 | `ls docs/screenshots/runtime-*.png` | 至少 4 张真实数据渲染截图 |

一条可重复验证命令：

```bash
npm ci && npm run typecheck && npm test && npm run build:renderer && npm run benchmark
```

## 项目结构

```text
main-standby-parity/
├── README.md                   产品说明与速查
├── package.json                依赖与命令
├── config/local.example.json   非敏感调度与来源开关
├── rules/versions.ts           规则集版本、文号与灰度开关
├── docs/
│   ├── architecture.md         状态机 / 审计链 / 对接规范 / 规则依据
│   ├── examples.md             终端回显与导出件样例
│   ├── concepts/               结构化视觉目标卡
│   ├── screenshots/            真实运行截图与原始回显
│   └── examples/               脱敏产物样例
├── reports/gold-matrix.*       混淆矩阵、门槛与逐条依据
├── scripts/                    基准、夹具、压测与取景准备
├── src/
│   ├── cli/                    doctor / replay / export / slice
│   ├── core/
│   │   ├── snapshot/           三形态取数与来源状态
│   │   ├── descriptor/         统一描述与依据行
│   │   ├── align/              确定性对拍与规则算子
│   │   ├── model/              单一网关与结构化输出
│   │   ├── classify/           三分类与人工改判
│   │   ├── impact/             影响面映射与同谓词
│   │   ├── ledger/             SQLite 台账与审计
│   │   ├── run/                批次、轨迹、续跑、重放、收口
│   │   ├── writeback/          幂等、ITSM、回执、闸门
│   │   └── export/             差异清单、整改单、复拍表、界面 payload
│   ├── main/                   Electron 主进程、托盘、调度、worker
│   └── renderer/               Preact 工作台与令牌层
├── tests/gold/                 唯一人工标注金标准
├── tests/stress/               合成压力集，只测吞吐
├── tests/fixtures/             单测边界样例
└── out/<批次号>/               运行产物，已被 .gitignore 排除
```

## License

MIT

---

## 关注我们

欢迎扫码关注公众号，获取项目更新与交流加群：

![关注我们](qrcode.jpg)