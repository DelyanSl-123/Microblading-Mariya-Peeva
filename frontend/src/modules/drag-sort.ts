/**
 * Drag and drop sorting with the pointer (mouse, finger or pen), used by the admin lists and by
 * the arrange mode on the home page. Pointer events instead of the HTML drag API, which does
 * not work with touch. While dragging, the item moves between its siblings live; near the top
 * or bottom of the screen the page scrolls by itself. On release `onDrop(from, to)` gets the
 * old and new index among the siblings.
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
  onDrop: (from: number, to: number) => void;
}

const EDGE = 70;

export function dragToSort({ handle, item, siblings, axis = 'y', onDrop }: DragSortOptions): void {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    const from = siblings().indexOf(item);
    item.classList.add('is-dragging');
    document.documentElement.classList.add('is-sorting');
    let lastX = e.clientX;
    let lastY = e.clientY;
    let frame = 0;

    const place = () => {
      const others = siblings().filter((s) => s !== item);
      if (!others.length) return;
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
      lastX = ev.clientX;
      lastY = ev.clientY;
      place();
    };
    // Listened to on the window: moving the item in the DOM would end a pointer capture.
    const onEnd = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      item.classList.remove('is-dragging');
      document.documentElement.classList.remove('is-sorting');
      onDrop(from, siblings().indexOf(item));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  });
}
