/**
 * 托盘常驻（task 13 / 53）：Electron 主进程 + 系统托盘 + 菜单走 IPC 调同一批次内核。
 *
 * 本文件只描述菜单结构与气泡数据，实际 electron 依赖由主进程 index.ts 在运行时加载；
 * 这样测试可以在无 Electron 环境验证菜单定义与气泡内容。
 */

export type TrayMenuAction = 'run-now' | 'open-window' | 'quit';

export interface TrayMenuItem {
  label: string;
  action: TrayMenuAction;
  /** IPC 通道名（菜单项走 IPC 调同一批次内核，不写第二套逻辑）。 */
  ipcChannel: string;
}

export const TRAY_MENU: TrayMenuItem[] = [
  { label: '立即跑批', action: 'run-now', ipcChannel: 'batch:run' },
  { label: '打开窗口', action: 'open-window', ipcChannel: 'window:open' },
  { label: '退出', action: 'quit', ipcChannel: 'app:quit' },
];

export interface TrayTooltipData {
  state: 'idle' | 'running' | 'done' | 'error';
  newDiffCount?: number;
  pendingCount?: number;
  failedSourceCount?: number;
  progress?: { done: number; total: number };
}

/** 托盘气泡文案：悬停显示上次跑批结论或运行中进度。 */
export function tooltipText(data: TrayTooltipData): string {
  if (data.state === 'running' && data.progress) {
    return `今日对拍进行中：${data.progress.done}/${data.progress.total} 项`;
  }
  if (data.state === 'error') {
    return `今日对拍失败：${data.failedSourceCount ?? 0} 个来源未覆盖`;
  }
  if (data.state === 'done') {
    return `今日对拍已完成：新增差异 ${data.newDiffCount ?? 0} 条 · 待确认 ${data.pendingCount ?? 0} 条`;
  }
  return '主备配置对照系统 · 待跑批';
}
