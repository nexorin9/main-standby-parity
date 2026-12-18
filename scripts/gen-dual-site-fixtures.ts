/**
 * 合成主备配置快照对生成器（task 4）。
 *
 * 硬约束：**只造数据，不产任何判定**。本文件源码内不得出现 expected / verdict /
 * 期望结论字段 —— 期望结论由 task 5 的人工标注夹具逐条填写，避免「按规则造数、
 * 规则当然全过」的自证循环。产物只进 tests/stress/，不参与通过判定。
 *
 * 注入五类真实脏形态：版本不一致、故意不同、单侧缺列、编码错位、GBK 生僻字。
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const STRESS_DIR = join(ROOT, 'tests', 'stress');

export interface SyntheticPair {
  item_id: string;
  system_code: string;
  item_path: string;
  main: { value: string; version: string; effective_at: string; basis_line: number };
  standby: { value: string; version: string; effective_at: string; basis_line: number } | null;
  injected_shape: 'version' | 'deliberate' | 'missing' | 'code_shift' | 'rare_char' | 'clean';
}

/** 确定性伪随机（mulberry32）：同种子同序列，产物可重跑比对。 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYSTEMS = ['HIS-CORE', 'INS-SETTLE', 'LIS-AUTO', 'EMR-RECORD', 'PACS-RIS'] as const;
const PATHS = [
  'order.entry.mode', 'fee.price.version', 'patient.id.source', 'settle.protocol',
  'report.push.target', 'db.replica.password', 'settle.service.password',
  'code.structure', 'entitlement.api.address', 'entitlement.whitelist',
  'schedule.daily.time', 'subscription.topic', 'notice.tpl', 'audit.retention.days',
  'dictionary.version', 'icd.code.map', 'drg.grouper.version', 'interface.retry.max',
] as const;
const RARE_CHARS = ['瀹', '𨭎', '疁', '々'];

export function generatePairs(count: number, seed = 20261215): SyntheticPair[] {
  const next = rng(seed);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)] as T;
  const shapes: SyntheticPair['injected_shape'][] = ['clean', 'version', 'deliberate', 'missing', 'code_shift', 'rare_char'];
  const pairs: SyntheticPair[] = [];

  for (let i = 0; i < count; i += 1) {
    const systemCode = pick(SYSTEMS);
    const basePath = pick(PATHS);
    const itemPath = `${basePath}.${String(i).padStart(5, '0')}`;
    const shape = shapes[Math.floor(next() * shapes.length)] as SyntheticPair['injected_shape'];
    const baseValue = `v${Math.floor(next() * 1000)}`;
    const version = `1.${Math.floor(next() * 20)}`;
    const effectiveAt = `2026-${String(1 + Math.floor(next() * 12)).padStart(2, '0')}-01`;
    const main = { value: baseValue, version, effective_at: effectiveAt, basis_line: i + 3 };

    let standby: SyntheticPair['standby'] = {
      value: baseValue,
      version,
      effective_at: effectiveAt,
      basis_line: i + 3,
    };
    switch (shape) {
      case 'version':
        standby.version = `1.${Math.floor(next() * 20) + 30}`;
        break;
      case 'deliberate':
        standby.value = `v${Math.floor(next() * 1000) + 5000}`;
        break;
      case 'missing':
        standby = null;
        break;
      case 'code_shift':
        standby.value = `${baseValue}-shifted`;
        break;
      case 'rare_char':
        standby.value = `${baseValue}-${pick(RARE_CHARS)}`;
        break;
      case 'clean':
        break;
    }

    pairs.push({
      item_id: `S-${String(i + 1).padStart(6, '0')}`,
      system_code: systemCode,
      item_path: itemPath,
      main,
      standby,
      injected_shape: shape,
    });
  }
  return pairs;
}

async function main(): Promise<void> {
  await mkdir(STRESS_DIR, { recursive: true });
  const pairs = generatePairs(6000);
  const body = `${JSON.stringify({
    generated_at: '2026-12-15',
    count: pairs.length,
    generator: 'scripts/gen-dual-site-fixtures.ts',
    usage: '压力集：只做吞吐与鲁棒性，不参与通过判定，不用于声称准确率',
    pairs,
  }, null, 2)}\n`;
  await writeFile(join(STRESS_DIR, 'dual-site-synthetic.json'), body, 'utf8');
  const digest = createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 16);
  const shapeCounts = pairs.reduce<Record<string, number>>((acc, p) => {
    acc[p.injected_shape] = (acc[p.injected_shape] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`pairs   ${pairs.length}`);
  console.log(`sha256  ${digest}`);
  console.log(`shapes  ${JSON.stringify(shapeCounts)}`);
  console.log(`out     tests/stress/dual-site-synthetic.json`);
}

// 仅命令行直跑时执行；被 import（如测试）时只暴露 generatePairs，不重写文件。
if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1])}`) {
  main().catch((error: unknown) => {
    console.error(`[E_GEN_FIXTURES] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
