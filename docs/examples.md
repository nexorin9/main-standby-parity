# 运行样例

本文所有回显与产物片段来自真实命令执行，样例里的凭据只保留 sha256 指纹。完整机器可读产物见 `out/<批次号>/`，本文只取片段。

## 一、doctor 回显

```text
> npm run doctor
> node src/cli/doctor.ts

OK   运行时              Node 22.23.4 ≥ 22，支持 node:sqlite 与 TypeScript 类型擦除
FAIL 凭据位              缺失 MODEL_BASE_URL、MODEL_API_KEY、MODEL_NAME、ITSM_BASE_URL、ITSM_TOKEN
     处置：按 .env.example 注入环境变量；值不进日志
-    厂商配置台凭据          未启用厂商取数形态
FAIL 投递目录             ./dr-inbox 不可读：ENOENT: no such file or directory
     处置：确认目录存在且运行账号有读权限；对照 config/local.example.json
OK   SQLite 台账          临时库可建表可查询
FAIL 模型端点握手           模型网关配置缺失：MODEL_BASE_URL、MODEL_API_KEY、MODEL_NAME
     处置：补齐 MODEL_* 配置；模型不可达时本产品会拒判转人工

共 7 项：通过 2 · 跳过 2 · 失败 3
```

退出码 1 表示有失败项。逐项结构化 JSON 由 `toJsonLine()` 输出，便于无人值守环境采集。完整回显原文见 `docs/screenshots/cli-doctor.txt`。

## 二、replay 回显

```text
> npm run replay -- --main tests/fixtures/export-main.xlsx --standby tests/fixtures/export-standby.xlsx --out-dir out

{"level":"info","code":"I_REPLAY_START","detail":"开始重放：tests/fixtures/export-main.xlsx ↔ tests/fixtures/export-standby.xlsx"}
{"level":"info","code":"I_REPLAY_COMPARE","detail":"对拍完成","batch_ref":"B-20261215-17075176","diff_count":12,"summary":{"total":12,"completed":12,"failed":0,"pending":0},"rule_set_version":"v2024-1"}
{"level":"info","code":"I_REPLAY_EXPORT","detail":"产物已落盘","outputs":{"batchJson":"out/B-20261215-17075176/batch.json","diffsCsv":"out/B-20261215-17075176/diffs.csv","payloadJson":"out/B-20261215-17075176/payload.json","conclusionTxt":"out/B-20261215-17075176/conclusion.txt"}}
{"level":"info","code":"I_REPLAY_DONE","detail":"仍有 12 条未确认差异，需人工归类后再评审切换","status":"done"}
```

按批次号重放不再需要重新给输入路径：

```bash
npm run replay -- --batch-ref B-20261215-17075176 --out-dir out
npm run replay -- --batch-ref B-20261215-17075176 --item 'INS-SETTLE::settle.endpoint'
```

`--item` 只过滤回显范围，不另算一套结论。完整回显原文见 `docs/screenshots/cli-replay.txt`。

## 三、差异清单片段

真实产物 `docs/examples/diffs-sample.csv` 的前三行：

```csv
diff_id,batch_ref,site_pair,align_key,system_code,item_path,item_name,diff_type,diff_kind,left_value,right_value,left_version,right_version,left_source_ref,right_source_ref,left_basis_line,right_basis_line,rule_id,basis,change_note,state
D-e9129e871664,B-20261215-17075176,main↔standby,EMR-DOC::archive.retention.years,EMR-DOC,archive.retention.years,病历归档保存年限,value_mismatch,待确认,15,30,2024-1,2024-1,export-main.xlsx/配置导出#L11,export-standby.xlsx/配置导出#L12,11,12,R0-VALUE,R0-VALUE｜同名配置项取值不一致｜依据行 主站L11 / 灾备站L12,按电子病历应用水平分级评价要求设置,open
D-804a18ab739b,B-20261215-17075176,main↔standby,HIS-CORE::emergency.mode,HIS-CORE,emergency.mode,应急模式开关,missing_on_main,待确认,,standby_only,,2024-2,,export-standby.xlsx/配置导出#L10,,10,R0-MISSING,R0-MISSING｜单侧缺失配置项｜依据行 主站无此行 / 灾备站L10,灾备侧新增配置,open
```

两侧依据行号各自成列，依据文本同时带规则号与文号。完整文件 12 条差异，无任何明文凭据。

## 四、整改单附件片段

真实产物 `docs/examples/ticket-sample.csv` 的表头与第一数据行：

```csv
批次号,差异项,主站值,灾备站值,归类,依据行号,条款号,影响面,责任系统,建议动作
B-20261215-17075176,EMR-DOC::archive.retention.years（value_mismatch）,15,30,故意不同,主站L11/灾备站L12,R0-VALUE,未覆盖,信息科,核对两侧配置取值，按确认归类执行同步或留档说明
```

同一份数据还有纯文本版与 xlsx 版，三者字段同源。截图见 `docs/screenshots/exported-ticket-1440.png`。

## 五、收口结论

```text
切换演练就绪度结论
批次号        B-20261215-17075176
规则集版本    v2024-1
结论          仍有 12 条未确认差异，需人工归类后再评审切换
新增差异      12 条
未确认        12 条
停机原因      正常收口

main/file = ok（19 条）
standby/file = ok（21 条）
```

有失败来源时，结论写存在未覆盖来源，不会写就绪。完整文件见 `docs/examples/conclusion-sample.txt`。

## 六、导出命令回显

```text
> npm run export -- --batch-ref B-20261215-17075176 --kind all

{"level":"info","code":"I_EXPORT_WRITTEN","detail":"out/B-20261215-17075176/export-diffs.csv"}
{"level":"info","code":"I_EXPORT_WRITTEN","detail":"out/B-20261215-17075176/export-ticket.csv"}
{"level":"info","code":"I_EXPORT_WRITTEN","detail":"out/B-20261215-17075176/export-ticket.txt"}
{"level":"info","code":"I_EXPORT_WRITTEN","detail":"out/B-20261215-17075176/export-ticket.xlsx"}
{"level":"info","code":"I_EXPORT_WRITTEN","detail":"out/B-20261215-17075176/export-compare.csv"}
{"level":"info","code":"I_EXPORT_DONE","detail":"5 个文件已导出"}
```

`--kind compare --previous <上一批号>` 可只出复拍对比表，状态分为新增、已修、仍存在、已销号四组。完整回显见 `docs/screenshots/cli-export.txt`。
