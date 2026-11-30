/*
 * Studio contact details – the ONE place to edit them.
 * PLACEHOLDER until the owner gives the real one: Instagram username.
 * index.html receives these values at build time (see contactHtml() in vite.config.ts),
 * the scripts import them directly.
 */
export interface StudioContacts {
  /** International format, digits only after "+", e.g. "+359888000000". */
  phone: string;
  /** How the number is shown to people. */
  phoneDisplay: string;
  /** Instagram username without "@"; empty = open the Instagram inbox instead of a direct chat. */
  instagram: string;
  /** Text prefilled in the WhatsApp chat. */
  whatsappText: string;
}

export const CONTACTS: StudioContacts = {
  phone: '+359894434053',
  phoneDisplay: '+359 894 434 053',
  instagram: '', // PLACEHOLDER – e.g. 'mariya.peeva.pmu'
  whatsappText: 'Здравейте! Искам да попитам за процедура.',
};

export interface ContactLinks {
  tel: string;
  viber: string;
  whatsapp: string;
  instagram: string;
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
  };
}

/** Replaces the __CONTACT_*__ markers in HTML with the configured values (HTML-escaped). */
export function fillContactMarkers(html: string, c: StudioContacts = CONTACTS): string {
  const links = contactLinks(c);
  const values: Record<string, string> = {
    __CONTACT_TEL__: links.tel,
    __CONTACT_E164__: `+${c.phone.replace(/[^\d]/g, '')}`,
    __CONTACT_PHONE__: c.phoneDisplay,
    __CONTACT_VIBER__: links.viber,
    __CONTACT_WHATSAPP__: links.whatsapp,
    __CONTACT_INSTAGRAM__: links.instagram,
  };
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return html.replace(/__CONTACT_[A-Z0-9]+__/g, (m) => (m in values ? esc(values[m]!) : m));
}
