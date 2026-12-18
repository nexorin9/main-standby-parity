/**
 * Electron 主进程入口（task 13 / 53）。
 *
 * 托盘菜单走 IPC 调同一个批次内核；调度器、目录事件、崩溃恢复也共用 trigger()。
 * electron 依赖运行时动态加载，未安装时明确报错退出，不静默降级成窗口模式。
 */
import { watch, type FSWatcher } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { TRAY_MENU, tooltipText, type TrayTooltipData } from './tray.ts';
import {
  decideTrigger, isDue, scheduleKey, visibleFailedBatches,
  type SchedulerConfig, type TriggerReason,
} from './scheduler.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

export interface BatchRefState {
  batchRef: string;
  state: string;
}

export interface MainProcessDeps {
  /** 批次内核入口：与 CLI replay 共用同一函数。 */
  runBatch: (reason: TriggerReason) => Promise<{ batchRef: string; newDiffs: number }>;
  config: SchedulerConfig;
  getTooltip: () => TrayTooltipData;
  /** 崩溃恢复用：从 SQLite 扫描未收口批次。 */
  listBatches?: () => BatchRefState[];
  /** 结构化日志（主进程写文件 / 界面订阅同一条）。 */
  onLog?: (entry: { code: string; detail: string; reason?: TriggerReason }) => void;
}

export interface RuntimeStatus {
  running: boolean;
  lastScheduleKey: string;
  pendingEvents: string[];
  unfinished: string[];
}

/** 供 CLI / 测试复用的主进程装配（不含 electron 调用）。 */
export function createRuntime(deps: MainProcessDeps) {
  let running = false;
  let lastScheduleKey = '';
  let pendingEvents: string[] = [];
  let lastChangeAt: number | null = null;
  let eventTimer: ReturnType<typeof setTimeout> | null = null;

  const log = (code: string, detail: string, reason?: TriggerReason) => {
    deps.onLog?.({ code, detail, reason });
  };

  async function trigger(reason: TriggerReason): Promise<{ ok: boolean; detail: string }> {
    const key = scheduleKey(new Date(), deps.config.dailyAt);
    const decision = decideTrigger(reason, running, lastScheduleKey, key);
    if (!decision.accept) {
      log(decision.code ?? 'E_TRIGGER_REJECTED', decision.detail, reason);
      return { ok: false, detail: decision.detail };
    }
    running = true;
    if (reason === 'scheduled') lastScheduleKey = key;
    log('I_BATCH_START', `触发跑批：${reason}`, reason);
    try {
      const result = await deps.runBatch(reason);
      const detail = `${result.batchRef}：${result.newDiffs} 条差异`;
      log('I_BATCH_DONE', detail, reason);
      return { ok: true, detail };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      log('E_BATCH_FAILED', detail, reason);
      return { ok: false, detail };
    } finally {
      running = false;
    }
  }

  function tick(now: Date): Promise<{ ok: boolean; detail: string }> | null {
    if (isDue(now, deps.config.dailyAt, lastScheduleKey)) return trigger('scheduled');
    return null;
  }

  /** 目录新增文件：防抖合并短时间多次变更，只触发一次增量对拍。 */
  function noteDirectoryChange(path: string, nowMs = Date.now()): void {
    if (!pendingEvents.includes(path)) pendingEvents.push(path);
    if (lastChangeAt !== null && nowMs - lastChangeAt >= deps.config.debounceMs) {
      void flushEvents();
      return;
    }
    lastChangeAt = nowMs;
    if (eventTimer) clearTimeout(eventTimer);
    eventTimer = setTimeout(() => { void flushEvents(); }, deps.config.debounceMs);
  }

  async function flushEvents(): Promise<{ ok: boolean; detail: string } | null> {
    if (eventTimer) { clearTimeout(eventTimer); eventTimer = null; }
    lastChangeAt = null;
    if (pendingEvents.length === 0) return null;
    const paths = [...pendingEvents];
    pendingEvents = [];
    log('I_DIR_EVENT', `合并 ${paths.length} 个目录变更`, 'event');
    return trigger('event');
  }

  /** 崩溃恢复：扫描未收口批次，按续跑语义接上；失败批次不吞掉。 */
  async function recover(): Promise<Array<{ ok: boolean; detail: string }>> {
    const batches = deps.listBatches?.() ?? [];
    const failed = visibleFailedBatches(batches);
    if (failed.length > 0) log('E_BATCH_UNFINISHED', `未收口批次可见：${failed.join('、')}`);
    const results: Array<{ ok: boolean; detail: string }> = [];
    for (const batch of batches) {
      if (batch.state !== 'error' && batch.state !== 'interrupted' && batch.state !== 'running') continue;
      results.push(await trigger('recovery'));
    }
    return results;
  }

  function status(): RuntimeStatus {
    return {
      running,
      lastScheduleKey,
      pendingEvents: [...pendingEvents],
      unfinished: visibleFailedBatches(deps.listBatches?.() ?? []),
    };
  }

  function dispose(): void {
    if (eventTimer) clearTimeout(eventTimer);
    eventTimer = null;
  }

  const ipcHandlers: Record<string, () => Promise<{ ok: boolean; detail: string }>> = {
    'batch:run': () => trigger('manual'),
    'batch:recovery': () => recover().then((rs) => rs[0] ?? { ok: true, detail: '无未收口批次' }),
  };

  return {
    trigger, tick, noteDirectoryChange, flushEvents, recover, status, dispose,
    trayMenu: TRAY_MENU,
    ipcHandlers,
    tooltip: () => tooltipText(deps.getTooltip()),
  };
}

