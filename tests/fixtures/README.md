# 夹具定位：哪些数据能用来证明什么

| 数据 | 位置 | 用途 | 能不能用来声称准确率 |
|------|------|------|----------------------|
| 脱敏导出件 | `export-main.xlsx` / `export-standby.xlsx` | 单测与竖切的**边界样例**：多级合并表头、缺列脏行、GBK 生僻字、两侧版本号不同 | **不能**。它是手写的固定数据，只证明读入与对拍链路跑得通 |
| 编码投递件 | `gbk/` `gb18030/` | 编码探测与逐级回退的样例 | **不能**。同上 |
| 金标准 | `tests/gold/` | 人工标注的判卷纸，判定内核的 precision / recall / 拒判率都从它出 | **能**，且是唯一的准确率来源 |
| 压力集 | `tests/stress/` | 生成器造的大规模样本，只测吞吐与鲁棒性 | **不能**。生成数据不参与通过判定 |

## 导出件里刻意埋的东西

| 埋点 | 位置 | 期望表现 |
|------|------|----------|
| 多级合并表头 | 两份 xlsx 第 1–2 行 | 表头块识别为 2 行，`业务系统\|系统编码` 路径正确展开，数据从第 3 行开始 |
| 一列取值为空 | `LIS-AUTO::report.push.target`（主站侧） | 判 `missing_value`，不静默按空值比对 |
| GBK 生僻字 | `INS-SETTLE::settle.notice.tpl`（瀹） | GBK 投递件解出原文，往返无损 |
| GB18030 四字节生僻字 | `HIS-CORE::disaster.drill.note`（𨭎） | GB18030 投递件解出原文；GBK 装不下，所以 GBK 投递件里不含这一行 |
| 两侧版本号不同 | `HIS-CORE::fee.price.version` | 判 `version_mismatch`，并注明取值同时不一致 |
| 单侧缺失 | `HIS-CORE::emergency.mode` / `INS-SETTLE::settle.old.protocol` | 分别判 `missing_on_main` / `missing_on_standby` |
| 两侧沿用同一口令 | `INS-SETTLE::settle.service.password` | 判 `credential_shared`，产物只出现 sha256 指纹 |
| 两侧各自独立口令 | `HIS-CORE::db.replica.password` | 指纹不同即正常，**不**报差异 |

## 重新生成

```bash
npm run fixtures
```

生成器只造数据，源码里不出现任何期望结论字段 —— 期望结论写在 `tests/slice.test.ts` 的断言里，避免自证循环。
