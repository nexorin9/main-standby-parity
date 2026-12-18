/**
 * 统一重放入口（task 54 / 13 / 53）：窗口、托盘、CLI 三条入口共用本函数。
 *
 * 这里不再有“竖切模式”和“正式模式”两套对拍逻辑：slice 入口只是本函数的薄封装，
 * CLI replay 按 batch_ref 找回去时的两份输入再调本函数，托盘/调度器也调本函数。
 * 同一份输入无论从哪条入口进来，diff_id 与批次号都一致。
 */
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { compareSites, type DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import { buildWorkbenchPayload, type WorkbenchPayload } from '../export/workbenchPayload.ts';
import { writeDiffsCsv } from '../export/diffs.ts';
import { appendAudit, openDb } from '../ledger/db.ts';
import { analyzeHeader } from '../snapshot/header.ts';
import { failedStatus, okStatus, type SourceStatus } from '../snapshot/sourceStatus.ts';
import { describeRows } from '../descriptor/describe.ts';
import { readSheet } from '../snapshot/xlsxReader.ts';
import { RULESET_V2024_1 } from '../../../rules/versions.ts';
import { finalize } from './finalize.ts';
import { orchestrate } from './orchestrator.ts';
import { saveTrajectory } from './resume.ts';
import type { Trajectory } from './trajectory.ts';

export interface ReplayInput {
  mainFile: string;
  standbyFile: string;
  /** 产物根目录；默认 out/。 */
  outDir?: string;
  /** 指定批次号；缺省由输入指纹生成。 */
  batchRef?: string;
  /** SQLite 路径；':memory:' 用于测试。 */
  dbPath?: string;
  /** 只回看某个对齐键；不传则整批。 */
  itemId?: string;
  now?: Date;
}

export interface ReplayOutputs {
  batchJson: string;
  diffsCsv: string;
  payloadJson: string;
  conclusionTxt: string;
}

export interface ReplayResult {
  batchRef: string;
  ruleSetVersion: string;
  mainFile: string;
  standbyFile: string;
  diffs: DiffItem[];
  statuses: SourceStatus[];
  classifications: Map<string, Classification>;
  payload: WorkbenchPayload;
  summary: { total: number; completed: number; failed: number; pending: number };
  conclusion: string;
  outputs: ReplayOutputs;
}

export interface BatchArtifact {
  batch_ref: string;
  rule_set_version: string;
  main_file: string;
  standby_file: string;
  generated_at: string;
  diffs: DiffItem[];
  statuses: SourceStatus[];
  classifications: Record<string, Classification>;
  item_summaries: Array<{ item_id: string; trajectory: Trajectory }>;
  summary: { total: number; completed: number; failed: number; pending: number };
  stop_reason: string;
  conclusion: string;
}

/** 批次号：日期 + 输入指纹。与 Task 1 竖切入口的口径完全一致。 */
export function fingerprintBatchRef(mainFile: string, standbyFile: string, rowTotal: number, now = new Date()): string {
  const digest = createHash('sha256')
    .update(`${basename(mainFile)}|${basename(standbyFile)}|${rowTotal}`, 'utf8')
    .digest('hex')
    .slice(0, 8);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `B-${y}${m}${d}-${digest}`;
}

async function loadSide(filePath: string, site: 'main' | 'standby') {
  const sheet = await readSheet(filePath);
  const analysis = analyzeHeader(sheet.columnPaths, sheet.headerRows, sheet.warnings);
  const fileName = basename(filePath);
  if (analysis.missingColumns.length > 0) {
    return {
      items: [] as ReturnType<typeof describeRows>,
      status: failedStatus(site, 'file', fileName, 'unparseable',
        `缺关键列：${analysis.missingColumns.join('、')}`),
      warnings: sheet.warnings,
    };
  }
  return {
    items: describeRows(sheet.rows, site, fileName, sheet.worksheetName),
    status: okStatus(site, 'file', fileName, sheet.rows.length),
    warnings: sheet.warnings,
  };
}

/** 按 batch_ref 读取落盘产物（CLI replay / export 用）。 */
export async function loadBatchArtifact(batchRef: string, outDir = 'out'): Promise<BatchArtifact> {
  const path = join(outDir, batchRef, 'batch.json');
  const text = await readFile(path, 'utf8');
  return JSON.parse(text) as BatchArtifact;
}

function persist(db: DatabaseSync, artifact: BatchArtifact): void {
  const now = artifact.generated_at;
  db.prepare(`INSERT INTO batch_runs (batch_ref, started_at, state, stop_reason, rule_set_version, finished_at, summary)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(batch_ref) DO UPDATE SET
      started_at=excluded.started_at, state=excluded.state, stop_reason=excluded.stop_reason,
      rule_set_version=excluded.rule_set_version, finished_at=excluded.finished_at, summary=excluded.summary`)
    .run(artifact.batch_ref, now, 'done', artifact.stop_reason, artifact.rule_set_version, now,
      JSON.stringify(artifact.summary));

  const upsertDiff = db.prepare(`INSERT INTO diff_ledger
    (diff_id, batch_ref, align_key, item_path, state, classification, receipt_no, basis, rule_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(diff_id) DO UPDATE SET
      batch_ref=excluded.batch_ref, state=excluded.state, classification=excluded.classification,
      receipt_no=excluded.receipt_no, basis=excluded.basis, rule_id=excluded.rule_id, updated_at=excluded.updated_at`);
  for (const diff of artifact.diffs) {
    upsertDiff.run(
      diff.diff_id, artifact.batch_ref, diff.align_key, diff.item_path, diff.state,
      artifact.classifications[diff.diff_id] ?? diff.diff_kind, diff.receipt_no ?? '',
      diff.basis, diff.rule_id, now,
    );
  }
  for (const item of artifact.item_summaries) saveTrajectory(db, artifact.batch_ref, item.trajectory);
  appendAudit(db, {
    diff_id: '', batch_ref: artifact.batch_ref, operator: 'system', action: 'batch:replay',
    object_id: artifact.batch_ref,
  });
}

/** 共用批次内核：读两侧 → 对拍 → 轨迹 → 台账 → 产物。 */
export async function replayBatch(input: ReplayInput): Promise<ReplayResult> {
  const now = input.now ?? new Date();
  const [mainSide, standbySide] = await Promise.all([
    loadSide(input.mainFile, 'main'),
    loadSide(input.standbyFile, 'standby'),
  ]);
  const statuses = [mainSide.status, standbySide.status];
  const batchRef = input.batchRef
    ?? fingerprintBatchRef(input.mainFile, input.standbyFile,
      mainSide.items.length + standbySide.items.length, now);

  const available = statuses.filter((s) => s.state === 'ok' || s.state === 'partial').length === 2;
  const ran = orchestrate({
    batchRef,
    mainItems: available ? mainSide.items : [],
    standbyItems: available ? standbySide.items : [],
  });
  const allDiffs = ran.diffs;
  const diffs = input.itemId
    ? allDiffs.filter((d) => d.align_key === input.itemId)
    : allDiffs;

  const classifications = new Map<string, Classification>();
  for (const diff of allDiffs) {
    const base: Classification = diff.diff_kind === '故意不同' ? '故意不同'
      : diff.diff_kind === 'needs_manual_alignment' ? 'needs_manual_alignment' : '待确认';
    classifications.set(diff.diff_id, diff.change_note ? '故意不同' : base);
  }

  const conclusion = finalize(allDiffs, statuses, batchRef, RULESET_V2024_1.version, 'done');
  const payload = buildWorkbenchPayload({
    diffs: allDiffs, statuses, conclusion, classifications,
    ruleSetVersion: RULESET_V2024_1.version, now,
  });

  const outRoot = input.outDir ?? 'out';
  const dir = join(outRoot, batchRef);
  await mkdir(dir, { recursive: true });
  const itemSummaries = [...ran.ctx.trajectories.values()].map((t) => ({ item_id: t.item_id, trajectory: t }));
  const artifact: BatchArtifact = {
    batch_ref: batchRef,
    rule_set_version: RULESET_V2024_1.version,
    main_file: input.mainFile,
    standby_file: input.standbyFile,
    generated_at: now.toISOString(),
    diffs: allDiffs,
    statuses,
    classifications: Object.fromEntries(classifications),
    item_summaries: itemSummaries,
    summary: ran.summary,
    stop_reason: conclusion.stopReason,
    conclusion: conclusion.verdict,
  };
  const outputs: ReplayOutputs = {
    batchJson: join(dir, 'batch.json'),
    diffsCsv: join(dir, 'diffs.csv'),
    payloadJson: join(dir, 'payload.json'),
    conclusionTxt: join(dir, 'conclusion.txt'),
  };
  await writeFile(outputs.batchJson, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  await writeFile(outputs.payloadJson, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  await writeFile(outputs.conclusionTxt, [
    `切换演练就绪度结论`,
    `批次号        ${batchRef}`,
    `规则集版本    ${RULESET_V2024_1.version}`,
    `结论          ${conclusion.verdict}`,
    `新增差异      ${conclusion.newDiffs} 条`,
    `未确认        ${conclusion.pendingCount} 条`,
    `停机原因      ${conclusion.stopReason}`,
    '',
    ...statuses.map((s) => `${s.site}/${s.sourceKind} = ${s.state}${s.reason ? `（${s.reason}）` : ''}`),
  ].join('\n'), 'utf8');
  await writeDiffsCsv(outputs.diffsCsv, allDiffs.length ? allDiffs : diffs);

  const db = openDb(input.dbPath ? { path: input.dbPath } : {});
  try {
    persist(db, artifact);
  } finally {
    db.close();
  }

  return {
    batchRef, ruleSetVersion: RULESET_V2024_1.version,
    mainFile: input.mainFile, standbyFile: input.standbyFile,
    diffs, statuses, classifications, payload, summary: ran.summary,
    conclusion: conclusion.verdict, outputs,
  };
}
