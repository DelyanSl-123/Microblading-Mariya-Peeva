/**
 * Admin page "Запазени часове": the hours clients asked for on the site. Maria confirms or
 * refuses each one, can cancel a confirmed one and delete old ones; every step asks first. The
 * decision then goes to the client by e-mail and to the Google Calendar (lib/google-script.ts).
 * A dot in the menu says that there are requests she has not opened yet.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  appointmentErrorMessage,
  deliveryFor,
  isActive,
  isUpcoming,
  parseAppointments,
  splitAppointments,
  statusLabel,
  whenLabel,
  type Appointment,
  type Decision,
} from '../lib/appointments.ts';
import { displayPhone } from '../lib/consultation.ts';
import { formatChangedAt } from '../lib/content-history.ts';
import { deliver } from '../lib/google-script.ts';
import { loadGoogleLink } from './admin-google.ts';
import { el, setStatusLine } from './admin-ui.ts';
import { confirmDialog, type ConfirmOptions } from './confirm-dialog.ts';

/** How often an open admin page looks for new requests. */
export const APPOINTMENTS_POLL_MS = 60_000;

const DECISIONS: Record<
  Decision,
  { ask: Omit<ConfirmOptions, 'text'>; what: string; done: string }
> = {
  confirmed: {
    ask: { title: 'Потвърждаване на час', confirm: 'Да, потвърди часа' },
    what: 'Часът ще се запише в Google календара ти и клиентката ще получи имейл, че е потвърден.',
    done: 'Часът е потвърден',
  },
  rejected: {
    ask: { title: 'Отказване на заявка', confirm: 'Да, откажи часа', danger: true },
    what: 'Клиентката ще получи имейл, че часът не е потвърден. Часът отново ще е свободен на сайта.',
    done: 'Заявката е отказана',
  },
  cancelled: {
    ask: { title: 'Отказване на потвърден час', confirm: 'Да, откажи часа', danger: true },
    what: 'Часът ще се махне от Google календара ти и клиентката ще получи имейл, че е отказан. Часът отново ще е свободен на сайта.',
    done: 'Часът е отказан',
  },
};

