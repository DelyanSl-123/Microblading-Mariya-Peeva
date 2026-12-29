/** "Are you sure?" window of the admin page: a title, what will happen and two buttons. */
import { el } from './admin-ui.ts';

export interface ConfirmOptions {
  title: string;
  /** One paragraph each. */
  text: string[];
  confirm: string;
  cancel?: string;
  danger?: boolean;
}

let uid = 0;

/** Resolves to true only when the confirm button is pressed (Escape and "Назад" give false). */
export function confirmDialog(o: ConfirmOptions, root: Document = document): Promise<boolean> {
  return new Promise((resolve) => {
    const id = `confirm-${++uid}`;
    const back = el('button', {
      class: 'btn btn--outline-ink btn--sm',
      type: 'button',
      text: o.cancel ?? 'Назад',
    });
    const ok = el('button', {
      class: `btn btn--sm ${o.danger ? 'btn--danger' : 'btn--primary'}`,
      type: 'button',
      text: o.confirm,
      'data-confirm': true,
    });
    const dialog = el(
      'dialog',
      { class: 'dialog', 'aria-labelledby': `${id}-title`, 'aria-describedby': `${id}-text` },
      el('h2', { class: 'dialog__title', id: `${id}-title`, text: o.title }),
      el(
        'div',
        { class: 'dialog__text', id: `${id}-text` },
        ...o.text.map((text) => el('p', { text })),
      ),
      el('div', { class: 'dialog__actions' }, back, ok),
    );
    let answer = false;
    back.addEventListener('click', () => dialog.close());
    ok.addEventListener('click', () => {
      answer = true;
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    root.body.append(dialog);
    dialog.showModal();
  });
}
