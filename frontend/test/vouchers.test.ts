import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CODE_PATTERN,
  MESSAGE_MAX,
  checkoutForm,
  cleanMessage,
  formatEuro,
  generateVoucherCode,
  normalizeCode,
  parseSiteUrls,
  siteForOrigin,
  validateVoucher,
  verifyStripeSignature,
} from '../../supabase/functions/_shared/vouchers.ts';
import {
  fetchVoucher,
  isVoucherToken,
  startCheckout,
  voucherDate,
  voucherState,
} from '../src/lib/voucher-api.ts';

const valid = {
  amount: 100,
  recipientName: 'Мама',
  message: 'Честит рожден ден!',
  buyerName: 'Ана Иванова',
  buyerEmail: 'ana@test.bg',
};

describe('validateVoucher', () => {
  it('accepts a valid form and normalises text', () => {
    const r = validateVoucher({
      ...valid,
      amount: ' 150 ',
      recipientName: '  Мама   Ина ',
      buyerEmail: ' Ana@Test.BG ',
      message: 'Ред 1\r\n\n\n\nРед 2  ',
    });
    expect(r).toEqual({
      ok: true,
      value: {
        amount: 150,
        recipientName: 'Мама Ина',
        message: 'Ред 1\n\nРед 2',
        buyerName: 'Ана Иванова',
        buyerEmail: 'ana@test.bg',
      },
    });
  });
  it.each([
    [{ amount: 19 }, 'amount'],
    [{ amount: 501 }, 'amount'],
    [{ amount: 20.5 }, 'amount'],
    [{ amount: '1e2' }, 'amount'],
    [{ amount: '' }, 'amount'],
    [{ amount: null }, 'amount'],
    [{ recipientName: '   ' }, 'recipientName'],
    [{ recipientName: 'я'.repeat(61) }, 'recipientName'],
    [{ message: 'я'.repeat(MESSAGE_MAX + 1) }, 'message'],
    [{ buyerName: 'А' }, 'buyerName'],
    [{ buyerName: 'я'.repeat(81) }, 'buyerName'],
    [{ buyerEmail: '' }, 'buyerEmail'],
    [{ buyerEmail: 'ana@test' }, 'buyerEmail'],
    [{ buyerEmail: 'ana test@x.bg' }, 'buyerEmail'],
    [{ buyerEmail: `${'a'.repeat(250)}@x.bg` }, 'buyerEmail'],
  ])('rejects %j', (patch, field) => {
    const r = validateVoucher({ ...valid, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors)).toEqual([field]);
  });
  it('accepts the boundaries 20 and 500 € and exactly 300 characters (emoji = 1)', () => {
    expect(validateVoucher({ ...valid, amount: 20 }).ok).toBe(true);
    expect(validateVoucher({ ...valid, amount: 500 }).ok).toBe(true);
    expect(validateVoucher({ ...valid, message: '💖'.repeat(300) }).ok).toBe(true);
  });
  it('handles garbage input', () => {
    expect(validateVoucher(null).ok).toBe(false);
    expect(validateVoucher('x').ok).toBe(false);
  });
  it('strips control characters and keeps special characters', () => {
    expect(cleanMessage('Здравей\u0000 <b>"Ина"</b> & 😊')).toBe('Здравей <b>"Ина"</b> & 😊');
  });
});

describe('voucher codes', () => {
  it('generates readable codes in the expected format', () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateVoucherCode()));
    expect(codes.size).toBe(200);
    for (const c of codes) expect(c).toMatch(CODE_PATTERN);
  });
  it('skips biased bytes (rejection sampling)', () => {
    const fill = vi
      .fn((b: Uint8Array<ArrayBuffer>) => b.fill(255))
      .mockImplementationOnce((b) => b.fill(0));
    expect(generateVoucherCode(fill)).toBe('MP-AAAA-AAAA');
  });
  it('normalises what the admin types', () => {
    expect(normalizeCode(' mp 7kq4 xn2p ')).toBe('MP-7KQ4-XN2P');
    expect(normalizeCode('7KQ4XN2P')).toBe('MP-7KQ4-XN2P');
    expect(normalizeCode('MP-7KQ4-XN2')).toBeNull();
    expect(normalizeCode('MP-0OIL-XN2P')).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });
});

describe('formatEuro', () => {
  it('formats whole and fractional euros', () => {
    expect(formatEuro(100)).toBe('100 €');
    expect(formatEuro(10.5)).toBe('10,50 €');
  });
});

describe('site origins', () => {
  const sites = parseSiteUrls(
    'https://delyansl-123.github.io/Microblading-Mariya-Peeva/, http://localhost:5173, http://evil.com, nonsense',
  );
  it('keeps https sites and http localhost only', () => {
    expect(sites).toEqual([
      'https://delyansl-123.github.io/Microblading-Mariya-Peeva',
      'http://localhost:5173',
    ]);
  });
  it('maps the request origin to the configured site', () => {
    expect(siteForOrigin('https://delyansl-123.github.io', sites)).toBe(sites[0]);
    expect(siteForOrigin('https://evil.github.io', sites)).toBeNull();
    expect(siteForOrigin(null, sites)).toBeNull();
  });
});

