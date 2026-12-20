import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useHorizontalSwipeClose } from './useHorizontalSwipeClose.ts';

function SwipeHarness({
  direction,
  onClose,
}: {
  direction: 'left' | 'right';
  onClose: () => void;
}) {
  const { panelRef, panelStyle, handlers } = useHorizontalSwipeClose({
    open: true,
    direction,
    mobileOnly: true,
    onClose,
  });

  return (
    <aside ref={panelRef} style={panelStyle} data-testid="swipe-panel" {...handlers}>
      Panel
    </aside>
  );
}

function dispatchPointer(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  opts: { pointerId: number; clientX: number; clientY: number; pointerType?: string }
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX,
    clientY: opts.clientY,
    button: 0,
  });
  Object.defineProperty(event, 'pointerId', { value: opts.pointerId });
  Object.defineProperty(event, 'pointerType', { value: opts.pointerType ?? 'touch' });
  fireEvent(target, event);
}

describe('useHorizontalSwipeClose', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it('closes on swipe-left past threshold when direction="left"', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(<SwipeHarness direction="left" onClose={onClose} />);
    const panel = screen.getByTestId('swipe-panel');

    dispatchPointer(panel, 'pointerdown', { pointerId: 1, clientX: 240, clientY: 200 });
    dispatchPointer(panel, 'pointermove', { pointerId: 1, clientX: 100, clientY: 205 });
    dispatchPointer(panel, 'pointerup', { pointerId: 1, clientX: 100, clientY: 205 });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on swipe-right past threshold when direction="right"', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(<SwipeHarness direction="right" onClose={onClose} />);
    const panel = screen.getByTestId('swipe-panel');

    dispatchPointer(panel, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 200 });
    dispatchPointer(panel, 'pointermove', { pointerId: 1, clientX: 210, clientY: 205 });
    dispatchPointer(panel, 'pointerup', { pointerId: 1, clientX: 210, clientY: 205 });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on wrong direction or short slow drag', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        media: '',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(<SwipeHarness direction="left" onClose={onClose} />);
    const panel = screen.getByTestId('swipe-panel');

    // Wrong direction (right instead of left)
    dispatchPointer(panel, 'pointerdown', { pointerId: 1, clientX: 100, clientY: 200 });
    dispatchPointer(panel, 'pointermove', { pointerId: 1, clientX: 260, clientY: 200 });
    dispatchPointer(panel, 'pointerup', { pointerId: 1, clientX: 260, clientY: 200 });
    expect(onClose).not.toHaveBeenCalled();

    // Short slow drag in dismiss direction
    vi.useFakeTimers();
    dispatchPointer(panel, 'pointerdown', { pointerId: 2, clientX: 200, clientY: 200 });
    vi.advanceTimersByTime(400);
    dispatchPointer(panel, 'pointermove', { pointerId: 2, clientX: 165, clientY: 200 });
    vi.advanceTimersByTime(400);
    dispatchPointer(panel, 'pointerup', { pointerId: 2, clientX: 165, clientY: 200 });
    vi.advanceTimersByTime(300);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores horizontal swipe on desktop viewports when mobileOnly is true', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('min-width: 640px'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(<SwipeHarness direction="left" onClose={onClose} />);
    const panel = screen.getByTestId('swipe-panel');

    dispatchPointer(panel, 'pointerdown', { pointerId: 1, clientX: 240, clientY: 200 });
    dispatchPointer(panel, 'pointermove', { pointerId: 1, clientX: 80, clientY: 200 });
    dispatchPointer(panel, 'pointerup', { pointerId: 1, clientX: 80, clientY: 200 });

    expect(onClose).not.toHaveBeenCalled();
  });
});
