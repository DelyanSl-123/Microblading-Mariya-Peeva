/*
 * Studio contact details – the ONE place to edit them.
 * PLACEHOLDER until the owner gives the real ones: the legal details
 * (business form, EIK, address, e-mail) shown on the legal pages.
 * index.html receives these values at build time (see contactHtml() in vite.config.ts),
 * the scripts import them directly.
 */
export interface StudioContacts {
  /** International format, digits only after "+", e.g. "+359888000000". */
  phone: string;
  /** How the number is shown to people. */
  phoneDisplay: string;
  /** Instagram username without "@"; empty = open the Instagram home / inbox instead of the profile / a direct chat. */
  instagram: string;
  /** Full address of the Facebook page; empty = there is none yet. */
  facebook: string;
  /** Full address of the TikTok profile; empty = there is none. */
  tiktok: string;
  /** Full Google Maps address of the Google Business Profile (https://www.google.com/maps/place/…). */
  googleProfile: string;
  /** Text prefilled in the WhatsApp chat. */
  whatsappText: string;
  /** Where the studio is (shown in Контакти, on the map and in the structured data). */
  studio: {
    /** Name on the door, e.g. the salon the studio is in. */
    name: string;
    street: string;
    district: string;
    city: string;
    /** Where the studio is on the map, for the structured data; null = not known yet. */
    geo: { latitude: number; longitude: number } | null;
  };
  /** Details the legal pages must show (ЗЕТ чл. 4, ОРЗД чл. 13). Empty = shown as a placeholder. */
  legal: {
    /** Registered business, e.g. 'ЕТ „Мария Пеева“' or 'Мария Пеева ЕООД'. */
    entity: string;
    /** ЕИК / БУЛСТАТ. */
    eik: string;
    /** Registered address / studio address. */
    address: string;
    /** E-mail for privacy and complaint requests. */
    email: string;
  };
}

export const CONTACTS: StudioContacts = {
  phone: '+359894434053',
  phoneDisplay: '+359 894 434 053',
  instagram: 'mariyapeeva_browartist',
  facebook: '', // TODO: from the client
  tiktok: '', // TODO: from the client, only if there is a profile
  googleProfile: '', // TODO: from the client
  whatsappText: 'Здравейте! Искам да попитам за процедура.',
  // Given by Delyan on 2026-12-09.
  studio: {
    name: 'Студио Amaya',
    street: 'ул. „Тодор Колев“ 5',
    district: 'кв. Витоша',
    city: 'София',
    geo: null, // TODO: exact coordinates from the Google profile
  },
  legal: {
    entity: '', // PLACEHOLDER
    eik: '', // PLACEHOLDER
    address: '', // PLACEHOLDER
    email: '', // PLACEHOLDER
  },
};

/** Shown on the legal pages while a legal detail is still missing. */
export const LEGAL_PLACEHOLDERS = {
  entity: '[фирма – предстои]',
  eik: '[ЕИК – предстои]',
  address: '[адрес – предстои]',
  email: '[имейл – предстои]',
} as const;

export interface ContactLinks {
  tel: string;
  viber: string;
  whatsapp: string;
  instagram: string;
  /** Public Instagram profile page. */
  instagramProfile: string;
}

/** "ул. „Тодор Колев“ 5, кв. Витоша, гр. София" – the address on one line, without the salon name. */
export function studioAddress(c: StudioContacts = CONTACTS): string {
  const { street, district, city } = c.studio;
  return [street, district, city && `гр. ${city}`]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ');
}

/**
 * Google Maps links for the studio: a search link that opens the app / site, and the free
 * keyless embed (loaded only after a click, see modules/map-embed.ts).
 */
export function mapLinks(c: StudioContacts = CONTACTS): {
  search: string;
  link: string;
  embed: string;
} {
  const { street, district, city } = c.studio;
  const q = encodeURIComponent(
    [street, district, city, 'България']
      .map((p) => p.trim())
      .filter(Boolean)
      .join(', '),
  );
  return {
    search: `https://www.google.com/maps/search/?api=1&query=${q}`,
    // Same place without "&", for JSON-LD where an HTML-escaped "&amp;" would stay literal.
    link: `https://maps.google.com/?q=${q}`,
    embed: `https://www.google.com/maps?q=${q}&z=16&hl=bg&output=embed`,
  };
}