export async function initAdminAppointments(
  supabase: SupabaseClient,
  root: Document = document,
): Promise<void> {
  const panel = root.querySelector<HTMLElement>('[data-admin-appointments]');
  if (!panel) return;
  const find = (sel: string) => panel.querySelector<HTMLElement>(sel)!;
  const status = find('[data-form-status]');
  const lists = {
    active: find('[data-appointments-active]'),
    old: find('[data-appointments-old]'),
  };
  const empty = {
    active: find('[data-appointments-active-empty]'),
    old: find('[data-appointments-old-empty]'),
  };
  let items: Appointment[] = [];
  /** Opened just now: they keep the label "Ново" until the section is closed. */
  let fresh = new Set<string>();
  /** A question is open or a decision is on its way. */
  let busy = false;

  const say = (text: string, kind: 'success' | 'error' | 'info' = 'success') =>
    setStatusLine(status, text, kind);

  function showDot() {
    const any = items.some((a) => !a.seen && isActive(a, Date.now()));
    root.querySelectorAll<HTMLElement>('[data-appointments-new]').forEach((dot) => {
      dot.hidden = !any;
    });
  }

  const button = (text: string, kind: string, onClick: () => void) => {
    const b = el('button', { class: `btn btn--sm ${kind}`, type: 'button', text });
    b.disabled = busy;
    b.addEventListener('click', onClick);
    return b;
  };

  function card(a: Appointment, now: number): HTMLElement {
    const upcoming = isUpcoming(a, now);
    const undelivered = upcoming && a.status !== 'pending' && !a.notified;
    const state = a.status === 'confirmed' && !upcoming ? 'past' : a.status;
    return el(
      'li',
      {
        class: `appointment is-${state}`,
        'data-appointment-id': a.id,
      },
      el(
        'div',
        { class: 'appointment__head' },
        el('h4', { class: 'appointment__when', text: whenLabel(a.startsAt) }),
        el('span', { class: 'appointment__state', text: statusLabel(a, now) }),
        fresh.has(a.id) ? el('span', { class: 'new-count', text: 'Ново' }) : null,
      ),
      el('p', { class: 'appointment__name', text: a.name }),
      a.procedure
        ? el('p', { class: 'appointment__procedure', text: `Процедура: ${a.procedure}` })
        : null,
      el(
        'p',
        { class: 'appointment__contacts' },
        el('a', { href: `tel:${a.phone}`, text: displayPhone(a.phone) }),
        el('a', { href: `mailto:${a.email}`, text: a.email }),
      ),
      el('p', { class: 'appointment__meta', text: `Заявен на ${formatChangedAt(a.createdAt)}` }),
      undelivered
        ? el(
            'p',
            { class: 'appointment__warning' },
            'Клиентката още не е получила имейл и Google календарът не е обновен.',
          )
        : null,
      el(
        'div',
        { class: 'panel__actions' },
        a.status === 'pending' && upcoming
          ? button('Потвърди', 'btn--primary', () => void decide(a, 'confirmed'))
          : null,
        a.status === 'pending' && upcoming
          ? button('Откажи', 'btn--outline-ink', () => void decide(a, 'rejected'))
          : null,
        undelivered ? button('Изпрати пак', 'btn--primary', () => void resend(a)) : null,
        a.status === 'confirmed' && upcoming
          ? button('Откажи часа', 'btn--outline-ink', () => void decide(a, 'cancelled'))
          : null,
        isActive(a, now) ? null : button('Изтрий', 'btn--outline-ink', () => void remove(a)),
      ),
    );
  }

  function render() {
    const now = Date.now();
    const parts = splitAppointments(items, now);
    for (const k of ['active', 'old'] as const) {
      lists[k].replaceChildren(...parts[k].map((a) => card(a, now)));
      empty[k].hidden = parts[k].length > 0;
    }
  }

  /** What is on screen counts as read. */
  async function markSeen() {
    const unseen = items.filter((a) => !a.seen).map((a) => a.id);
    if (!unseen.length) return;
    const { error } = await supabase.rpc('admin_mark_appointments_seen', { p_ids: unseen });
    if (error) return;
    items = items.map((a) => (unseen.includes(a.id) ? { ...a, seen: true } : a));
    showDot();
  }

  async function load(quiet = false) {
    const { data, error } = await supabase.rpc('admin_list_appointments');
    if (error) {
      if (!quiet)
        say(
          `Запазените часове не можаха да се заредят. ${appointmentErrorMessage(error)}`,
          'error',
        );
      return;
    }
    items = parseAppointments(data);
    showDot();
    if (panel!.hidden) return;
    for (const a of items) if (!a.seen) fresh.add(a.id);
    render();
    await markSeen();
  }

  /** Sends the decision to Google; the text says what happened for the status line. */
  async function send(a: Appointment, decision: Decision, done: string) {
    const link = await loadGoogleLink(supabase);
    if (!link?.url) {
      say(
        `${done}, но Google не е свързан: клиентката не е получила имейл. Свържи го от меню „Google календар и имейли“ и натисни „Изпрати пак“.`,
        'error',
      );
      return;
    }
    say(`${done}. Изпращаме имейла и обновяваме календара…`, 'info');
    try {
      const site = new URL(import.meta.env.BASE_URL, window.location.origin).href;
      await deliver(link, deliveryFor(a, decision, site));
    } catch (err) {
      say(`${done}, но имейлът не е изпратен. ${(err as Error).message}`, 'error');
      return;
    }
    // If only this mark fails, "Изпрати пак" is harmless: the script never sends twice.
    await supabase.rpc('admin_appointment_notified', { p_id: a.id, p_status: decision });
    say(`${done}. Клиентката получи имейл, календарът е обновен.`);
  }

  /** Asks, runs the step with the buttons switched off, then reads the list again. */
  async function step(question: ConfirmOptions | null, run: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try {
      if (question && !(await confirmDialog(question))) return;
      render();
      await run();
    } finally {
      busy = false;
    }
    render();
    await load(true);
    panel!.focus({ preventScroll: true });
  }

  const describe = (a: Appointment) =>
    [a.name, a.procedure, whenLabel(a.startsAt)].filter(Boolean).join(', ');

  const decide = (a: Appointment, decision: Decision) => {
    const d = DECISIONS[decision];
    return step({ ...d.ask, text: [describe(a), d.what] }, async () => {
      const { error } = await supabase.rpc('admin_decide_appointment', {
        p_id: a.id,
        p_status: decision,
      });
      if (error) say(appointmentErrorMessage(error), 'error');
      else await send(a, decision, d.done);
    });
  };

  const resend = (a: Appointment) =>
    step(null, () => send(a, a.status as Decision, DECISIONS[a.status as Decision].done));

  const remove = (a: Appointment) =>
    step(
      {
        title: 'Изтриване на час',
        text: [describe(a), 'Записът се изтрива завинаги от списъка. Не се изпраща имейл.'],
        confirm: 'Да, изтрий',
        danger: true,
      },
      async () => {
        const { error } = await supabase.rpc('admin_delete_appointment', { p_id: a.id });
        if (error) say(appointmentErrorMessage(error), 'error');
        else say('Часът е изтрит.');
      },
    );

  // Fresh every time the section is opened, and once a minute while the page is on screen.
  new MutationObserver(() => {
    if (panel.hidden) fresh = new Set();
    else void load();
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  const refresh = () => {
    if (!busy && root.visibilityState === 'visible') void load(true);
  };
  window.setInterval(refresh, APPOINTMENTS_POLL_MS);
  root.addEventListener('visibilitychange', refresh);

  await load();
}
