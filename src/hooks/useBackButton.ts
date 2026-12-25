import { useEffect, useRef } from 'react';

interface BackStackEntry {
  id: string;
  onClose: () => void;
}

const backStack: BackStackEntry[] = [];
const tabBackHandlers = new Set<() => void>();
let entrySeq = 0;
let pendingProgrammaticPops = 0;
let globalListenerAttached = false;

function handleGlobalPopState(): void {
  // 1. Ignore popstate events triggered by our own history.back() cleanup
  if (pendingProgrammaticPops > 0) {
    pendingProgrammaticPops -= 1;
    return;
  }

  // 2. If any modal/drawer/popup is open, close ONLY the topmost one (LIFO)
  if (backStack.length > 0) {
    const top = backStack.pop();
    top?.onClose();
    return;
  }

  // 3. No modal is open — delegate to tab back navigation handlers
  tabBackHandlers.forEach((handler) => handler());
}

function ensureGlobalListener(): void {
  if (typeof window === 'undefined' || globalListenerAttached) return;
  window.addEventListener('popstate', handleGlobalPopState);
  globalListenerAttached = true;
}

function cleanupGlobalListenerIfIdle(): void {
  if (typeof window === 'undefined' || !globalListenerAttached) return;
  if (backStack.length === 0 && tabBackHandlers.size === 0 && pendingProgrammaticPops === 0) {
    window.removeEventListener('popstate', handleGlobalPopState);
    globalListenerAttached = false;
  }
}

/**
 * Safely calls `window.history.back()` and marks the resulting `popstate`
 * event to be ignored so neither modal nor tab handlers trigger twice.
 */
function safeHistoryBack(): void {
  pendingProgrammaticPops += 1;
  try {
    window.history.back();
  } catch {
    pendingProgrammaticPops = Math.max(0, pendingProgrammaticPops - 1);
  }
  window.setTimeout(() => {
    if (pendingProgrammaticPops > 0 && backStack.length === 0) {
      pendingProgrammaticPops = 0;
    }
    cleanupGlobalListenerIfIdle();
  }, 300);
}

let scrollLockCount = 0;
let savedScrollY = 0;
let savedBodyTop = '';

function lockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (scrollLockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    savedBodyTop = document.body.style.top;
    document.body.style.top = `-${savedScrollY}px`;
    document.documentElement.classList.add('modal-scroll-locked');
    document.body.classList.add('modal-scroll-locked');
  }
  scrollLockCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (scrollLockCount <= 0) return;
  scrollLockCount -= 1;
  if (scrollLockCount === 0) {
    document.documentElement.classList.remove('modal-scroll-locked');
    document.body.classList.remove('modal-scroll-locked');
    document.body.style.top = savedBodyTop;
    window.scrollTo(0, savedScrollY);
  }
}

/**
 * Hooks Android/Chrome PWA hardware Back button & swipe-back gesture
 * into a modal/drawer/popup using the History API.
 * Also locks background page scrolling while at least one modal is open.
 *
 * - Pushes a virtual history entry when `isOpen` becomes `true`.
 * - Closes only the topmost modal on `popstate`.
 * - Safely cleans up the virtual entry with `history.back()` when closed manually
 *   (X / Hủy / Save / backdrop click) without triggering `onClose` again.
 */
export function useBackButton(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    ensureGlobalListener();
    lockBodyScroll();
    const id = `app_modal_${++entrySeq}`;
    backStack.push({
      id,
      onClose: () => onCloseRef.current(),
    });

    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState({ ...currentState, __appBackId: id }, '');
    } catch {
      // Ignore History API errors in restricted environments
    }

    return () => {
      unlockBodyScroll();
      const idx = backStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        // Closed via UI (X / Hủy / Save / backdrop) — remove virtual entry cleanly
        backStack.splice(idx, 1);
        // Only pop the virtual entry if it is still the current one. When one modal
        // closes while another opens in the same tick (e.g. edit modal -> confirm delete),
        // calling history.back() would pop the NEW modal's entry and later navigate out of
        // the app (closing the tab on desktop Chrome).
        let isCurrentEntry = false;
        try {
          isCurrentEntry = window.history.state?.__appBackId === id;
        } catch {
          isCurrentEntry = false;
        }
        if (isCurrentEntry) {
          safeHistoryBack();
        } else {
          cleanupGlobalListenerIfIdle();
        }
      } else {
        cleanupGlobalListenerIfIdle();
      }
    };
  }, [isOpen]);
}

/**
 * Manages Back gesture behavior for main app tabs.
 * When user is on any secondary tab and swipes Back (with no modal open),
 * navigates back to `homeTab` instead of exiting the app.
 * Only when already on `homeTab` with no modal open does Back exit the app.
 */
export function useTabBackNavigation<T extends string>(
  activeTab: T,
  homeTab: T,
  setActiveTab: (tab: T) => void
): void {
  const activeTabRef = useRef(activeTab);
  const setActiveTabRef = useRef(setActiveTab);
  const pushedForSecondaryRef = useRef(false);

  activeTabRef.current = activeTab;
  setActiveTabRef.current = setActiveTab;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    ensureGlobalListener();
    const handler = () => {
      if (pushedForSecondaryRef.current && activeTabRef.current !== homeTab) {
        pushedForSecondaryRef.current = false;
        setActiveTabRef.current(homeTab);
      }
    };

    tabBackHandlers.add(handler);
    return () => {
      tabBackHandlers.delete(handler);
      cleanupGlobalListenerIfIdle();
    };
  }, [homeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (activeTab !== homeTab && !pushedForSecondaryRef.current) {
      pushedForSecondaryRef.current = true;
      try {
        const currentState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        window.history.pushState({ ...currentState, __appTab: activeTab }, '');
      } catch {
        // Ignore History API errors
      }
    } else if (activeTab === homeTab && pushedForSecondaryRef.current) {
      pushedForSecondaryRef.current = false;
      safeHistoryBack();
    }
  }, [activeTab, homeTab]);
}
