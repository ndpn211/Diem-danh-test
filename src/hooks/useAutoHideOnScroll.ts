import { RefObject, useEffect, useRef, useState } from 'react';

/**
 * Tracks scroll direction with rAF throttling, anti-jitter threshold, and toggle cooldown
 * so collapsing/expanding a sticky bar never re-triggers scroll jitter.
 * Supports either window scroll or an internal scrollable container via `containerRef`.
 */
export function useAutoHideOnScroll(
  enabled: boolean,
  options?: {
    threshold?: number;
    topOffset?: number;
    cooldownMs?: number;
    containerRef?: RefObject<HTMLElement | null>;
  }
): boolean {
  const threshold = options?.threshold ?? 18;
  const topOffset = options?.topOffset ?? 24;
  const cooldownMs = options?.cooldownMs ?? 220;
  const containerRef = options?.containerRef;
  const [hidden, setHidden] = useState(false);
  const hiddenRef = useRef(false);
  const lastYRef = useRef(0);
  const lastToggleRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      if (hiddenRef.current) {
        hiddenRef.current = false;
        setHidden(false);
      }
      return;
    }

    const el = containerRef?.current ?? null;
    const getScrollY = () => Math.max(0, el ? el.scrollTop : window.scrollY || 0);
    const target: HTMLElement | Window = el ?? window;

    lastYRef.current = getScrollY();
    lastToggleRef.current = 0;
    let ticking = false;

    const commitHidden = (nextHidden: boolean, now: number) => {
      if (nextHidden === hiddenRef.current) return;
      hiddenRef.current = nextHidden;
      lastToggleRef.current = now;
      setHidden(nextHidden);
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;

      window.requestAnimationFrame(() => {
        const currentY = getScrollY();
        const diff = currentY - lastYRef.current;
        const now = performance.now();
        const inCooldown = now - lastToggleRef.current < cooldownMs;

        if (currentY <= topOffset) {
          commitHidden(false, now);
        } else if (!inCooldown) {
          if (diff > threshold) {
            commitHidden(true, now);
          } else if (diff < -threshold) {
            commitHidden(false, now);
          }
        }

        lastYRef.current = currentY;
        ticking = false;
      });
    };

    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [enabled, threshold, topOffset, cooldownMs, containerRef]);

  return hidden;
}
