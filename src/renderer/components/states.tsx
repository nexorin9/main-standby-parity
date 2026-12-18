/**
 * 三态：加载 / 空 / 错。
 *
 * 核查类产品的界面质量基本由这三态决定 ——
 * 「今天没有差异」「某个来源连不上」「正在跑」都得能看，且都得给出下一步动作。
 */

import { Icon } from './icons.tsx';

export interface LoadingPanelProps {
  /** 已完成的条目数（骨架里给固定进度）。 */
  done: number;
  total: number;
}

/** 加载态：骨架行 + 进度条 + 逐项轨迹提示。 */
export function LoadingPanel({ done, total }: LoadingPanelProps) {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div class="loading-caption">
        <span class="spinner">
          <Icon name="loader" size="sm" />
        </span>
        正在对拍：已处理 {done} / {total} 项（{percent}%）· 灾备站配置库来源待重试
      </div>
      <div class="progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div class="progress-bar" style={`--progress:${percent}%`} />
      </div>
      <div class="loading-rows">
        {Array.from({ length: 8 }, (_, index) => (
          <div class="skeleton-row" key={index}>
            <div class="skeleton-bar skeleton-bar--sm" />
            <div class="skeleton-bar skeleton-bar--lg" />
            <div class="skeleton-bar skeleton-bar--md" />
            <div class="skeleton-bar skeleton-bar--md" />
            <div class="skeleton-bar skeleton-bar--xs" />
          </div>
        ))}
      </div>
    </div>
  );
}

export interface EmptyPanelProps {
  onRun: () => void;
}

/** 空态：今天没有差异 —— 也要给下一步动作，不能只说一句「无数据」。 */
export function EmptyPanel({ onRun }: EmptyPanelProps) {
  return (
    <div class="state-block">
      <span class="state-block__icon">
        <Icon name="inbox" size="lg" />
      </span>
      <h3 class="state-block__title">本批次没有发现口径差异</h3>
      <p class="state-block__desc">
        两个站点的主备配置在已覆盖的配置项上逐项一致。注意：本结论只覆盖本次取数成功且已参与对拍的来源，
        失败来源会在批次状态条上单独列出，不计入本结论。
      </p>
      <button type="button" class="btn btn--secondary" onClick={onRun}>
        <Icon name="refresh" size="sm" />
        立即重跑一次全量对拍
      </button>
    </div>
  );
}

export interface ErrorPanelProps {
  code: string;
  title: string;
  desc: string;
  hints: string[];
  onRetry: () => void;
}

/** 错态：错误码 + 可执行处置建议，不是一句「失败了」。 */
export function ErrorPanel({ code, title, desc, hints, onRetry }: ErrorPanelProps) {
  return (
    <div class="state-block state-block--error">
      <span class="state-block__icon">
        <Icon name="alert" size="lg" />
      </span>
      <h3 class="state-block__title">{title}</h3>
      <span class="error-code">{code}</span>
      <p class="state-block__desc">{desc}</p>
      <ul class="error-hints">
        {hints.map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
      <button type="button" class="btn btn--secondary" onClick={onRetry}>
        <Icon name="refresh" size="sm" />
        重试该来源
      </button>
    </div>
  );
}
