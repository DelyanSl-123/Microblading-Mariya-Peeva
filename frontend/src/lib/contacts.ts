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
  /** Text prefilled in the WhatsApp chat. */
  whatsappText: string;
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
  whatsappText: 'Здравейте! Искам да попитам за процедура.',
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
    __LEGAL_ENTITY__: c.legal.entity.trim() || LEGAL_PLACEHOLDERS.entity,
    __LEGAL_EIK__: c.legal.eik.trim() || LEGAL_PLACEHOLDERS.eik,
    __LEGAL_ADDRESS__: c.legal.address.trim() || LEGAL_PLACEHOLDERS.address,
    __LEGAL_EMAIL__: c.legal.email.trim() || LEGAL_PLACEHOLDERS.email,
  };
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return html.replace(/__(?:CONTACT|LEGAL)_[A-Z0-9]+(?:_[A-Z0-9]+)*__/g, (m) =>
    m in values ? esc(values[m]!) : m,
  );
}
