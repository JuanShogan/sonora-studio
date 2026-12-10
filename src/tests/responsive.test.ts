import { describe, expect, it } from 'vitest';
import {
  COMPACT_MAX,
  canvasPadding,
  isSidebarDocked,
  layoutModeForWidth,
  showLabeledViewTabs,
  sidebarWidth,
  WIDE_MIN,
} from '../utils/responsive';

describe('Responsive layout decisions', () => {
  it('maps widths to the three layout modes at the Tailwind breakpoints', () => {
    expect(layoutModeForWidth(360)).toBe('compact');
    expect(layoutModeForWidth(COMPACT_MAX - 1)).toBe('compact');
    expect(layoutModeForWidth(COMPACT_MAX)).toBe('regular');
    expect(layoutModeForWidth(WIDE_MIN - 1)).toBe('regular');
    expect(layoutModeForWidth(WIDE_MIN)).toBe('wide');
    expect(layoutModeForWidth(1920)).toBe('wide');
  });

  it('docks the sidebar except on compact screens', () => {
    expect(isSidebarDocked('compact')).toBe(false);
    expect(isSidebarDocked('regular')).toBe(true);
    expect(isSidebarDocked('wide')).toBe(true);
  });

  it('widens the sidebar on large screens', () => {
    expect(sidebarWidth('compact')).toBe(296);
    expect(sidebarWidth('regular')).toBe(296);
    expect(sidebarWidth('wide')).toBe(318);
  });

  it('uses labeled view tabs only on phones', () => {
    expect(showLabeledViewTabs('compact')).toBe(true);
    expect(showLabeledViewTabs('regular')).toBe(false);
  });

  it('tightens canvas padding on compact screens', () => {
    expect(canvasPadding('compact')).toEqual({ x: 12, y: 8 });
    expect(canvasPadding('wide')).toEqual({ x: 16, y: 14 });
  });

  it('falls back to wide for invalid widths', () => {
    expect(layoutModeForWidth(Number.NaN)).toBe('wide');
    expect(layoutModeForWidth(-100)).toBe('compact');
  });
});
