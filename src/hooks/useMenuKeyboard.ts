import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

const itemSelector = '[role="menuitem"], [role="option"]';
const navigationKeys = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

function menuItems(root: HTMLElement | null): HTMLElement[] {
  return Array.from(root?.querySelectorAll<HTMLElement>(itemSelector) ?? []).filter(
    (item) =>
      !item.closest('[hidden], [aria-hidden="true"], [inert]') &&
      !item.matches(':disabled, [aria-disabled="true"]') &&
      item.getClientRects().length > 0
  );
}

export function useMenuKeyboard(open: boolean, root: RefObject<HTMLElement | null>) {
  const trigger = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuItems(root.current)[0]?.focus({ preventScroll: true });
  }, [open, root]);

  return (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape') {
      const element = trigger.current;
      requestAnimationFrame(() => element?.isConnected && element.focus({ preventScroll: true }));
      return;
    }
    if (!navigationKeys.has(event.key)) return;

    const items = menuItems(root.current);
    if (!items.length) return;
    const current = items.indexOf(target.closest<HTMLElement>(itemSelector) ?? target);
    let next = 0;
    if (event.key === 'End') next = items.length - 1;
    if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;

    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };
}
