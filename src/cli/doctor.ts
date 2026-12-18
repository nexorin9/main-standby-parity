/**
 * CLI 排障通道：doctor（task 54）。
 *
 * 逐项检查来源连通、凭据位存在性、模型端点握手、SQLite 可写、投递目录可读；
 * 每项都有通过 / 失败与可执行处置建议，输出结构化 JSON 行，退出码非 0 表示有失败项。
 * 这里只读，不启动跑批、不写业务数据。
 */
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { openDb } from '../core/ledger/db.ts';
import { configFromEnv, ModelGateway, type ModelFetch } from '../core/model/gateway.ts';

export interface DoctorCheck {
  item: string;
  ok: boolean;
  skipped: boolean;
  detail: string;
  suggestion: string;
  code: string;
}

export interface DoctorInput {
  env?: Record<string, string | undefined>;
  inboxDir?: string;
  dbPath?: string;
  fetchImpl?: ModelFetch;
  /** 测试注入：不真的连模型端点。 */
  modelHealth?: (baseUrl: string, apiKey: string) => Promise<{ ok: boolean; detail: string }>;
  vendorHealth?: (baseUrl: string, token: string) => Promise<{ ok: boolean; detail: string }>;
}

const OK = 'I_DOCTOR_OK';
const FAIL = 'E_DOCTOR_CHECK';

function check(item: string, detail: string, suggestion = '', code = OK): DoctorCheck {
  return { item, ok: code === OK, skipped: false, detail, suggestion, code };
}

function skipped(item: string, detail: string): DoctorCheck {
  return { item, ok: true, skipped: true, detail, suggestion: '', code: 'I_DOCTOR_SKIP' };
}

function fail(item: string, detail: string, suggestion: string, code = FAIL): DoctorCheck {
  return { item, ok: false, skipped: false, detail, suggestion, code: `${FAIL}_${code}` };
}

/** Node 运行时门槛：代码直接使用 node:sqlite 与类型擦除，低于 22 会在启动期失败。 */
export function checkRuntime(nodeVersion = process.versions.node): DoctorCheck {
  const major = Number(nodeVersion.split('.')[0] ?? '0');
  return major >= 22
    ? check('运行时', `Node ${nodeVersion} ≥ 22，支持 node:sqlite 与 TypeScript 类型擦除`)
    : fail('运行时', `Node ${nodeVersion} < 22`, '升级到 Node 22 或更高版本后重试', 'RUNTIME');
}

/** 凭据位只查存在性，绝不回显值。 */
export function checkCredentials(env: Record<string, string | undefined>): DoctorCheck[] {
  const required = ['MODEL_BASE_URL', 'MODEL_API_KEY', 'MODEL_NAME', 'ITSM_BASE_URL', 'ITSM_TOKEN'];
  const missing = required.filter((key) => !env[key]);
  const checks = [check('凭据位', required.map((k) => `${k}=${env[k] ? '已设置' : '缺失'}`).join(' · '))];
  if (missing.length > 0) {
    checks[0] = fail('凭据位', `缺失 ${missing.join('、')}`, '按 .env.example 注入环境变量；值不进日志', 'CREDENTIAL');
  }
  const vendorOn = Boolean(env.VENDOR_CONSOLE_BASE_URL);
  checks.push(vendorOn
    ? (env.VENDOR_CONSOLE_TOKEN
      ? check('厂商配置台凭据', 'VENDOR_CONSOLE_TOKEN 已设置')
      : fail('厂商配置台凭据', '已配置地址但缺令牌', '注入 VENDOR_CONSOLE_TOKEN 或关闭厂商取数', 'VENDOR_TOKEN'))
    : skipped('厂商配置台凭据', '未启用厂商取数形态'));
  return checks;
}

async function checkInbox(path: string): Promise<DoctorCheck> {
  try {
    const info = await stat(path);
    return info.isDirectory()
      ? check('投递目录', `${path} 可读（目录）`)
      : fail('投递目录', `${path} 不是目录`, '指向 dr-inbox 根目录，其下按 <站点>/<日期>/ 分层', 'INBOX_TYPE');
  } catch (error) {
    return fail('投递目录', `${path} 不可读：${error instanceof Error ? error.message : String(error)}`,
      '确认目录存在且运行账号有读权限；对照 config/local.example.json', 'INBOX');
  }
}

