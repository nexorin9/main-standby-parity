# tests/gold/ · 金标准夹具

判定内核的判卷纸。真实院内主备配置导出件本轮不可得，本夹具由信息科运维岗按**脱敏真实形态**逐条人工标注，不冒充真实数据，也不由规则生成器产出（禁止自证循环）。

## 字段契约

每例六个字段齐全：

| 字段 | 含义 |
|---|---|
| `case_id` | 唯一编号 G-xxx |
| `input` | 双站点取值对（含 object 类别、left/right 的 value/version、可选 change_note、可选 ambiguous） |
| `expected_verdict` | `diff`（应报差异）/ `same`（两侧一致不报）/ `needs_manual`（转人工） |
| `expected_basis` | 「规则号 + 文号 + 条款 + 依据行」可溯源串 |
| `is_negative` | 是否负样本 |
| `source` | 来源（脱敏导出件 / 厂商接口响应 / 编码投递件） |

## 规模与口径

- 60 例，覆盖三类对象：医保结算清单字段口径类 / 接口与账号授权类 / 定时任务与订阅类。
- 负样本 34/60 ≈ 57%：`same` 22 例 + `needs_manual`（故意不同 6 + 单侧缺失/编码错位 6）12 例。
- 门槛（见 `spec.md`）：在金标准上 precision ≥ 0.90、recall ≥ 0.85、拒判率 ≤ 15%；混淆矩阵落 `reports/gold-matrix.*`（id 14）。

## 标注流程

信息科运维岗 2 人独立盲标，医保办结算专员只标结算清单相关条目，不一致由第三人仲裁。每条 `expected_basis` 落到「规则号 + 条款号 + 依据行」，写不出条款号的进「判不了」清单而不是硬判。

## 隔离

`tests/gold/` 参与通过判定；`tests/stress/`（生成器造）只做压力与鲁棒性，不得用于声称准确率；`tests/fixtures/` 仅作单测边界样例。三者在 id 14 的 benchmark 中严格分栏。
