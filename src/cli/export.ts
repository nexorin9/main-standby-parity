/**
 * CLI 排障通道：export（task 54）。
 *
 * 三种交付物全部复用既有导出模块：差异清单（id 1）、整改单附件（id 49）、
 * 复拍对比表（id 50）。不另写一套 CSV 拼接，避免三处字段口径打架。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DiffItem } from '../core/align/compare.ts';
import type { Classification } from '../core/classify/classifier.ts';
import { buildCompareRows, compareToCsv } from '../core/export/compare.ts';
import { writeDiffsCsv } from '../core/export/diffs.ts';
import {
  attachmentToCsv, attachmentToText, toAttachmentRow, writeAttachmentXlsx,
  type AttachmentRow,
} from '../core/export/ticketAttachment.ts';
import { mapImpacts, type ImpactMapping } from '../core/impact/impactMap.ts';
import { loadBatchArtifact, type BatchArtifact } from '../core/run/replay.ts';

export type ExportKind = 'diffs' | 'ticket' | 'compare' | 'all';

export interface ExportArgs {
  batchRef: string;
  kind: ExportKind;
  outDir: string;
  previousRef?: string;
}

export function parseExportArgs(argv: string[]): ExportArgs {
  const args: ExportArgs = { batchRef: '', kind: 'all', outDir: 'out' };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    if (!token?.startsWith('--') || !next || next.startsWith('--')) continue;
    switch (token.slice(2)) {
      case 'batch-ref': args.batchRef = next; break;
      case 'kind': args.kind = next as ExportKind; break;
      case 'out-dir': args.outDir = next; break;
      case 'previous': args.previousRef = next; break;
      default: break;
    }
    i += 1;
  }
  return args;
}

const SUGGESTIONS: Record<string, string> = {
  'R0-MISSING': '核对一侧是否漏投导出件；确认后补齐或下线该配置项',
  'R0-VERSION': '确认当期生效版本，将落后一侧同步到生效版本',
  'R0-EMPTY': '补填必填取值；确认为空需写明依据',
  'R0-VALUE': '核对两侧配置取值，按确认归类执行同步或留档说明',
  'R0-CREDENTIAL': '两侧凭据应保持独立，重新生成灾备站凭据指纹',
};

function fallbackImpact(diff: DiffItem): ImpactMapping {
  return { system: diff.system_code, interface: '未覆盖', domain: '未覆盖', owner: '信息科' };
}

/** 整改单附件行：与界面 payload 共用影响面映射与分类台账。 */
export function buildAttachmentRows(artifact: BatchArtifact): AttachmentRow[] {
  const impactByDiff = new Map(mapImpacts(artifact.diffs).mapped.map((m) => [m.diff.diff_id, m.impact]));
  return artifact.diffs.map((diff) => {
    const cls: Classification = artifact.classifications[diff.diff_id] ?? '待确认';
    return toAttachmentRow(
      diff, cls, impactByDiff.get(diff.diff_id) ?? fallbackImpact(diff),
      SUGGESTIONS[diff.rule_id] ?? '按依据行核对后人工处置',
    );
  });
}

function compareItems(artifact: BatchArtifact, previous?: BatchArtifact) {
  const prevIds = new Set(previous?.diffs.map((d) => d.diff_id) ?? []);
  const nowIds = new Set(artifact.diffs.map((d) => d.diff_id));
  const all = [...new Set([...prevIds, ...nowIds])];
  return all.map((id) => {
    const current = artifact.diffs.find((d) => d.diff_id === id);
    const before = previous?.diffs.find((d) => d.diff_id === id);
    return {
      diff_id: id,
      align_key: current?.align_key ?? before?.align_key ?? '',
      item_path: current?.item_path ?? before?.item_path ?? '',
      previous: before ? before.diff_type : undefined,
      current: current ? current.diff_type : undefined,
      closed: current?.state === 'closed',
    };
  });
}

/** 可复用命令入口：返回落盘路径列表。 */
export async function runExportCommand(args: ExportArgs): Promise<string[]> {
  const artifact = await loadBatchArtifact(args.batchRef, args.outDir);
  if (!['diffs', 'ticket', 'compare', 'all'].includes(args.kind)) {
    throw Object.assign(new Error(`未知导出类型：${args.kind}（可选 diffs / ticket / compare / all）`), {
      code: 'E_EXPORT_KIND',
    });
  }
  const dir = join(args.outDir, args.batchRef);
  await mkdir(dir, { recursive: true });
  const written: string[] = [];

  if (args.kind === 'diffs' || args.kind === 'all') {
    const path = join(dir, 'export-diffs.csv');
    await writeDiffsCsv(path, artifact.diffs);
    written.push(path);
  }

  if (args.kind === 'ticket' || args.kind === 'all') {
    const rows = buildAttachmentRows(artifact);
    const csvPath = join(dir, 'export-ticket.csv');
    const txtPath = join(dir, 'export-ticket.txt');
    const xlsxPath = join(dir, 'export-ticket.xlsx');
    await writeFile(csvPath, attachmentToCsv(rows), 'utf8');
    await writeFile(txtPath, attachmentToText(rows), 'utf8');
    await writeAttachmentXlsx(xlsxPath, rows);
    written.push(csvPath, txtPath, xlsxPath);
  }

  if (args.kind === 'compare' || args.kind === 'all') {
    const previous = args.previousRef
      ? await loadBatchArtifact(args.previousRef, args.outDir)
      : undefined;
    const { rows } = buildCompareRows(
      compareItems(artifact, previous),
      args.previousRef ?? '(无基线)',
      args.batchRef,
    );
    const path = join(dir, 'export-compare.csv');
    await writeFile(path, compareToCsv(rows, artifact.rule_set_version), 'utf8');
    written.push(path);
  }

  for (const path of written) {
    console.log(JSON.stringify({ level: 'info', code: 'I_EXPORT_WRITTEN', detail: path, dirname: dirname(path) }));
  }
  return written;
}

async function main(): Promise<void> {
  const args = parseExportArgs(process.argv.slice(2));
  if (!args.batchRef) {
    throw Object.assign(new Error('缺参数：--batch-ref <批次号>'), { code: 'E_EXPORT_ARGS' });
  }
  const files = await runExportCommand(args);
  console.log(JSON.stringify({ level: 'info', code: 'I_EXPORT_DONE', detail: `${files.length} 个文件已导出`, files }));
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    const code = (error as { code?: string })?.code ?? 'E_EXPORT_FAILED';
    console.log(JSON.stringify({
      level: 'error', code,
      detail: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  });
}
