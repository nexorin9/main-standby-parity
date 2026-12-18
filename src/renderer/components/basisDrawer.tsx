/**
 * 依据行抽屉：差异条目点开后，右侧滑出两侧带行号的原始片段。
 *
 * 这是本产品最关键的一下 —— 「差异」必须能当场翻到原文，
 * 否则它只是又一张需要人工再核一遍的表。
 *
 * 骨架阶段只做呈现：原文片段来自静态夹具，差异值的高亮位置由两侧文本逐段比对得出。
 */

import {
  SKELETON_SOURCE_MAIN,
  SKELETON_SOURCE_STANDBY,
  type SkeletonDiffRow,
} from '../data/skeletonFixtures.ts';
import { Icon } from './icons.tsx';

export interface BasisDrawerProps {
  row: SkeletonDiffRow | null;
  /** 当前聚焦的一侧：主站 / 灾备站。 */
  site: 'main' | 'standby';
  onClose: () => void;
  /** 真实来源引用（注入时来自 source_ref）；缺省用骨架占位。 */
  sourceMain?: string;
  sourceStandby?: string;
}

/** 逐段比对两侧原文行，返回第一处不同段的下标；完全相同返回 -1。 */
function firstDifferentSegment(mainRaw: string, standbyRaw: string): number {
  const left = mainRaw.split(' | ');
  const right = standbyRaw.split(' | ');
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    if (left[i] !== right[i]) return i;
  }
  return -1;
}

/** 把原文行按段渲染，差异段用 mark 高亮。 */
function RawLine({ raw, highlightAt }: { raw: string; highlightAt: number }) {
  const parts = raw.split(' | ');
  return (
    <>
      {parts.map((part, index) =>
        index === highlightAt ? (
          <mark key={`${part}-${index}`}>{part}</mark>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

export function BasisDrawer({ row, site, onClose, sourceMain = SKELETON_SOURCE_MAIN, sourceStandby = SKELETON_SOURCE_STANDBY }: BasisDrawerProps) {
  if (!row) return null;

  const highlightAt = firstDifferentSegment(row.mainRaw, row.standbyRaw);

  return (
    <aside class="drawer" aria-label="依据行抽屉">
      <div class="drawer__head">
        <div>
          <div class="drawer__title">{row.itemPath}</div>
          <div class="drawer__subtitle">
            {row.systemCode} · {row.systemName} · 差异编号 {row.diffId}
          </div>
        </div>
        <div class="app-header__spacer" />
        <button type="button" class="icon-btn" aria-label="关闭依据行抽屉" onClick={onClose}>
          <Icon name="close" size="md" />
        </button>
      </div>

      <div class="drawer__body">
        <section class="basis-block">
          <div class="basis-block__head">
            <Icon name="database" size="sm" />
            <span class="basis-block__site">主站</span>
            <span>{sourceMain}</span>
            <span class="basis-block__line">L{row.mainLine}</span>
          </div>
          <pre class="basis-block__code">
            <RawLine raw={row.mainRaw} highlightAt={highlightAt} />
          </pre>
        </section>

        <section class="basis-block">
          <div class="basis-block__head">
            <Icon name="database" size="sm" />
            <span class="basis-block__site">灾备站</span>
            <span>{sourceStandby}</span>
            <span class="basis-block__line">L{row.standbyLine}</span>
          </div>
          <pre class="basis-block__code">
            <RawLine raw={row.standbyRaw} highlightAt={highlightAt} />
          </pre>
        </section>

        <section class="basis-block">
          <div class="basis-block__head">
            <Icon name="file" size="sm" />
            <span class="basis-block__site">判定依据</span>
            <span class="basis-block__line">
              {row.ruleId} · {row.clause}
            </span>
          </div>
          <pre class="basis-block__code">
            {`规则 ${row.ruleId}（${row.clause}）
影响面：${row.impact}
依据行：主站 L${row.mainLine} / 灾备站 L${row.standbyLine}`}
          </pre>
        </section>
      </div>

      <div class="drawer__foot">
        <div class="classify-group" role="group" aria-label="归类">
          <button type="button" class="classify-option" aria-pressed="false">
            漏同步
          </button>
          <button type="button" class="classify-option" aria-pressed="false">
            故意不同
          </button>
          <button type="button" class="classify-option" aria-pressed="true">
            待确认
          </button>
        </div>
        <span class="drawer__foot-note">
          {site === 'main' ? '当前聚焦：主站原文行' : '当前聚焦：灾备站原文行'}
        </span>
      </div>
    </aside>
  );
}