describe('checkoutForm', () => {
  it('builds a one-off EUR payment with the voucher id in metadata', () => {
    const f = checkoutForm({
      voucherId: 'v1',
      amountCents: 15000,
      buyerEmail: 'ana@test.bg',
      recipientName: 'Мама',
      successUrl: 'https://s/voucher.html?t=x&paid=1',
      cancelUrl: 'https://s/gift.html?cancelled=1',
      expiresAt: 1800000000,
    });
    expect(f.get('mode')).toBe('payment');
    expect(f.get('line_items[0][price_data][currency]')).toBe('eur');
    expect(f.get('line_items[0][price_data][unit_amount]')).toBe('15000');
    expect(f.get('metadata[voucher_id]')).toBe('v1');
    expect(f.get('client_reference_id')).toBe('v1');
    expect(f.get('customer_email')).toBe('ana@test.bg');
    expect(f.get('success_url')).toBe('https://s/voucher.html?t=x&paid=1');
    expect(f.get('line_items[0][price_data][product_data][name]')).toBe('Подаръчен ваучер · 150 €');
  });
});

describe('verifyStripeSignature', () => {
  const secret = 'whsec_test_secret';
  const payload = '{"id":"evt_1","type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  // Reference signature computed with Node's crypto, as Stripe documents it.
  const sig = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');

  it('accepts a valid signature', async () => {
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, t + 10)).toBe(true);
    expect(await verifyStripeSignature(payload, `t=${t},v1=bad,v1=${sig}`, secret, t)).toBe(true);
  });
  it('rejects a tampered payload, wrong secret, old timestamp or missing header', async () => {
    expect(await verifyStripeSignature(`${payload} `, `t=${t},v1=${sig}`, secret, t)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, 'whsec_other', t)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, t + 301)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret, t)).toBe(false);
    expect(await verifyStripeSignature(payload, `v1=${sig}`, secret, t)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, '', t)).toBe(false);
  });
});

const config = { url: 'https://abc.supabase.co', key: 'sb_publishable_test' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('startCheckout', () => {
  it('posts the form to the Edge Function and returns the Stripe URL', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(json({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }));
    await expect(startCheckout(config, valid, fetchImpl)).resolves.toBe(
      'https://checkout.stripe.com/c/pay/cs_test_1',
    );
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/functions/v1/voucher-checkout');
    expect(init.headers.apikey).toBe('sb_publishable_test');
    expect(JSON.parse(init.body)).toEqual(valid);
  });
  it('refuses to redirect anywhere but Stripe', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ url: 'https://evil.example/pay' }));
    await expect(startCheckout(config, valid, fetchImpl)).rejects.toThrow(/Нещо се обърка/);
  });
  it('maps server errors to friendly messages with field errors', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(json({ error: 'invalid_input', fields: { amount: 'X' } }, 400));
    await expect(startCheckout(config, valid, fetchImpl)).rejects.toMatchObject({
      code: 'invalid_input',
      fields: { amount: 'X' },
    });
    await expect(
      startCheckout(
        config,
        valid,
        vi.fn().mockResolvedValue(json({ error: 'payments_not_configured' }, 503)),
      ),
    ).rejects.toThrow(/все още не е активирано/);
    await expect(
      startCheckout(config, valid, vi.fn().mockRejectedValue(new TypeError('x'))),
    ).rejects.toThrow(/Няма връзка/);
  });
});

describe('fetchVoucher', () => {
  const token = '6c9179c4-ab2d-41b6-9449-1e387effb1e9';
  it('reads one voucher by its secret token', async () => {
    const row = { status: 'paid', code: 'MP-AAAA-BBBB' };
    const fetchImpl = vi.fn().mockResolvedValue(json([row]));
    await expect(fetchVoucher(config, token, fetchImpl)).resolves.toEqual(row);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://abc.supabase.co/rest/v1/rpc/voucher_public');
    expect(JSON.parse(init.body)).toEqual({ p_token: token });
  });
  it('returns null for an unknown token and throws on HTTP errors', async () => {
    await expect(
      fetchVoucher(config, token, vi.fn().mockResolvedValue(json([]))),
    ).resolves.toBeNull();
    await expect(
      fetchVoucher(config, token, vi.fn().mockResolvedValue(json({}, 500))),
    ).rejects.toThrow();
  });
  it('validates tokens', () => {
    expect(isVoucherToken(token)).toBe(true);
    expect(isVoucherToken('abc')).toBe(false);
    expect(isVoucherToken(null)).toBe(false);
  });
});

describe('voucher state & dates', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  it('derives active / expired / redeemed', () => {
    expect(voucherState({ status: 'paid', expires_at: '2027-12-01T10:00:00Z' }, now)).toBe(
      'active',
    );
    expect(voucherState({ status: 'paid', expires_at: '2026-11-01T10:00:00Z' }, now)).toBe(
      'expired',
    );
    expect(voucherState({ status: 'redeemed', expires_at: '2027-12-01T10:00:00Z' }, now)).toBe(
      'redeemed',
    );
  });
  it('formats dates in the studio time zone', () => {
    expect(voucherDate('2027-11-30T23:30:00Z')).toBe('01.12.2027');
  });
});
