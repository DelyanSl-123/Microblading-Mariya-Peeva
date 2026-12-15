// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { initAdminTabs } from '../src/modules/admin-tabs';

const ids: [string, string][] = [
  ['work-days', 'Работни дни'],
  ['prices', 'Ценоразпис'],
  ['password', 'Парола'],
];

function setup(hash = '') {
  history.replaceState(null, '', `/account.html${hash}`);
  document.body.innerHTML =
    `<div data-admin-menu><button type="button" aria-expanded="false" data-admin-menu-toggle>` +
    `Меню <span data-admin-menu-current>Работни дни</span></button>` +
    `<nav data-admin-tabs hidden>${ids.map(([id, t]) => `<a href="#${id}">${t}</a>`).join('')}</nav></div>` +
    `<p id="outside">x</p>` +
    ids.map(([id]) => `<section id="${id}" data-admin-panel tabindex="-1"></section>`).join('');
  initAdminTabs(document);
}
const toggle = () => document.querySelector<HTMLButtonElement>('[data-admin-menu-toggle]')!;
const nav = () => document.querySelector<HTMLElement>('[data-admin-tabs]')!;
const label = () => document.querySelector('[data-admin-menu-current]')!.textContent;
const visible = () =>
  [...document.querySelectorAll<HTMLElement>('[data-admin-panel]')]
    .filter((p) => !p.hidden)
    .map((p) => p.id);
const link = (id: string) => document.querySelector<HTMLAnchorElement>(`a[href="#${id}"]`)!;

describe('admin section menu', () => {
  beforeEach(() => setup());

  it('starts closed on the first section', () => {
    expect(nav().hidden).toBe(true);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(visible()).toEqual(['work-days']);
    expect(label()).toBe('Работни дни');
  });

  it('opens on the button and focuses the current section link', () => {
    toggle().click();
    expect(nav().hidden).toBe(false);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(link('work-days'));
    toggle().click();
    expect(nav().hidden).toBe(true);
  });

  it('a link shows its section, closes the menu and names the section on the button', () => {
    toggle().click();
    link('prices').click();
    expect(visible()).toEqual(['prices']);
    expect(nav().hidden).toBe(true);
    expect(label()).toBe('Ценоразпис');
    expect(location.hash).toBe('#prices');
    expect(link('prices').getAttribute('aria-current')).toBe('page');
    expect(link('work-days').hasAttribute('aria-current')).toBe(false);
  });

  it('Escape closes it and returns focus to the button', () => {
    toggle().click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(nav().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it('a click outside closes it, a click inside does not', () => {
    toggle().click();
    nav().click();
    expect(nav().hidden).toBe(false);
    document.getElementById('outside')!.click();
    expect(nav().hidden).toBe(true);
    expect(visible()).toEqual(['work-days']);
  });

  it('opens the section from the URL; an unknown hash falls back to the first', () => {
    setup('#password');
    expect(visible()).toEqual(['password']);
    expect(label()).toBe('Парола');
    setup('#nope');
    expect(visible()).toEqual(['work-days']);
  });
});
