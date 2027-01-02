import React, { useEffect, useLayoutEffect, useRef } from 'react';

interface PopupMenuProps {
  className?: string;
  ariaLabel?: string;
  onDismiss: () => void;
  children: React.ReactNode;
}

const MENU_ITEM_SELECTOR =
  '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])';

export const PopupMenu: React.FC<PopupMenuProps> = ({
  className = '',
  ariaLabel,
  onDismiss,
  children,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;

    const clamp = () => {
      el.style.setProperty('--popover-shift-x', '0px');
      el.style.setProperty('--popover-shift-y', '0px');
      const rect = el.getBoundingClientRect();
      const margin = 8;
      let shiftX = 0;
      let shiftY = 0;
      if (rect.left < margin) {
        shiftX = margin - rect.left;
      } else if (rect.right > window.innerWidth - margin) {
        shiftX = window.innerWidth - margin - rect.right;
      }
      if (rect.top < margin) {
        shiftY = margin - rect.top;
      } else if (rect.bottom > window.innerHeight - margin) {
        shiftY = window.innerHeight - margin - rect.bottom;
      }
      if (shiftX !== 0) {
        el.style.setProperty('--popover-shift-x', `${Math.round(shiftX)}px`);
      }
      if (shiftY !== 0) {
        el.style.setProperty('--popover-shift-y', `${Math.round(shiftY)}px`);
      }
    };

    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, []);

  useEffect(() => {
    const container = menuRef.current;
    if (!container) return;
    const items = Array.from(
      container.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR),
    );
    if (items.length === 0) return;

    const preferred =
      items.find((el) => el.classList.contains('current')) ?? items[0];
    preferred.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const container = menuRef.current;
    if (!container) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDismiss();
      return;
    }

    // Let Alt/Ctrl/Meta shortcuts (e.g. Alt+L, Alt+1, Alt+N) bubble to global handler
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    const items = Array.from(
      container.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR),
    );
    if (items.length === 0) return;

    const active = document.activeElement as HTMLElement | null;
    const currentIdx = active ? items.indexOf(active) : -1;

    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % items.length : 0;
      items[nextIdx].focus({ preventScroll: true });
      return;
    }

    if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      const prevIdx =
        currentIdx >= 0
          ? (currentIdx - 1 + items.length) % items.length
          : items.length - 1;
      items[prevIdx].focus({ preventScroll: true });
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      items[0].focus({ preventScroll: true });
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      items[items.length - 1].focus({ preventScroll: true });
      return;
    }

    // Make Space activate <a> links consistently with <button> items
    if (e.key === ' ' && active && active.tagName === 'A') {
      e.preventDefault();
      e.stopPropagation();
      active.click();
    }
  };

  return (
    <div
      ref={menuRef}
      className={`tool-popover ${className}`.trim()}
      role="menu"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
};
