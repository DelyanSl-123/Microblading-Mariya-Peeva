import { describe, expect, it, vi } from 'vitest';
import {
  ConsultationError,
  displayPhone,
  newLabel,
  normalizePhone,
  parseConsultations,
  phoneError,
  sendConsultation,
  viberChat,
} from '../src/lib/consultation.ts';
import { fitWithin, isTooSmall } from '../src/modules/consultation-photo.ts';
import { initConsultationForm } from '../src/modules/consultation-form.ts';
import { PhotoError } from '../src/modules/photo-upload.ts';

const config = { url: 'https://x.supabase.co', key: 'sb_publishable_x' };
const answer = (status: number, body?: unknown) =>
  vi.fn(async () => new Response(body ? JSON.stringify(body) : null, { status }));

describe('phone numbers', () => {
  it.each([
    ['0888 123 456', '+359888123456'],
    ['02/987-6543', '+35929876543'],
    ['00359 888 123 456', '+359888123456'],
    ['+44 (7700) 900-123', '+447700900123'],
  ])('%s → %s', (raw, out) => expect(normalizePhone(raw)).toBe(out));
  it.each(['', '12345', '0888 12 34 56 78 90', 'обади се', '+0888123456'])('rejects "%s"', (raw) =>
    expect(normalizePhone(raw)).toBeNull(),
  );
  it('shows and links a number', () => {
    expect(displayPhone('+359888123456')).toBe('+359 888 123 456');
    expect(displayPhone('+447700900123')).toBe('+447700900123');
    expect(viberChat('+359888123456')).toBe('viber://chat?number=%2B359888123456');
  });
  it('explains what is wrong', () => {
    expect(phoneError('  ')).toMatch(/Viber/);
    expect(phoneError('123')).toMatch(/валиден/);
    expect(phoneError('0888123456')).toBeNull();
  });
});

describe('sendConsultation', () => {
  const request = { phone: '0888123456', photo: 'AAAA', message: '', procedure: '', website: '' };
  it.each([
    [{ message: 'too_many_requests' }, /няколко запитвания/],
    [{ message: 'consultations_full' }, /не можем да приемем/],
    [{ message: 'relation "secret" does not exist' }, /не можа да се изпрати/],
    [undefined, /не можа да се изпрати/],
  ])('turns %j into a text for the visitor', async (body, text) => {
    const err = await sendConsultation(config, request, answer(400, body)).catch((e) => e);
    expect(err).toBeInstanceOf(ConsultationError);
    expect(err.message).toMatch(text);
  });
  it('reports a lost connection', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(sendConsultation(config, request, offline)).rejects.toThrow(/Няма връзка/);
  });
});

it('parses the admin list and leaves out broken rows', () => {
  const row = { id: 1, createdAt: '2026-12-22T10:00:00Z', phone: '+359888123456', handled: false };
  expect(parseConsultations([row, null, { id: 2, phone: 'javascript:alert(1)' }])).toEqual([
    { ...row, message: '', procedure: '', seen: true },
  ]);
  expect(parseConsultations('x')).toEqual([]);
  expect([newLabel(1), newLabel(3)]).toEqual(['1 ново', '3 нови']);
});

it('scales photos down, never up', () => {
  expect(fitWithin(4000, 3000, 1200)).toEqual({ width: 1200, height: 900 });
  expect(fitWithin(300, 400, 1200)).toEqual({ width: 300, height: 400 });
});

it.each([
  [400, 400, false],
  [3000, 400, false],
  [399, 400, true],
  [3000, 399, true],
])('%i × %i px: too small = %s', (w, h, small) => expect(isTooSmall(w, h)).toBe(small));

describe('the form', () => {
  const setup = (fetchImpl: typeof fetch, prepare?: (f: File) => Promise<Blob>, cfg = config) => {
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    document.body.innerHTML = `<form data-consultation-form>
      <div data-photo-pick><input type="file" name="photo" /><img data-photo-preview hidden />
      <span data-photo-text></span></div><p data-error-for="photo"></p>
      <input name="phone" /><p data-error-for="phone"></p><textarea name="message"></textarea>
      <input name="website" /><p data-form-status></p>
      <button type="submit" disabled><span data-label>Изпрати</span></button></form>
      <div data-consultation-done tabindex="-1" hidden><b data-slot="phone"></b></div>`;
    initConsultationForm(document, cfg, fetchImpl, prepare ?? (async () => new Blob(['jpeg'])));
    const form = document.querySelector('form')!;
    return {
      form,
      done: document.querySelector<HTMLElement>('[data-consultation-done]')!,
      error: (name: string) => form.querySelector(`[data-error-for="${name}"]`)!.textContent,
      status: () => form.querySelector('[data-form-status]')!.textContent,
      choose: () => {
        const input = form.querySelector<HTMLInputElement>('[name="photo"]')!;
        Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.jpg')] });
        input.dispatchEvent(new Event('change'));
      },
      submit: () => form.dispatchEvent(new Event('submit', { cancelable: true })),
    };
  };

  it('asks for the photo and the phone and sends nothing', async () => {
    const send = answer(204);
    const f = setup(send);
    f.submit();
    expect(f.error('photo')).toBe('Избери снимка.');
    expect(f.error('phone')).toMatch(/телефона/);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends once and confirms with the number', async () => {
    const send = answer(204);
    const f = setup(send);
    f.choose();
    f.form.querySelector<HTMLInputElement>('[name="phone"]')!.value = '0888 123 456';
    f.submit();
    f.submit();
    await vi.waitFor(() => expect(f.done.hidden).toBe(false));
    expect(send).toHaveBeenCalledTimes(1);
    expect(f.form.hidden).toBe(true);
    expect(f.done.textContent).toContain('+359 888 123 456');
  });

  it('keeps the form after a failure, so it can be sent again', async () => {
    const f = setup(answer(500));
    f.choose();
    f.form.querySelector<HTMLInputElement>('[name="phone"]')!.value = '0888123456';
    f.submit();
    await vi.waitFor(() => expect(f.status()).toMatch(/не можа да се изпрати/));
    expect(f.form.hidden).toBe(false);
    expect(f.form.querySelector('button')!.disabled).toBe(false);
  });

  it('explains a file that is not a photo', async () => {
    const f = setup(answer(204), async () => {
      throw new PhotoError('„a.pdf“ не е снимка.');
    });
    f.choose();
    await vi.waitFor(() => expect(f.error('photo')).toBe('„a.pdf“ не е снимка.'));
  });

  it('offers the phone while Supabase is not set up', () => {
    const f = setup(answer(204), undefined, null as never);
    expect(f.status()).toContain('+359 894 434 053');
    expect(f.form.querySelector('button')!.disabled).toBe(true);
  });
});
