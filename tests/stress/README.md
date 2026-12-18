# tests/stress/ · 压力集（不参与通过判定）

`dual-site-synthetic.json` 由 `scripts/gen-dual-site-fixtures.ts` 生成，≥5000 条合成主备配置对，注入五类脏形态（版本不一致 / 故意不同 / 单侧缺列 / 编码错位 / GBK 生僻字）。

**硬约束**：

- 只做吞吐与鲁棒性压力测试（id 25 的规模基准），**不参与通过判定、不用于声称准确率**。
- 生成器只造数据、不产任何判定；源码内无 expected / verdict 字段。期望结论在 `tests/gold/` 由人工标注。
- 与金标准负样本口径对齐由 id 26 的异常矩阵负责，但压力集本身不作为判卷纸。

重跑：`npm run fixtures`（种子固定 20261215，产物逐字节可复现）。
