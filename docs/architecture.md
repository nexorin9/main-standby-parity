# 架构说明

本文说明状态机、审计链、对接规范与规则依据。README 只留速查与指路，本文回答为什么这样设计。

## 一、分层职责

| 层 | 目录 | 输入 | 输出 | 不允许做什么 |
|---|---|---|---|---|
| 取数适配 | `src/core/snapshot/` | 数据库只读视图、投递文件、厂商接口 | `ConfigDescriptor[]` + `SourceStatus` | 失败来源不得产出差异结论 |
| 统一描述 | `src/core/descriptor/` | 任意来源的行 | 同形状的配置项描述 | 不得丢失依据行号 |
| 确定性对拍 | `src/core/align/` | 两侧描述 | `DiffItem[]` | 不得替人做三分类终判 |
| 模型辅助 | `src/core/model/` | 候选差异集 | 结构化对齐候选 | 不可达或 schema 失败必须拒判 |
| 归类与影响面 | `src/core/classify/`、`src/core/impact/` | 差异、候选、人工确认 | 归类、影响面 | 不得绕过显式变更说明依据 |
| 台账与运行 | `src/core/ledger/`、`src/core/run/` | 差异、轨迹 | SQLite 台账、收口结论 | 不得用新批次静默覆盖失败批次 |
| 写回与导出 | `src/core/writeback/`、`src/core/export/` | 已确认差异 | ITSM 工单、整改单附件 | 未确认项不得进入提交 body |
| 界面与主进程 | `src/renderer/`、`src/main/` | `WorkbenchPayload` | 工作台、托盘、调度 | 不得另写一套对拍逻辑 |

三条入口，一个内核：

```
窗口 / 托盘 / CLI replay / CLI slice
                 │
                 ▼
        core/run/replay.ts
                 │
    ┌────────────┼────────────┐
    ▼            ▼            ▼
snapshot/     align/       ledger/
适配与状态    确定性对拍    台账与审计
    │            │            │
    └────────────┼────────────┘
                 ▼
       workbenchPayload / export
```

`src/cli/slice.ts` 只保留命令名，参数翻译成 `replayBatch()` 输入。CLI replay 按批次号从 `batch.json` 取回原始输入再调同一函数。托盘调度走 `createRuntime().trigger()`，长跑批在 `worker_threads` 里仍调同一函数。因此同一输入在任何入口下都得到同一批稳定 `diff_id`。

## 二、状态机

### 批次状态

```
queued → running → done
                 ├→ error
                 ├→ interrupted → running
                 ├→ parked → running
                 ├→ max_steps
                 └→ no_next_context
```

`resolveStopReason()` 是停机原因唯一产出点。界面、导出、审计只读这个字段，不允许三处各自拼字符串。

调度层还有一道外层闸门：`decideTrigger()` 统一处理重叠拒绝、同一时刻重复触发、事件防抖与崩溃恢复判断。上一批未收口时直接拒绝并发跑批，并记录 `E_OVERLAP_RUN`，不启动第二个 worker。

### 差异状态

```
open → confirmed → submitted → ticketed → rechecked → closed
```

非法跃迁直接拒绝。销号必须同时满足两个条件：有回执号，且复拍结论一致。缺回执不得销号，这是 `canClose()` 的唯一口径。

### 来源状态

`ok` / `partial` 参与对拍；`unavailable` / `unparseable` 只标记该来源不可用。失败来源既不判一致也不判差异，更不会凭空生成整改单。覆盖度文本由 `coverageHeader()` 统一产出。

## 三、审计链

`audit_log` 表只追加，代码不提供 update / delete 接口。每条记录包含操作者、动作、对象、错误码与时间戳。

| 动作 | 触发点 | 对象 |
|---|---|---|
| `batch:replay` | 批次收口 | 批次号 |
| `diff:confirm` | 人工确认归类 | 差异号 |
| `diff:submit` | 提交工单 | 差异号 |
| `diff:recheck` | 复拍销号 | 差异号 |
| `alignment:override` | 人工改判 | 对齐键 |

模型调用另记 `model_call_log`，只存请求与响应的摘要哈希、耗时、重试次数和错误码，不存明文提示词，也不存凭据明文。

## 四、对接规范

### 入站三种形态

| 形态 | 配置 | 适配器 | 产出 |
|---|---|---|---|
| 数据库只读视图 | `DR_DB_*` | `dbAdapter()` | `AdapterResult.items` |
| 文件投递 | `DR_INBOX_DIR` | `fileAdapter()` | 同上 |
| 厂商配置台 | `VENDOR_CONSOLE_*` | `vendorAdapter()` | 同上 |

三者产出同一业务结构。`source_ref` 与 `basis_line` 因来源形态不同而保留差异化依据指纹，conformance 比较时排除这两个字段，只比业务字段。401 / 403 终止，不重试；5xx 退避次数不超过 2。

### 出站一条写路径

`POST {ITSM_BASE_URL}/api/v1/tickets`，Bearer 令牌，`Idempotency-Key = sha256(batch_ref|diff_id)`。请求体字段固定为批次号、差异号、站点对、归类、依据行号、影响面、责任系统、建议动作。

提交前由 `preSubmitGate()` 逐条检查：已人工确认、依据非空、未销号。未通过项写入 `blocked`，不进入 body。部分成功时失败条目的 payload 草稿保留，续提复用同一幂等键，不产生第二张单。

## 五、规则依据表

| 规则号 | 文号或来源 | 条款 | 用途 |
|---|---|---|---|
| R1 | 医保办发〔2021〕34号 | 数据指标项数 190/193 | 结算清单版本与项数集合 |
| R2 | 苏医保办发〔2021〕38号 | 收费信息勾稽关系 | 金额合计与个人负担复算 |
| R3 | 苏医保办发〔2021〕38号 | 全表必填 | 必填字段与空值率 |
| R4 | 医保发〔2019〕55号附件 | 编码标准位义 | 编码结构、字典、业务三层校验 |
| R5 | 国家医疗保障局令第2号 | 有效对接 | 接口四项齐套性 |
| R6 | 源代码规则 | 凭据指纹必须不同 | 凭据不随配置迁移 |
| R7 | 源代码规则 | 清单数与 body 数相等 | 影响面同一谓词 |
| R8 | 源代码规则 | 停机原因单一函数 | 界面、导出、审计同源 |

结构层规则 `R0-MISSING` / `R0-VERSION` / `R0-EMPTY` / `R0-VALUE` / `R0-CREDENTIAL` 标为经验推断，不冒充公开规范。业务层降级为待确认，不自动终判。

## 六、数据隔离

| 目录 | 用途 | 能否用于准确率判定 |
|---|---|---|
| `tests/gold/` | 唯一人工标注金标准 | 可以，且只能用它 |
| `tests/stress/` | 合成压力集 | 不可以，只测吞吐 |
| `tests/fixtures/` | 单测边界样例 | 不可以 |
| `tests/baseline/` | 公开字段与规则基准 | 不可以 |

混淆矩阵与门槛结果固定在 `reports/gold-matrix.*`。修改判定规则后必须重跑 `npm run benchmark`，门槛未达标时脚本退出码非 0，不得手动改夹具自证。
