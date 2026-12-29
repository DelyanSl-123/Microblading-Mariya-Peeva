/**
 * Admin page "Google календар и имейли": connects the admin's own Google account through a small
 * Apps Script (lib/google-script.ts), which e-mails the clients and keeps the calendar.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { appointmentErrorMessage } from '../lib/appointments.ts';
import {
  googleScript,
  parseGoogleLink,
  pingGoogle,
  type GoogleLink,
} from '../lib/google-script.ts';
import { confirmDialog } from './confirm-dialog.ts';
import { setStatusLine } from './admin-ui.ts';

export async function loadGoogleLink(supabase: SupabaseClient): Promise<GoogleLink | null> {
  const { data, error } = await supabase.rpc('admin_google_link');
  return error ? null : parseGoogleLink(data);
}

export async function initAdminGoogle(
  supabase: SupabaseClient,
  root: Document = document,
): Promise<void> {
  const panel = root.querySelector<HTMLElement>('[data-admin-google]');
  if (!panel) return;
  const find = <T extends HTMLElement>(sel: string) => panel.querySelector<T>(sel)!;
  const status = find('[data-form-status]');
  const state = find('[data-google-state]');
  const code = find<HTMLTextAreaElement>('[data-google-script]');
  const copy = find<HTMLButtonElement>('[data-google-copy]');
  const form = find<HTMLFormElement>('form');
  const input = find<HTMLInputElement>('[name="url"]');
  const problem = find('[data-error-for="url"]');
  const submit = find<HTMLButtonElement>('[type="submit"]');
  const off = find<HTMLButtonElement>('[data-google-off]');
  let link: GoogleLink | null = null;

  function show() {
    const on = !!link?.url;
    state.textContent = on
      ? 'Свързан: клиентките получават имейл, а часовете се записват в календара ти.'
      : 'Не е свързан: клиентките не получават имейл и часовете не се записват в календара.';
    state.dataset.on = String(on);
    off.hidden = !on;
    input.value = link?.url ?? '';
    code.value = link ? googleScript(link.secret) : '';
    copy.disabled = submit.disabled = !link;
  }
  const fail = (text: string) => {
    problem.textContent = text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.value);
      setStatusLine(status, 'Скриптът е копиран.');
    } catch {
      code.focus();
      code.select();
      setStatusLine(status, 'Текстът е маркиран – копирай го с Ctrl+C.', 'info');
    }
  });

  input.addEventListener('input', () => fail(''));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!link || submit.disabled) return;
    const url = input.value.trim();
    fail('');
    if (!url) {
      fail('Постави адреса на скрипта.');
      input.focus();
      return;
    }
    submit.disabled = true;
    setStatusLine(status, 'Проверяваме връзката с Google…', 'info');
    // Saved first: the database only takes an address of script.google.com, so the key can never
    // be sent anywhere else.
    const before = link.url;
    const { error } = await supabase.rpc('admin_save_google_link', { p_url: url });
    if (error) {
      submit.disabled = false;
      setStatusLine(status, '', 'info');
      fail(appointmentErrorMessage(error));
      input.focus();
      return;
    }
    try {
      const { calendar } = await pingGoogle({ ...link, url });
      link = { ...link, url };
      show();
      setStatusLine(status, `Google е свързан${calendar ? ` с календар „${calendar}“` : ''}.`);
    } catch (err) {
      await supabase.rpc('admin_save_google_link', { p_url: before });
      submit.disabled = false;
      setStatusLine(status, (err as Error).message, 'error');
    }
  });

  off.addEventListener('click', async () => {
    const sure = await confirmDialog({
      title: 'Прекъсване на връзката с Google',
      text: ['Клиентките няма да получават имейл и часовете няма да се записват в календара.'],
      confirm: 'Прекъсни',
      danger: true,
    });
    if (!sure || !link) return;
    const { error } = await supabase.rpc('admin_save_google_link', { p_url: '' });
    if (error) {
      setStatusLine(status, appointmentErrorMessage(error), 'error');
      return;
    }
    link = { ...link, url: '' };
    show();
    setStatusLine(status, 'Връзката с Google е прекъсната.');
  });

  show();
  link = await loadGoogleLink(supabase);
  show();
  if (!link) state.textContent = 'Настройката не можа да се зареди. Опресни страницата.';
}
