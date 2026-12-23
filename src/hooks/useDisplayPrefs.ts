import { useCallback, useEffect, useState } from 'react';

export interface DisplayPreferences {
  fontScale: number; // 100..140, step 5
  compactMobile: boolean;
  shortMeetingLabels: boolean;
  stickyFirstCol: boolean;
  mobileFollowUpCards: boolean;
}

const STORAGE_KEY = 'diem_danh_tan_phu_display_v1';

export const MIN_FONT_SCALE = 100;
export const MAX_FONT_SCALE = 140;
export const DEFAULT_FONT_SCALE = 125;
export const FONT_SCALE_STEP = 5;

export const DEFAULT_DISPLAY_PREFS: DisplayPreferences = {
  fontScale: DEFAULT_FONT_SCALE,
  compactMobile: false,
  shortMeetingLabels: false,
  stickyFirstCol: true,
  mobileFollowUpCards: false,
};

function clampFontScale(val: number): number {
  const rounded = Math.round(val / FONT_SCALE_STEP) * FONT_SCALE_STEP;
  return Math.max(MIN_FONT_SCALE, Math.min(MAX_FONT_SCALE, rounded));
}

function loadPrefs(): DisplayPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    const parsed = JSON.parse(raw) as Partial<DisplayPreferences>;
    return {
      fontScale:
        typeof parsed.fontScale === 'number' && Number.isFinite(parsed.fontScale)
          ? clampFontScale(parsed.fontScale)
          : DEFAULT_DISPLAY_PREFS.fontScale,
      compactMobile:
        typeof parsed.compactMobile === 'boolean'
          ? parsed.compactMobile
          : DEFAULT_DISPLAY_PREFS.compactMobile,
      shortMeetingLabels:
        typeof parsed.shortMeetingLabels === 'boolean'
          ? parsed.shortMeetingLabels
          : DEFAULT_DISPLAY_PREFS.shortMeetingLabels,
      stickyFirstCol:
        typeof parsed.stickyFirstCol === 'boolean'
          ? parsed.stickyFirstCol
          : DEFAULT_DISPLAY_PREFS.stickyFirstCol,
      mobileFollowUpCards:
        typeof parsed.mobileFollowUpCards === 'boolean'
          ? parsed.mobileFollowUpCards
          : DEFAULT_DISPLAY_PREFS.mobileFollowUpCards,
    };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

export function useDisplayPrefs() {
  const [prefs, setPrefs] = useState<DisplayPreferences>(() => loadPrefs());

  useEffect(() => {
    const html = document.documentElement;
    html.style.fontSize = `${prefs.fontScale}%`;
    html.style.setProperty('--app-font-scale', String(prefs.fontScale / 100));
    html.dataset.density = prefs.compactMobile ? 'compact' : 'comfortable';
    html.dataset.fontScale = prefs.fontScale >= 135 ? 'large' : 'normal';
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota / private mode
    }
  }, [prefs]);

  const setFontScale = useCallback((next: number) => {
    setPrefs((prev) => ({ ...prev, fontScale: clampFontScale(next) }));
  }, []);

  const increaseFont = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      fontScale: clampFontScale(prev.fontScale + FONT_SCALE_STEP),
    }));
  }, []);

  const decreaseFont = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      fontScale: clampFontScale(prev.fontScale - FONT_SCALE_STEP),
    }));
  }, []);

  const updatePrefs = useCallback((patch: Partial<DisplayPreferences>) => {
    setPrefs((prev) => ({
      ...prev,
      ...patch,
      fontScale:
        patch.fontScale !== undefined ? clampFontScale(patch.fontScale) : prev.fontScale,
    }));
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefs(DEFAULT_DISPLAY_PREFS);
  }, []);

  return {
    prefs,
    setFontScale,
    increaseFont,
    decreaseFont,
    updatePrefs,
    resetPrefs,
  };
}
