/**
 * 响应式布局决策（纯函数，便于单测）。
 *
 * 断点与 Tailwind 默认值保持一致：
 *  - compact  < 768px   ：单列 + 抽屉式混音台
 *  - regular  < 1280px  ：双列，侧栏 296px
 *  - wide     >= 1280px ：双列，侧栏 318px
 */
export type LayoutMode = 'compact' | 'regular' | 'wide';

export const COMPACT_MAX = 768;
export const WIDE_MIN = 1280;

export function layoutModeForWidth(width: number): LayoutMode {
  const w = Number.isFinite(width) ? Math.max(0, width) : WIDE_MIN;
  if (w < COMPACT_MAX) return 'compact';
  if (w < WIDE_MIN) return 'regular';
  return 'wide';
}

/** 侧栏是否常驻（compact 时改为抽屉） */
export function isSidebarDocked(mode: LayoutMode): boolean {
  return mode !== 'compact';
}

/** 侧栏宽度（px） */
export function sidebarWidth(mode: LayoutMode): number {
  return mode === 'wide' ? 318 : 296;
}

/** 紧凑模式下用带文字的视图切换条，桌面端用极简点阵 */
export function showLabeledViewTabs(mode: LayoutMode): boolean {
  return mode === 'compact';
}

/** 紧凑模式下页边距更小 */
export function canvasPadding(mode: LayoutMode): { x: number; y: number } {
  return mode === 'compact' ? { x: 12, y: 8 } : { x: 16, y: 14 };
}
