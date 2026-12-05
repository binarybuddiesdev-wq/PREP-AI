import { useEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"], [contenteditable="true"]';
const FULLSCREEN_TRIGGER_SELECTOR = '[data-coding-fullscreen-trigger]';

interface IUseFullscreenDialogInput {
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const useFullscreenDialog = (input: IUseFullscreenDialogInput) => {
  const { isFullscreen, onToggleFullscreen } = input;
  const dialogRef = useRef<HTMLDivElement>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      focusReturnRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    onToggleFullscreen();
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;

    const focusableElements = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements.at(-1);

    if (!firstElement || !lastElement) {
      event.preventDefault();
      event.currentTarget.focus();
    } else if (!event.currentTarget.contains(document.activeElement)) {
      event.preventDefault();
      firstElement.focus();
    } else if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  };

  useEffect(() => {
    if (!isFullscreen) {
      const previousFocusTarget = focusReturnRef.current;
      if (previousFocusTarget) {
        const focusTarget = previousFocusTarget.isConnected
          ? previousFocusTarget
          : document.querySelector<HTMLElement>(FULLSCREEN_TRIGGER_SELECTOR);
        focusTarget?.focus();
        focusReturnRef.current = null;
      }
      return;
    }

    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, onToggleFullscreen]);

  return { dialogRef, toggleFullscreen, handleDialogKeyDown };
};