/** Deep links for each quick contact channel. */
export function contactLinks(c: StudioContacts = CONTACTS): ContactLinks {
  const digits = c.phone.replace(/[^\d]/g, '');
  const user = c.instagram.trim().replace(/^@/, '');
  return {
    tel: `tel:+${digits}`,
    viber: `viber://chat?number=%2B${digits}`,
    whatsapp: `https://wa.me/${digits}?text=${encodeURIComponent(c.whatsappText)}`,
    instagram: user
      ? `https://ig.me/m/${encodeURIComponent(user)}`
      : 'https://www.instagram.com/direct/inbox/',
    instagramProfile: user
      ? `https://www.instagram.com/${encodeURIComponent(user)}`
      : 'https://www.instagram.com/',
  };
}

/** The studio's profiles for schema.org sameAs: only the ones that exist. */
export const profileLinks = (c: StudioContacts = CONTACTS): string[] =>
  [contactLinks(c).instagramProfile, c.facebook, c.tiktok, c.googleProfile]
    .map((u) => u.trim())
    .filter(Boolean);

/** Fills the parts of the JSON-LD in index.html that are not plain texts. */
function fillJsonLd(html: string, c: StudioContacts): string {
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  const { geo } = c.studio;
  return html
    .replace(/\["__CONTACT_SAME_AS__"\]/g, () => json(profileLinks(c)))
    .replace(/"geo": "__CONTACT_GEO__",\s*/g, () =>
      geo ? `"geo": ${json({ '@type': 'GeoCoordinates', ...geo })},\n            ` : '',
    );
}

/** Replaces the __CONTACT_*__ and __LEGAL_*__ markers in HTML with the configured values (HTML-escaped). */
export function fillContactMarkers(html: string, c: StudioContacts = CONTACTS): string {
  const links = contactLinks(c);
  const values: Record<string, string> = {
    __CONTACT_TEL__: links.tel,
    __CONTACT_E164__: `+${c.phone.replace(/[^\d]/g, '')}`,
    __CONTACT_PHONE__: c.phoneDisplay,
    __CONTACT_VIBER__: links.viber,
    __CONTACT_WHATSAPP__: links.whatsapp,
    __CONTACT_INSTAGRAM__: links.instagram,
    __CONTACT_INSTAGRAM_PROFILE__: links.instagramProfile,
    __CONTACT_INSTAGRAM_USER__: c.instagram.trim().replace(/^@/, ''),
    // the footer opens the network's home page until the profile is known
    __CONTACT_FACEBOOK__: c.facebook.trim() || 'https://www.facebook.com/',
    __CONTACT_TIKTOK__: c.tiktok.trim() || 'https://www.tiktok.com/',
    __CONTACT_STUDIO__: c.studio.name.trim(),
    __CONTACT_STREET__: c.studio.street.trim(),
    __CONTACT_DISTRICT__: c.studio.district.trim(),
    __CONTACT_CITY__: c.studio.city.trim(),
    __CONTACT_ADDRESS__: studioAddress(c),
    __CONTACT_MAP_URL__: mapLinks(c).search,
    __CONTACT_MAP_EMBED__: mapLinks(c).embed,
    __CONTACT_MAP_LINK__: mapLinks(c).link,
    __LEGAL_ENTITY__: c.legal.entity.trim() || LEGAL_PLACEHOLDERS.entity,
    __LEGAL_EIK__: c.legal.eik.trim() || LEGAL_PLACEHOLDERS.eik,
    __LEGAL_ADDRESS__: c.legal.address.trim() || LEGAL_PLACEHOLDERS.address,
    __LEGAL_EMAIL__: c.legal.email.trim() || LEGAL_PLACEHOLDERS.email,
  };
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return fillJsonLd(html, c).replace(/__(?:CONTACT|LEGAL)_[A-Z0-9]+(?:_[A-Z0-9]+)*__/g, (m) =>
    m in values ? esc(values[m]!) : m,
  );
}
