import { describe, expect, it } from 'vitest';
import { joinPrice, splitPrice, stripCurrency } from '../src/lib/price-currency.ts';

describe('price currency (locked in the admin)', () => {
  it('splits the amount from the currency after it', () => {
    expect(splitPrice('249 €')).toEqual({ amount: '249', currency: '€', position: 'after' });
    expect(splitPrice('89–139 €')).toEqual({ amount: '89–139', currency: '€', position: 'after' });
    expect(splitPrice('от 59€')).toEqual({ amount: 'от 59', currency: '€', position: 'after' });
    expect(splitPrice('120 лв.')).toEqual({ amount: '120', currency: 'лв.', position: 'after' });
    expect(splitPrice('120 лв')).toMatchObject({ amount: '120', currency: 'лв' });
    expect(splitPrice('50 eur')).toMatchObject({ amount: '50', currency: 'EUR' });
  });

  it('keeps a currency written before the amount there', () => {
    expect(splitPrice('$49')).toEqual({ amount: '49', currency: '$', position: 'before' });
  });

  it('uses € when the price has no currency yet (new row)', () => {
    expect(splitPrice('')).toEqual({ amount: '', currency: '€', position: 'after' });
    expect(splitPrice('249')).toEqual({ amount: '249', currency: '€', position: 'after' });
  });

  it('joins the amount back with the locked currency', () => {
    expect(joinPrice('249', '€', 'after')).toBe('249 €');
    expect(joinPrice(' 89–139 ', '€', 'after')).toBe('89–139 €');
    expect(joinPrice('49', '$', 'before')).toBe('$49');
  });

  it('an empty amount stays empty, so the field is still required', () => {
    expect(joinPrice('', '€', 'after')).toBe('');
    expect(joinPrice('  ', '€', 'after')).toBe('');
    expect(joinPrice('€', '€', 'after')).toBe('');
  });

  it('a currency typed into the amount is not doubled', () => {
    expect(stripCurrency('259 €')).toBe('259');
    expect(stripCurrency('259 лв.')).toBe('259');
    expect(joinPrice('259 €', '€', 'after')).toBe('259 €');
    // words that only contain the letters stay
    expect(stripCurrency('от 59')).toBe('от 59');
  });

  it('a saved price comes back unchanged', () => {
    for (const p of ['249 €', '89–139 €', '12 €', '120 лв.', '$49']) {
      const s = splitPrice(p);
      expect(joinPrice(s.amount, s.currency, s.position)).toBe(p);
    }
  });
});
