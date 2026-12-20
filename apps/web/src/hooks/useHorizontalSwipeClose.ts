import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';

const DISMISS_ANIMATION_MS = 180;

export interface UseHorizontalSwipeCloseOptions {
  open: boolean;
  direction: 'left' | 'right';
  mobileOnly?: boolean;
  onClose: () => void;
}

interface SwipeState {
  active: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  startTime: number;
  lastX: number;
  lastTime: number;
  locked: boolean;
}

const INITIAL_SWIPE_STATE: SwipeState = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  startTime: 0,
  lastX: 0,
  lastTime: 0,
  locked: false,
};

function isDesktopViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(min-width: 640px)').matches)
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Enables native-feeling horizontal swipe-to-close on side drawers.
 * Pairs with CSS `touch-pan-y` on the panel so vertical scrolling stays uninterrupted.
 */
export function useHorizontalSwipeClose({
  open,
  direction,
  mobileOnly = true,
  onClose,
}: UseHorizontalSwipeCloseOptions) {
  const panelRef = useRef<HTMLElement | null>(null);
  const swipeRef = useRef<SwipeState>({ ...INITIAL_SWIPE_STATE });
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const resetSwipe = useCallback(() => {
    swipeRef.current = { ...INITIAL_SWIPE_STATE };
    setIsDragging(false);
    setDragX(0);
  }, []);

  const triggerAnimatedClose = useCallback(() => {
    clearDismissTimer();
    if (prefersReducedMotion()) {
      swipeRef.current = { ...INITIAL_SWIPE_STATE };
      setIsDragging(false);
      setIsDismissing(false);
      setDragX(0);
      onClose();
      return;
    }
    swipeRef.current = { ...INITIAL_SWIPE_STATE };
    setIsDragging(false);
    setIsDismissing(true);
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null;
      setIsDismissing(false);
      setDragX(0);
      onClose();
    }, DISMISS_ANIMATION_MS);
  }, [clearDismissTimer, onClose]);

  useEffect(() => {
    clearDismissTimer();
    swipeRef.current = { ...INITIAL_SWIPE_STATE };
    setDragX(0);
    setIsDragging(false);
    setIsDismissing(false);
  }, [open, clearDismissTimer]);

  useEffect(() => clearDismissTimer, [clearDismissTimer]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!open || isDismissing) return;
      if (mobileOnly && isDesktopViewport()) return;
      if (event.button !== 0 && event.pointerType === 'mouse') return;

      const now = performance.now();
      swipeRef.current = {
        active: true,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTime: now,
        lastX: event.clientX,
        lastTime: now,
        locked: false,
      };
    },
    [open, isDismissing, mobileOnly]
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const state = swipeRef.current;
      if (!state.active || state.pointerId !== event.pointerId) return;

      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;
      const inDismissDirection = direction === 'left' ? dx < -10 : dx > 10;

      if (!state.locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
          resetSwipe();
          return;
        }
        if (inDismissDirection && Math.abs(dx) > Math.abs(dy) * 1.2) {
          state.locked = true;
          setIsDragging(true);
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch {
            // Ignore unsupported pointer capture (e.g. synthetic events in tests)
          }
        } else {
          return;
        }
      }

      const clampedDx = direction === 'left' ? Math.min(0, dx) : Math.max(0, dx);
      state.lastX = event.clientX;
      state.lastTime = performance.now();
      setDragX(clampedDx);
    },
    [direction, resetSwipe]
  );

  const finishSwipe = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const state = swipeRef.current;
      if (!state.active || state.pointerId !== event.pointerId) return;

      const rawDx = event.clientX - state.startX;
      const clampedDx = direction === 'left' ? Math.min(0, rawDx) : Math.max(0, rawDx);
      const distance = Math.abs(clampedDx);
      const elapsedMs = Math.max(1, performance.now() - state.startTime);
      const velocity = distance / elapsedMs;
      const panelWidth = panelRef.current?.getBoundingClientRect().width || 320;
      const distanceThreshold = Math.min(100, panelWidth * 0.28);

      const shouldDismiss =
        state.locked && (distance >= distanceThreshold || (distance >= 36 && velocity >= 0.55));

      if (shouldDismiss) {
        triggerAnimatedClose();
      } else {
        resetSwipe();
      }
    },
    [direction, resetSwipe, triggerAnimatedClose]
  );

  const onPointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const state = swipeRef.current;
      if (!state.active || state.pointerId !== event.pointerId) return;
      resetSwipe();
    },
    [resetSwipe]
  );

  const isActive = (!mobileOnly || !isDesktopViewport()) && (isDragging || dragX !== 0 || isDismissing);
  const panelWidthForFade = panelRef.current?.getBoundingClientRect().width || 320;
  const dismissTransform = direction === 'left' ? 'translate3d(-100%, 0, 0)' : 'translate3d(100%, 0, 0)';

  const panelStyle: CSSProperties | undefined = isActive
    ? {
        transform: isDismissing ? dismissTransform : `translate3d(${dragX}px, 0, 0)`,
        transition: isDragging
          ? 'none'
          : isDismissing
            ? `transform ${DISMISS_ANIMATION_MS}ms ease-out`
            : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      }
    : undefined;

  const backdropStyle: CSSProperties | undefined = isActive
    ? {
        opacity: isDismissing
          ? 0
          : Math.max(0, 1 - Math.abs(dragX) / Math.max(panelWidthForFade, 240)),
        transition: isDragging ? 'none' : `opacity ${DISMISS_ANIMATION_MS}ms ease-out`,
      }
    : undefined;

  return {
    panelRef,
    panelStyle,
    backdropStyle,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishSwipe,
      onPointerCancel,
    },
  };
}