/** 监听投递目录；返回关闭函数。事件只交给 runtime，不另开跑批路径。 */
export function watchInbox(root: string, runtime: ReturnType<typeof createRuntime>): () => void {
  const watcher: FSWatcher = watch(root, { recursive: true }, (_event, filename) => {
    if (filename) runtime.noteDirectoryChange(join(root, String(filename)));
  });
  return () => watcher.close();
}

/** 运行时可选依赖的最小结构；不引入 electron 类型包也能通过严格类型检查。 */
interface ElectronLike {
  app: {
    whenReady(): Promise<void>;
    quit(): void;
    on(event: string, listener: () => void): void;
  };
  Tray: new (icon: unknown) => {
    setContextMenu(menu: unknown): void;
    setToolTip(text: string): void;
  };
  Menu: { buildFromTemplate(template: Array<{ label: string; click: () => void }>): unknown };
  BrowserWindow: new (options: Record<string, unknown>) => {
    loadFile(path: string): Promise<void>;
    show(): void;
  };
  nativeImage: { createEmpty(): unknown };
  ipcMain: { handle(channel: string, listener: () => unknown): void };
}

/** electron 可用时启动托盘 + 定时器；否则打印提示并退出（不静默失败）。 */
export async function startElectron(deps: MainProcessDeps): Promise<void> {
  const moduleName = 'electron';
  let electron: ElectronLike;
  try {
    electron = (await import(moduleName)) as ElectronLike;
  } catch {
    console.error('[E_ELECTRON_MISSING] 本执行环境未安装 electron；托盘常驻需在部署机安装后启动。CLI 排障通道仍可用。');
    return;
  }
  const runtime = createRuntime(deps);
  const app = electron.app;
  const { Tray, Menu, BrowserWindow, nativeImage, ipcMain } = electron;
  await app.whenReady();
  const win = new BrowserWindow({
    width: 1440, height: 900, webPreferences: { preload: join(HERE, 'preload.cjs') },
  });
  await win.loadFile(join(HERE, '..', '..', 'dist', 'renderer', 'index.html'));

  const tray = new Tray(nativeImage.createEmpty());
  const contextMenu = Menu.buildFromTemplate(TRAY_MENU.map((item) => ({
    label: item.label,
    click: () => {
      if (item.action === 'run-now') void runtime.trigger('manual');
      else if (item.action === 'open-window') win.show();
      else app.quit();
    },
  })));
  tray.setContextMenu(contextMenu);
  tray.setToolTip(runtime.tooltip());

  for (const [channel, handler] of Object.entries(runtime.ipcHandlers)) {
    ipcMain.handle(channel, () => handler());
  }

  const timer = setInterval(() => { void runtime.tick(new Date()); }, 60_000);
  const stopWatch = watchInbox(process.env.DR_INBOX_DIR ?? './dr-inbox', runtime);
  void runtime.recover();
  app.on('before-quit', () => {
    clearInterval(timer);
    stopWatch();
    runtime.dispose();
  });
}
