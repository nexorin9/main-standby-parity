# scripts/ · 取数与验证脚本

| 脚本 | 定位 | 产物 | 能否用于准确率 |
|---|---|---|---|
| `fetch-public-baseline.ts` | 从 `domain/` 已归档一手文件校验拉取公开基准，逐文件 sha256；在线优先、断网回退本地归档并打 `offline_fallback` | `tests/baseline/*.json` + `scripts/baseline-manifest.json` | 否（字段结构 / 编码位义 / 案例基准，非判定金标准） |
| `gen-dual-site-fixtures.ts` | 合成主备配置对（种子固定、可重跑），只造数据不产判定 | `tests/stress/dual-site-synthetic.json` | 否（只做压力与鲁棒性） |
| `shoot-skeleton.sh` | 真跑无头浏览器采骨架截图（id 3 留档） | `docs/screenshots/skeleton-*.png` | 否（视觉证据） |

## 数据分级（务必区分）

- `tests/fixtures/`：真实形态脱敏导出件，**仅单测边界样例**（编码回退、合并表头），不声称准确率。
- `tests/baseline/`：公开基准（193 项结算清单字段 / 15 项编码位义 / 38 例案例），口径来源，非判卷纸。
- `tests/stress/`：生成器造的合成压力集，只做吞吐与鲁棒性。
- `tests/gold/`：人工逐条标注金标准，**唯一**参与通过判定与准确率口径。

真实院内主备配置导出件本轮不可得；上述分层是对这一约束的诚实替代，产物不冒充最终对接方式。正式对接走 `src/core/snapshot/` 三种 adapter + ITSM 出站写（凭据从环境变量读）。

## 重跑命令

```bash
node scripts/fetch-public-baseline.ts   # 193 字段 / 15 编码 / 38+ 案例，2 分钟内
node scripts/gen-dual-site-fixtures.ts  # ≥5000 合成对，种子固定
```