async function checkSqlite(dbPath?: string): Promise<DoctorCheck> {
  let dir = '';
  try {
    if (!dbPath) dir = await mkdtemp(join(tmpdir(), 'msp-doctor-'));
    const target = dbPath ?? join(dir, 'state.db');
    const db = openDb({ path: target });
    try {
      db.prepare('SELECT 1 AS ok').get();
    } finally {
      db.close();
    }
    return check('SQLite 台账', dbPath ? `${target} 可建表可查询` : `${target} 临时库可建表可查询（正式库由 MSP_STATE_DIR 指定）`);
  } catch (error) {
    return fail('SQLite 台账', error instanceof Error ? error.message : String(error),
      '检查 MSP_STATE_DIR 指向的目录是否可写；确认 Node 版本 ≥ 22', 'SQLITE');
  } finally {
    if (!dbPath && dir) await rm(dir, { recursive: true, force: true });
  }
}

async function checkModel(
  env: Record<string, string | undefined>,
  fetchImpl: ModelFetch | undefined,
  injected?: DoctorInput['modelHealth'],
): Promise<DoctorCheck> {
  try {
    const cfg = configFromEnv(env);
    const health = injected
      ? await injected(cfg.baseUrl, cfg.apiKey)
      : await new ModelGateway(cfg, fetchImpl ?? fetch).healthCheck();
    return health.ok
      ? check('模型端点握手', `${cfg.baseUrl}/models 可达（HTTP 成功）`)
      : fail('模型端点握手', health.detail, '确认院内模型端点地址、令牌与网络可达性；失败不判差异', 'MODEL');
  } catch (error) {
    return fail('模型端点握手', error instanceof Error ? error.message : String(error),
      '补齐 MODEL_* 配置；模型不可达时本产品会拒判转人工，不会伪造结论', 'MODEL_CONFIG');
  }
}

async function checkVendor(
  env: Record<string, string | undefined>,
  injected?: DoctorInput['vendorHealth'],
): Promise<DoctorCheck> {
  const base = env.VENDOR_CONSOLE_BASE_URL;
  if (!base) return skipped('厂商配置台连通', '未启用厂商取数形态');
  const token = env.VENDOR_CONSOLE_TOKEN ?? '';
  if (!token) return fail('厂商配置台连通', '缺 VENDOR_CONSOLE_TOKEN', '补齐令牌或关闭厂商取数', 'VENDOR_TOKEN');
  if (!injected) {
    return check('厂商配置台连通', `${base} 已配置；连通性在正式跑批时由 adapter 验证（4xx 不重试）`);
  }
  const result = await injected(base, token);
  return result.ok ? check('厂商配置台连通', `${base} 可达`) : fail('厂商配置台连通', result.detail, '检查地址与令牌', 'VENDOR');
}

/** 逐项体检；不抛异常，失败以结构化结果返回。 */
export async function runDoctor(input: DoctorInput = {}): Promise<DoctorCheck[]> {
  const env = input.env ?? process.env;
  const inbox = input.inboxDir ?? env.DR_INBOX_DIR ?? './dr-inbox';
  const results: DoctorCheck[] = [
    checkRuntime(),
    ...checkCredentials(env),
    await checkInbox(inbox),
    await checkSqlite(input.dbPath),
    await checkModel(env, input.fetchImpl, input.modelHealth),
    await checkVendor(env, input.vendorHealth),
  ];
  return results;
}

/** 退出码：任一失败项 → 1；全部通过或跳过 → 0。 */
export function doctorExitCode(checks: DoctorCheck[]): number {
  return checks.some((c) => !c.ok) ? 1 : 0;
}

export function toJsonLine(c: DoctorCheck): string {
  return JSON.stringify({
    level: c.ok ? (c.skipped ? 'skip' : 'info') : 'error',
    code: c.code, item: c.item, ok: c.ok, detail: c.detail, ...(c.suggestion ? { suggestion: c.suggestion } : {}),
  });
}

export function toTextLine(c: DoctorCheck): string {
  const mark = c.skipped ? '-' : c.ok ? 'OK' : 'FAIL';
  return `${mark.padEnd(4)} ${c.item.padEnd(16)} ${c.detail}${c.suggestion ? `\n     处置：${c.suggestion}` : ''}`;
}

async function main(): Promise<void> {
  const checks = await runDoctor();
  for (const c of checks) console.log(toTextLine(c));
  console.log(`\n共 ${checks.length} 项：通过 ${checks.filter((c) => c.ok && !c.skipped).length} · 跳过 ${checks.filter((c) => c.skipped).length} · 失败 ${checks.filter((c) => !c.ok).length}`);
  process.exit(doctorExitCode(checks));
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(`[E_DOCTOR_FATAL] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
