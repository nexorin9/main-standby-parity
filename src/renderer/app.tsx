/**
 * 渲染层入口。
 *
 * 两个画面：
 *   /            → 主屏工作台（差异清单是主角）
 *   /?view=gallery → 状态样例页（七态一屏可见，用于验收截图）
 *   /?state=loading|empty|error → 工作台的加载 / 空 / 错三态
 *   /?drawer=main|standby → 工作台并展开依据行抽屉（容器截图用）
 *
 * 骨架阶段只有容器与状态，判定逻辑由后续任务接入。
 */

import { StateGallery } from './views/stateGallery.tsx';
import { Workbench, type WorkbenchState } from './views/workbench.tsx';

function readWorkbenchState(): WorkbenchState {
  const forced = typeof window === 'undefined' ? undefined : window.__MSP_STATE__;
  if (forced === 'loading' || forced === 'empty' || forced === 'error' || forced === 'full') return forced;
  const raw = new URLSearchParams(globalThis.location.search).get('state');
  if (raw === 'loading' || raw === 'empty' || raw === 'error') return raw;
  return 'full';
}

function readDrawer(): 'main' | 'standby' | null {
  const forced = typeof window === 'undefined' ? undefined : window.__MSP_DRAWER__;
  if (forced === 'main' || forced === 'standby') return forced;
  const raw = new URLSearchParams(globalThis.location.search).get('drawer');
  if (raw === 'main' || raw === 'standby') return raw;
  return null;
}

export function App() {
  const view = new URLSearchParams(globalThis.location.search).get('view');
  if (view === 'gallery') return <StateGallery />;
  return <Workbench state={readWorkbenchState()} drawer={readDrawer()} />;
}
