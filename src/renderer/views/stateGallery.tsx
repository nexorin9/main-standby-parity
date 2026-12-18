/**
 * 状态样例页（?view=gallery）—— 七态一屏可见。
 *
 * 为什么单独开一页：悬停、按下、焦点这三态靠真机操作很难一次截全，
 * 状态样例页用 data-state 强制态把七种画面并排摆出来，
 * 既是给后续功能任务的容器契约，也是验收时的截图凭据。
 *
 * 骨架阶段：不接业务逻辑。
 */

import type { ComponentChildren } from 'preact';
import { Icon } from '../components/icons.tsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from '../components/states.tsx';
import { SKELETON_ERROR } from '../data/skeletonFixtures.ts';

function GalleryItem({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="gallery__item">
      <span class="gallery__item-label">{label}</span>
      {children}
    </div>
  );
}

export function StateGallery() {
  return (
    <div class="app-shell">
      <header class="app-header">
        <div class="app-header__brand">
          <span class="app-header__title">主备配置对照系统</span>
          <span class="app-header__env">状态样例页 · 七态齐备</span>
        </div>
        <div class="app-header__spacer" />
        <a class="btn btn--secondary" href="./">
          返回工作台
        </a>
      </header>

      <div class="gallery">
        <section class="gallery__section">
          <h2 class="gallery__section-title">按钮：默认 / 悬停 / 按下 / 焦点可见 / 禁用 / 加载</h2>
          <div class="gallery__row">
            <GalleryItem label="默认">
              <button type="button" class="btn btn--primary">
                立即跑批
              </button>
            </GalleryItem>
            <GalleryItem label="悬停">
              <button type="button" class="btn btn--primary" data-state="hover">
                立即跑批
              </button>
            </GalleryItem>
            <GalleryItem label="按下">
              <button type="button" class="btn btn--primary" data-state="active">
                立即跑批
              </button>
            </GalleryItem>
            <GalleryItem label="焦点可见">
              <button type="button" class="btn btn--primary" data-state="focus">
                立即跑批
              </button>
            </GalleryItem>
            <GalleryItem label="禁用">
              <button type="button" class="btn btn--primary" disabled>
                立即跑批
              </button>
            </GalleryItem>
            <GalleryItem label="加载">
              <button type="button" class="btn btn--primary btn--loading" aria-busy="true">
                <span class="spinner">
                  <Icon name="loader" size="sm" />
                </span>
                跑批中
              </button>
            </GalleryItem>
            <GalleryItem label="次要 / 幽灵">
              <button type="button" class="btn btn--secondary">
                归类筛选
              </button>
              <button type="button" class="btn btn--ghost">
                取消
              </button>
            </GalleryItem>
          </div>
        </section>

        <section class="gallery__section">
          <h2 class="gallery__section-title">输入框：默认 / 焦点 / 错误 / 禁用</h2>
          <div class="gallery__row">
            <GalleryItem label="默认">
              <div class="field">
                <label class="field__label" for="field-default">
                  投递目录
                </label>
                <input id="field-default" class="field__input" placeholder="dr-inbox/<站点>/<日期>/" />
              </div>
            </GalleryItem>
            <GalleryItem label="焦点可见">
              <div class="field">
                <label class="field__label" for="field-focus">
                  投递目录
                </label>
                <input
                  id="field-focus"
                  class="field__input"
                  data-state="focus"
                  value="dr-inbox/standby/2026-11-22/"
                />
              </div>
            </GalleryItem>
            <GalleryItem label="错误">
              <div class="field">
                <label class="field__label" for="field-error">
                  投递目录
                </label>
                <input id="field-error" class="field__input" data-invalid="true" value="dr-inbox/standby" />
                <span class="field__hint field__hint--error">目录不存在：跑批时该来源会被标为不可用</span>
              </div>
            </GalleryItem>
            <GalleryItem label="禁用">
              <div class="field">
                <label class="field__label" for="field-disabled">
                  投递目录
                </label>
                <input id="field-disabled" class="field__input" value="dr-inbox/standby/2026-11-22/" disabled />
                <span class="field__hint">由每日调度器写入</span>
              </div>
            </GalleryItem>
          </div>
        </section>

        <section class="gallery__section">
          <h2 class="gallery__section-title">依据行角标与状态小片</h2>
          <div class="gallery__row">
            <GalleryItem label="角标 默认">
              <button type="button" class="basis-badge">
                主 L11
              </button>
            </GalleryItem>
            <GalleryItem label="角标 悬停">
              <button type="button" class="basis-badge" data-state="hover">
                主 L11
              </button>
            </GalleryItem>
            <GalleryItem label="角标 按下">
              <button type="button" class="basis-badge" data-state="active">
                主 L11
              </button>
            </GalleryItem>
            <GalleryItem label="角标 选中">
              <button type="button" class="basis-badge" aria-pressed="true">
                主 L11
              </button>
            </GalleryItem>
            <GalleryItem label="归类">
              <span class="chip chip--danger">
                <span class="chip__dot" />
                漏同步
              </span>
              <span class="chip chip--warning">
                <span class="chip__dot" />
                故意不同
              </span>
              <span class="chip chip--info">
                <span class="chip__dot" />
                待确认
              </span>
              <span class="chip chip--success">
                <span class="chip__dot" />
                已销号
              </span>
            </GalleryItem>
          </div>
        </section>

        <section class="gallery__section">
          <h2 class="gallery__section-title">表格行：默认 / 悬停 / 选中</h2>
          <table class="gallery__table">
            <thead>
              <tr>
                <th scope="col">依据行</th>
                <th scope="col">差异项</th>
                <th scope="col">归类</th>
                <th scope="col">状态</th>
                <th scope="col" data-numeric="true">
                  复拍次数
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <span class="basis-badges">
                    <button type="button" class="basis-badge">
                      主 L11
                    </button>
                    <button type="button" class="basis-badge">
                      备 L12
                    </button>
                  </span>
                </td>
                <td>默认行</td>
                <td>
                  <span class="chip chip--danger">
                    <span class="chip__dot" />
                    漏同步
                  </span>
                </td>
                <td>
                  <span class="chip chip--info">
                    <span class="chip__dot" />
                    待确认
                  </span>
                </td>
                <td data-numeric="true">0</td>
              </tr>
              <tr data-state="hover">
                <td>
                  <span class="basis-badges">
                    <button type="button" class="basis-badge">
                      主 L24
                    </button>
                    <button type="button" class="basis-badge">
                      备 L24
                    </button>
                  </span>
                </td>
                <td>悬停行</td>
                <td>
                  <span class="chip chip--warning">
                    <span class="chip__dot" />
                    故意不同
                  </span>
                </td>
                <td>
                  <span class="chip chip--success">
                    <span class="chip__dot" />
                    已销号
                  </span>
                </td>
                <td data-numeric="true">2</td>
              </tr>
              <tr class="diff-row" data-selected="true" data-kind="漏同步">
                <td>
                  <span class="basis-badges">
                    <button type="button" class="basis-badge" aria-pressed="true">
                      主 L18
                    </button>
                    <button type="button" class="basis-badge" aria-pressed="true">
                      备 L18
                    </button>
                  </span>
                </td>
                <td>选中行</td>
                <td>
                  <span class="chip chip--danger">
                    <span class="chip__dot" />
                    漏同步
                  </span>
                </td>
                <td>
                  <span class="chip chip--warning">
                    <span class="chip__dot" />
                    已确认
                  </span>
                </td>
                <td data-numeric="true">3</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="gallery__section">
          <h2 class="gallery__section-title">三态：加载 / 空 / 错</h2>
          <div class="gallery__row gallery__row--stretch">
            <div class="panel gallery__col">
              <LoadingPanel done={1180} total={2044} />
            </div>
            <div class="panel gallery__col">
              <EmptyPanel onRun={() => undefined} />
            </div>
            <div class="panel gallery__col">
              <ErrorPanel
                code={SKELETON_ERROR.code}
                title={SKELETON_ERROR.title}
                desc={SKELETON_ERROR.desc}
                hints={SKELETON_ERROR.hints}
                onRetry={() => undefined}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
