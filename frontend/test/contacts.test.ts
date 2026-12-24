import { describe, expect, it } from 'vitest';
import {
  CONTACTS,
  LEGAL_PLACEHOLDERS,
  contactLinks,
  fillContactMarkers,
  mapLinks,
  studioAddress,
} from '../src/lib/contacts.ts';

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

  it('links the public Instagram profile, with or without "@"', () => {
    expect(contactLinks({ ...base, instagram: ' @mariyapeeva_browartist ' }).instagramProfile).toBe(
      'https://www.instagram.com/mariyapeeva_browartist',
    );
    expect(contactLinks({ ...base, instagram: '' }).instagramProfile).toBe(
      'https://www.instagram.com/',
    );
  });

  it('fills markers whose names contain underscores', () => {
    const out = fillContactMarkers(
      '<a href="__CONTACT_INSTAGRAM_PROFILE__">@__CONTACT_INSTAGRAM_USER__</a>',
      { ...base, instagram: '@mariyapeeva_browartist' },
    );
    expect(out).toBe(
      '<a href="https://www.instagram.com/mariyapeeva_browartist">@mariyapeeva_browartist</a>',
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

  it('shows a clear placeholder for every missing legal detail', () => {
    const html = '__LEGAL_ENTITY__|__LEGAL_EIK__|__LEGAL_ADDRESS__|__LEGAL_EMAIL__';
    const empty = { entity: '', eik: ' ', address: '', email: '' };
    expect(fillContactMarkers(html, { ...base, legal: empty })).toBe(
      [
        LEGAL_PLACEHOLDERS.entity,
        LEGAL_PLACEHOLDERS.eik,
        LEGAL_PLACEHOLDERS.address,
        LEGAL_PLACEHOLDERS.email,
      ].join('|'),
    );
  });

  it('fills and escapes the legal details once they are known', () => {
    const legal = {
      entity: 'ЕТ „Мария Пеева“',
      eik: '123456789',
      address: 'гр. София, ул. <Примерна> 1',
      email: 'studio@example.com',
    };
    const out = fillContactMarkers(
      '__LEGAL_ENTITY__ __LEGAL_EIK__ __LEGAL_ADDRESS__ __LEGAL_EMAIL__',
      {
        ...base,
        legal,
      },
    );
    expect(out).toBe(
      'ЕТ „Мария Пеева“ 123456789 гр. София, ул. &lt;Примерна&gt; 1 studio@example.com',
    );
  });
});

describe('studio address and map', () => {
  it('has the real studio address (given 2026-12-09)', () => {
    expect(CONTACTS.studio).toEqual({
      name: 'Студио Amaya',
      street: 'ул. „Тодор Колев“ 5',
      district: 'кв. Витоша',
      city: 'София',
      geo: null, // not known yet
    });
    expect(studioAddress()).toBe('ул. „Тодор Колев“ 5, кв. Витоша, гр. София');
  });
  it('skips empty parts of the address', () => {
    const studio = { name: '', street: ' ул. А 1 ', district: '', city: 'София', geo: null };
    expect(studioAddress({ ...base, studio })).toBe('ул. А 1, гр. София');
  });
  it('builds Google Maps links with the encoded address', () => {
    const { search, link, embed } = mapLinks();
    const q = encodeURIComponent('ул. „Тодор Колев“ 5, кв. Витоша, София, България');
    expect(search).toBe(`https://www.google.com/maps/search/?api=1&query=${q}`);
    expect(link).toBe(`https://maps.google.com/?q=${q}`);
    expect(link).not.toContain('&');
    expect(embed).toBe(`https://www.google.com/maps?q=${q}&z=16&hl=bg&output=embed`);
  });
  it('cannot break out of an attribute through the address', () => {
    const studio = {
      name: '"><script>',
      street: 'ул. "Б" 2',
      district: '',
      city: 'София',
      geo: null,
    };
    const out = fillContactMarkers(
      '<a title="__CONTACT_STUDIO__" href="__CONTACT_MAP_URL__">__CONTACT_ADDRESS__</a>',
      { ...base, studio },
    );
    expect(out).not.toMatch(/<script>|"><|"Б"/);
    expect(out).toContain('&amp;query=');
  });
  it('structured data: only the profiles and the coordinates that are known', () => {
    const html = '{ "geo": "__CONTACT_GEO__",\n "sameAs": ["__CONTACT_SAME_AS__"] }';
    const read = (c: typeof base) =>
      JSON.parse(fillContactMarkers(html, c)) as { geo?: unknown; sameAs: string[] };
    const ig = contactLinks(base).instagramProfile;
    expect(read({ ...base, facebook: '', tiktok: '', googleProfile: '' })).toEqual({
      sameAs: [ig],
    });
    const full = {
      ...base,
      facebook: 'https://www.facebook.com/x?a=1&b=2',
      tiktok: '',
      googleProfile: 'https://www.google.com/maps/place/x',
      studio: { ...base.studio, geo: { latitude: 42.5, longitude: 23.25 } },
    };
    expect(read(full)).toEqual({
      geo: { '@type': 'GeoCoordinates', latitude: 42.5, longitude: 23.25 },
      sameAs: [ig, full.facebook, full.googleProfile],
    });
  });
});
