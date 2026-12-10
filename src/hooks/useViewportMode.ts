import { useEffect, useState } from 'react';
import { layoutModeForWidth, LayoutMode } from '../utils/responsive';

/**
 * 监听视口宽度，返回 compact / regular / wide 三档布局模式。
 * 只做布局决策，不参与音乐逻辑，便于在组件里按档位切换 DOM 结构。
 */
export function useViewportMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(() =>
    layoutModeForWidth(typeof window === 'undefined' ? 1280 : window.innerWidth)
  );

  useEffect(() => {
    const onResize = () => setMode(layoutModeForWidth(window.innerWidth));
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return mode;
}
