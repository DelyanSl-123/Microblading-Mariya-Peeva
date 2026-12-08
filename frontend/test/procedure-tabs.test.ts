// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { initProcedureTabs } from '../src/modules/procedure-tabs';
import { DEFAULT_CONTENT, renderPriceTabs } from '../src/lib/site-content';

const tabs = ['brows', 'lashes', 'removal']
  .map(
    (k, i) =>
      `<button role="tab" id="tab-${k}" aria-controls="panel-${k}" aria-selected="${i === 0}" data-tab="${k}">${k}</button>`,
  )
  .join('');

function setup(hash = '') {
  history.replaceState(null, '', `/services.html${hash}`);
  document.body.innerHTML =
    `<div role="tablist" data-tabs hidden>${tabs}</div>` +
    `<div data-content="prices" data-tab-panels>${renderPriceTabs(DEFAULT_CONTENT.prices)}</div>`;
  initProcedureTabs(document);
}
const visible = () =>
  [...document.querySelectorAll<HTMLElement>('[data-panel]')]
    .filter((p) => !p.hidden)
    .map((p) => p.dataset.panel);
const tab = (k: string) => document.getElementById(`tab-${k}`) as HTMLButtonElement;

describe('procedure tabs', () => {
  beforeEach(() => setup());

  it('shows the tab bar and only the first panel', () => {
    expect(document.querySelector<HTMLElement>('[data-tabs]')!.hidden).toBe(false);
    expect(visible()).toEqual(['brows']);
    expect(tab('brows').tabIndex).toBe(0);
    expect(tab('lashes').tabIndex).toBe(-1);
  });

  it('a click shows that category and keeps it in the address', () => {
    tab('removal').click();
    expect(visible()).toEqual(['removal']);
    expect(tab('removal').getAttribute('aria-selected')).toBe('true');
    expect(tab('brows').getAttribute('aria-selected')).toBe('false');
    expect(location.hash).toBe('#removal');
  });

  it('arrow keys, Home and End move between the tabs and wrap around', () => {
    const list = document.querySelector<HTMLElement>('[data-tabs]')!;
    const key = (k: string) =>
      list.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key('ArrowLeft');
    expect(visible()).toEqual(['removal']);
    expect(document.activeElement).toBe(tab('removal'));
    key('ArrowRight');
    expect(visible()).toEqual(['brows']);
    key('End');
    expect(visible()).toEqual(['removal']);
    key('Home');
    expect(visible()).toEqual(['brows']);
    key('a');
    expect(visible()).toEqual(['brows']);
  });

  it('opens the tab named in the address; an unknown one falls back to the first', () => {
    setup('#lashes');
    expect(visible()).toEqual(['lashes']);
    setup('#nothing');
    expect(visible()).toEqual(['brows']);
  });

  it('keeps the chosen tab when the panels are rendered again', () => {
    tab('lashes').click();
    const region = document.querySelector<HTMLElement>('[data-content="prices"]')!;
    region.innerHTML = renderPriceTabs(DEFAULT_CONTENT.prices);
    region.dispatchEvent(new CustomEvent('content:change', { bubbles: true }));
    expect(visible()).toEqual(['lashes']);
  });
});
