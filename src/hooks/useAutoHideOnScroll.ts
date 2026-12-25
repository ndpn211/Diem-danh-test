import { RefObject, useEffect, useRef, useState } from 'react';

/**
 * Tracks scroll direction with rAF throttling and an anti-jitter threshold.
 * Supports either window scroll or an internal scrollable container via `containerRef`.
 */
export function useAutoHideOnScroll(
  enabled: boolean,
  options?: {
    threshold?: number;
    topOffset?: number;
    containerRef?: RefObject<HTMLElement | null>;
  }
): boolean {
  const threshold = options?.threshold ?? 12;
  const topOffset = options?.topOffset ?? 24;
  const containerRef = options?.containerRef;
  const [hidden, setHidden] = useState(false);
  const lastYRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setHidden(false);
      return;
    }

    const el = containerRef?.current ?? null;
    const getScrollY = () => Math.max(0, el ? el.scrollTop : window.scrollY || 0);
    const target: HTMLElement | Window = el ?? window;

    lastYRef.current = getScrollY();
    let ticking = false;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;

      window.requestAnimationFrame(() => {
        const currentY = getScrollY();
        const diff = currentY - lastYRef.current;

        if (currentY <= topOffset) {
          setHidden(false);
        } else if (diff > threshold) {
          setHidden(true);
        } else if (diff < -threshold) {
          setHidden(false);
        }

        lastYRef.current = currentY;
        ticking = false;
      });
    };

    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [enabled, threshold, topOffset, containerRef]);

  return hidden;
}
