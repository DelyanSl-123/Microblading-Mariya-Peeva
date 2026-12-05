/**
 * Drag and drop sorting with the pointer (mouse, finger or pen), used by the admin lists and by
 * the arrange mode on the home page. Pointer events instead of the HTML drag API, which does
 * not work with touch. While dragging, the item follows the pointer and takes its new place
 * among its siblings live; near the top or bottom of the screen the page scrolls by itself. On
 * release `onDrop(from, to)` gets the old and new index among the siblings.
 *
 * The grip starts a drag at once, with any pointer. With `wholeItem`, a mouse or pen can also
 * grab the item anywhere (after a few pixels of movement, so a plain click stays a click);
 * a finger still uses the grip, so the page can be scrolled by touching the item.
 */
export interface DragSortOptions {
  /** The grip the pointer presses. */
  handle: HTMLElement;
  /** The element that moves. */
  item: HTMLElement;
  /** All items of the group, in their current DOM order (the item included). */
  siblings: () => HTMLElement[];
  /** 'x' for items side by side, 'y' (default) for items under each other. */
  axis?: 'x' | 'y';
  /** Let a mouse or pen grab the item anywhere, not only by the grip. */
  wholeItem?: boolean;
  onDrop: (from: number, to: number) => void;
}

const EDGE = 70;
/** Pixels a press on the item has to move before it becomes a drag. */
const SLOP = 5;

export function dragToSort({
  handle,
  item,
  siblings,
  axis = 'y',
  wholeItem = false,
  onDrop,
}: DragSortOptions): void {
  const start = (e: PointerEvent) => {
    const from = siblings().indexOf(item);
    const box = item.getBoundingClientRect();
    // Where in the item the pointer holds it, so the item stays under the pointer.
    const grabX = e.clientX - box.left;
    const grabY = e.clientY - box.top;
    item.classList.add('is-dragging');
    document.documentElement.classList.add('is-sorting');
    let lastX = e.clientX;
    let lastY = e.clientY;
    let frame = 0;

    // Moves the item to follow the pointer along its axis, from wherever its place is now.
    const follow = () => {
      item.style.transform = '';
      const r = item.getBoundingClientRect();
      item.style.transform =
        axis === 'x'
          ? `translateX(${lastX - grabX - r.left}px)`
          : `translateY(${lastY - grabY - r.top}px)`;
    };
    const place = () => {
      const others = siblings().filter((s) => s !== item);
      if (others.length) {
        const before = others.find((s) => {
          const r = s.getBoundingClientRect();
          return axis === 'x' ? lastX < r.left + r.width / 2 : lastY < r.top + r.height / 2;
        });
        if (before) {
          if (item.nextElementSibling !== before) before.before(item);
        } else {
          const last = others.at(-1)!;
          if (last.nextElementSibling !== item) last.after(item);
        }
      }
      follow();
    };
    // Scrolls while the pointer rests near the edge of the screen.
    const scroll = () => {
      const dy =
        lastY < EDGE
          ? -(EDGE - lastY) / 4
          : lastY > innerHeight - EDGE
            ? (lastY - (innerHeight - EDGE)) / 4
            : 0;
      if (dy) {
        window.scrollBy(0, dy);
        place();
      }
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      ev.preventDefault();
      lastX = ev.clientX;
      lastY = ev.clientY;
      place();
    };
    // Listened to on the window: moving the item in the DOM would end a pointer capture.
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      item.style.transform = '';
      item.classList.remove('is-dragging');
      document.documentElement.classList.remove('is-sorting');
      onDrop(from, siblings().indexOf(item));
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // A touch captures the pointer to the grip by itself; the window listens instead.
    if (handle.hasPointerCapture?.(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    handle.focus({ preventScroll: true });
    start(e);
  });

  if (!wholeItem) return;
  item.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const target = e.target as Element;
    // The innermost arrangeable element under the pointer is the one that moves.
    if (target.closest('[data-arrange-item]') !== item || target.closest('[data-arrange-handle]'))
      return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < SLOP) return;
      stop();
      handle.focus({ preventScroll: true });
      start(e);
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  });
}
