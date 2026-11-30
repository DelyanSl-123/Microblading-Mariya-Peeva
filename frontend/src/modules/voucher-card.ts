/** Fills the voucher card markup ([data-voucher-card] with [data-v="…"] slots). */
import { formatEuro } from '../../../supabase/functions/_shared/vouchers.ts';

export interface CardData {
  amount: number | null;
  recipient: string;
  message: string;
  from: string;
  code?: string | null;
  expires?: string;
  stamp?: string;
}

export function fillCard(card: HTMLElement, d: CardData): void {
  const slot = (name: string) => card.querySelector<HTMLElement>(`[data-v="${name}"]`);
  const set = (name: string, text: string) => {
    const el = slot(name);
    if (el) el.textContent = text;
  };
  set('amount', d.amount ? formatEuro(d.amount) : '— €');
  set('recipient', d.recipient || 'теб');
  set('message', d.message);
  slot('message')!.hidden = !d.message;
  set('from', d.from ? `С обич, ${d.from}` : '');
  slot('from')!.hidden = !d.from;
  if (d.code !== undefined) set('code', d.code ?? 'MP-····-····');
  if (d.expires) set('expires', d.expires);
  const stamp = slot('stamp');
  if (stamp) {
    stamp.textContent = d.stamp ?? '';
    stamp.hidden = !d.stamp;
  }
  card.dataset.state = d.stamp ? 'void' : 'ok';
}
