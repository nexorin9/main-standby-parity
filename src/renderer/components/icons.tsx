/**
 * 图标集：Lucide 线性图标的内联 SVG 片段。
 *
 * 纪律：图标一律走内联 SVG + currentColor，**不使用 emoji**，
 * 也不引入图标字体（字体图标在 Electron 打包后最容易掉字形）。
 */

export type IconName =
  | 'play'
  | 'refresh'
  | 'alert'
  | 'inbox'
  | 'loader'
  | 'check'
  | 'file'
  | 'compare'
  | 'close'
  | 'search'
  | 'database'
  | 'clock'
  | 'shield'
  | 'sliders'
  | 'lock'
  | 'layers';

interface Glyph {
  paths?: string[];
  circles?: Array<[number, number, number]>;
}

const GLYPHS: Record<IconName, Glyph> = {
  play: { paths: ['M6 3.5 19.5 12 6 20.5z'] },
  refresh: {
    paths: [
      'M21 12a9 9 0 1 1-2.64-6.36',
      'M21 3v5h-5',
    ],
  },
  alert: {
    paths: [
      'm21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
      'M12 9v4',
      'M12 17h.01',
    ],
  },
  inbox: {
    paths: [
      'M22 12h-6l-2 3h-4l-2-3H2',
      'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
    ],
  },
  loader: { paths: ['M21 12a9 9 0 1 1-6.22-8.56'] },
  check: {
    paths: ['M22 11.08V12a10 10 0 1 1-5.93-9.14', 'm9 11 3 3L22 4'],
  },
  file: {
    paths: [
      'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
      'M14 2v4a2 2 0 0 0 2 2h4',
      'M10 9H8',
      'M16 13H8',
      'M16 17H8',
    ],
  },
  compare: {
    paths: ['m16 3 4 4-4 4', 'M20 7H4', 'm8 21-4-4 4-4', 'M4 17h16'],
  },
  close: { paths: ['M18 6 6 18', 'm6 6 12 12'] },
  search: { paths: ['m21 21-4.34-4.34'], circles: [[11, 11, 8]] },
  database: {
    paths: ['M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5', 'M3 12c0 1.66 4 3 9 3s9-1.34 9-3'],
    circles: [[12, 5, 3]],
  },
  clock: { paths: ['M12 6v6l4 2'], circles: [[12, 12, 10]] },
  shield: {
    paths: [
      'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
      'm9 12 2 2 4-4',
    ],
  },
  sliders: {
    paths: [
      'M21 4H14',
      'M10 4H3',
      'M21 12H12',
      'M8 12H3',
      'M21 20H16',
      'M12 20H3',
      'M14 2v4',
      'M10 10v4',
      'M16 18v4',
    ],
  },
  lock: {
    paths: [
      'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z',
      'M8 11V7a4 4 0 0 1 8 0v4',
    ],
  },
  layers: {
    paths: ['m12 2 9 5-9 5-9-5 9-5z', 'm3 12 9 5 9-5', 'm3 17 9 5 9-5'],
  },
};

export interface IconProps {
  name: IconName;
  /** 尺寸档位：sm / md / lg，对应 tokens 里的字号阶梯。 */
  size?: 'sm' | 'md' | 'lg';
  /** 额外的类名，便于在容器上定位。 */
  className?: string;
}

/**
 * 内联 SVG 图标。尺寸一律走 CSS 类（令牌换算），
 * 颜色走 currentColor —— 换主题时不需要重新生成图标。
 */
export function Icon({ name, size = 'sm', className }: IconProps) {
  const glyph = GLYPHS[name] ?? {};
  const classes = ['icon', `icon--${size}`, className].filter(Boolean).join(' ');
  return (
    <svg
      class={classes}
      width="100%"
      height="100%"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {glyph.paths?.map((d) => <path key={d} d={d} />)}
      {glyph.circles?.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}-${r}`} cx={cx} cy={cy} r={r} />
      ))}
    </svg>
  );
}
