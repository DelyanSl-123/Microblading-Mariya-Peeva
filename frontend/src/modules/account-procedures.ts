/**
 * Admin panel "Проведени процедури": bookings that already started. The admin marks each one
 * as carried out and writes notes for the client (what was done, aftercare); she can edit the
 * notes later. The client's history, last procedure and correction reminder are built from this.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { bookingErrorMessage, type ProcedureRow } from '../lib/booking-api.ts';
import { serviceName } from '../lib/services.ts';
import { longDate, studioDateTime } from '../lib/studio-time.ts';
import { clientPreferences } from './account-bookings.ts';
import { el, revealIfLinked, setListStatus, smallButton, statusBadge } from './account-ui.ts';

export const NOTES_LIMIT = 1000;

let uid = 0;

/** Textarea + buttons to write the notes; resolves with the text or null (back). */
function notesEditor(initial: string, saveLabel: string, withBack: boolean) {
  const id = `pn-${++uid}`;
  const box = el('div', 'notes-editor');
  const label = el('label', 'field__label', 'Бележка за клиентката (по желание)');
  label.htmlFor = id;
  const area = el('textarea', 'input textarea');
  area.id = id;
  area.maxLength = NOTES_LIMIT;
  area.rows = 3;
  area.value = initial;
  area.placeholder = 'Напр. форма, пигмент, съвети за грижа в следващите дни';
  const error = el('p', 'field__error');
  error.id = `${id}-error`;
  area.setAttribute('aria-describedby', error.id);
  const save = smallButton(saveLabel, true);
  const actions = el('div', 'slot-question__actions');
  actions.append(save);
  let back: HTMLButtonElement | null = null;
  if (withBack) {
    back = smallButton('Назад');
    actions.append(back);
  }
  box.append(label, area, error, actions);
  const answer = new Promise<string | null>((resolve) => {
    save.addEventListener('click', () => {
      const text = area.value.trim();
      if (text.length > NOTES_LIMIT) {
        error.textContent = `Най-много ${NOTES_LIMIT} знака.`;
        area.setAttribute('aria-invalid', 'true');
        area.focus();
        return;
      }
      save.disabled = true;
      save.setAttribute('aria-busy', 'true');
      resolve(text);
    });
    back?.addEventListener('click', () => resolve(null));
  });
  return { box, answer, focus: () => area.focus() };
}

export async function initAdminProcedures(supabase: SupabaseClient, root: Document = document) {
  const panel = root.querySelector<HTMLElement>('[data-admin-procedures]');
  if (!panel) return;
  const list = panel.querySelector<HTMLElement>('[data-procedures-list]')!;
  const status = panel.querySelector<HTMLElement>('[data-list-status]');
  const todoCount = panel.querySelector<HTMLElement>('[data-todo-count]');
  panel.hidden = false;

  async function load() {
    const { data, error } = await supabase.rpc('admin_procedures', { p_days: 120 });
    if (error) {
      setListStatus(status, bookingErrorMessage(error));
      list.replaceChildren();
      return;
    }
    render((data ?? []) as ProcedureRow[]);
  }

  async function save(row: ProcedureRow, notes: string) {
    const { error } = await supabase.rpc('admin_complete_booking', {
      p_booking_id: row.booking_id,
      p_notes: notes,
    });
    const who = row.client_name || 'клиентката';
    if (error) setListStatus(status, bookingErrorMessage(error));
    else
      setListStatus(
        status,
        row.status === 'completed'
          ? `Бележката за ${who} е обновена.`
          : `Процедурата на ${who} е отбелязана като проведена.`,
        'success',
      );
    await load();
  }

  function item(r: ProcedureRow): HTMLElement {
    const { date, time } = studioDateTime(r.starts_at);
    const done = r.status === 'completed';
    const li = el('li', 'booking-item procedure-item');
    li.dataset.status = done ? 'completed' : 'todo';
    li.dataset.bookingId = String(r.booking_id);
    const info = el('div', 'booking-item__info');
    const when = el('p', 'booking-item__when');
    when.append(el('strong', '', `${time} ч.`), ` · ${longDate(date)}`);
    const who = el('p', 'booking-item__service');
    who.append(el('strong', '', r.client_name || 'Без име'), ` · ${serviceName(r.service)}`);
    info.append(when, who);
    if (r.client_phone) {
      const tel = el('a', 'auth__link', r.client_phone);
      tel.href = `tel:${r.client_phone.replace(/\s/g, '')}`;
      const contacts = el('p', 'schedule-row__contacts');
      contacts.append(tel);
      info.append(contacts);
    }
    info.append(...clientPreferences(r.client_preferences));
    if (done && r.procedure_notes) {
      const notes = el('p', 'booking-item__notes');
      notes.append(el('strong', '', 'Бележка: '), r.procedure_notes);
      info.append(notes);
    }

    const side = el('div', 'booking-item__side');
    const badge = statusBadge(done ? 'completed' : null);
    if (!done) {
      badge.textContent = 'За отбелязване';
      badge.dataset.status = 'todo';
    }
    side.append(badge);
    li.append(info, side);

    if (!done) {
      const editor = notesEditor('', 'Отбележи като проведена', false);
      editor.box.classList.add('procedure-item__editor');
      li.append(editor.box);
      void editor.answer.then((notes) => (notes === null ? undefined : save(r, notes)));
    } else {
      const edit = smallButton(r.procedure_notes ? 'Редактирай бележката' : 'Добави бележка');
      side.append(edit);
      edit.addEventListener('click', async () => {
        const editor = notesEditor(r.procedure_notes, 'Запази бележката', true);
        editor.box.classList.add('procedure-item__editor');
        li.append(editor.box);
        edit.disabled = true;
        editor.focus();
        const notes = await editor.answer;
        if (notes === null) {
          editor.box.remove();
          edit.disabled = false;
          edit.focus();
          return;
        }
        await save(r, notes);
      });
    }
    return li;
  }

  function render(rows: ProcedureRow[]) {
    const todo = rows.filter((r) => r.status !== 'completed');
    const done = rows.filter((r) => r.status === 'completed');
    if (todoCount) {
      todoCount.textContent = todo.length
        ? `${todo.length} ${todo.length === 1 ? 'час чака' : 'часа чакат'} отбелязване`
        : 'Всичко е отбелязано';
      todoCount.dataset.pending = String(todo.length > 0);
    }
    if (!rows.length) {
      list.replaceChildren(
        el('li', 'booking-list__empty', 'Още няма минали часове за последните 120 дни.'),
      );
      return;
    }
    list.replaceChildren(...todo.map(item), ...done.map(item));
  }

  await load();
  revealIfLinked(panel);
}
