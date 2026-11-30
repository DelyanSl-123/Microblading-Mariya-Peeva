import { describe, expect, it } from 'vitest';
import { CONTACTS, contactLinks, fillContactMarkers } from '../src/lib/contacts.ts';

const base = { ...CONTACTS, phone: '+359 888 123 456', phoneDisplay: '+359 888 123 456' };

describe('quick contact links', () => {
  it('builds tel, Viber and WhatsApp links from the phone number', () => {
    const l = contactLinks({ ...base, whatsappText: 'Здравейте & здрасти?' });
    expect(l.tel).toBe('tel:+359888123456');
    expect(l.viber).toBe('viber://chat?number=%2B359888123456');
    expect(l.whatsapp).toBe(
      'https://wa.me/359888123456?text=' + encodeURIComponent('Здравейте & здрасти?'),
    );
  });

  it('opens an Instagram direct chat when a username is set, with or without "@"', () => {
    expect(contactLinks({ ...base, instagram: 'studio.pmu' }).instagram).toBe(
      'https://ig.me/m/studio.pmu',
    );
    expect(contactLinks({ ...base, instagram: ' @studio.pmu ' }).instagram).toBe(
      'https://ig.me/m/studio.pmu',
    );
  });

  it('falls back to the Instagram inbox while the username is a placeholder', () => {
    expect(contactLinks({ ...base, instagram: '' }).instagram).toBe(
      'https://www.instagram.com/direct/inbox/',
    );
  });

  it('fills HTML markers, escapes values and keeps unknown markers', () => {
    const html =
      '<a href="__CONTACT_WHATSAPP__">__CONTACT_PHONE__</a><a href="__CONTACT_TEL__"></a>__CONTACT_OTHER__';
    const out = fillContactMarkers(html, { ...base, phoneDisplay: '<b>"0888"</b>' });
    expect(out).toContain('href="https://wa.me/359888123456?text=');
    expect(out).toContain('&lt;b&gt;&quot;0888&quot;&lt;/b&gt;');
    expect(out).toContain('href="tel:+359888123456"');
    expect(out).toContain('__CONTACT_OTHER__');
    expect(out).not.toMatch(/__CONTACT_(TEL|PHONE|WHATSAPP)__/);
  });
});
