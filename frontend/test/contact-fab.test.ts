import { beforeEach, describe, expect, it } from 'vitest';
import { initContactFab } from '../src/modules/contact-fab.ts';

describe('quick contact button', () => {
  let toggle: HTMLButtonElement;
  let menu: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = `
      <button id="outside">outside</button>
      <div data-contact-fab>
        <ul id="fab-menu" hidden><li><a href="tel:+359888000000">Обади се</a></li></ul>
        <button aria-expanded="false" aria-controls="fab-menu" data-contact-fab-toggle>Бърза връзка</button>
      </div>`;
    initContactFab(document);
    toggle = document.querySelector('[data-contact-fab-toggle]')!;
    menu = document.getElementById('fab-menu')!;
  });

  it('opens and closes with the toggle and updates aria-expanded', () => {
    toggle.click();
    expect(menu.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    expect(menu.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape and returns focus to the toggle', () => {
    toggle.click();
    menu.querySelector('a')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
  });

  it('closes on a click outside and after choosing a channel', () => {
    toggle.click();
    document.getElementById('outside')!.click();
    expect(menu.hidden).toBe(true);
    toggle.click();
    menu
      .querySelector('a')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(menu.hidden).toBe(true);
  });

  it('does nothing when the markup is missing', () => {
    document.body.innerHTML = '';
    expect(() => initContactFab(document)).not.toThrow();
  });
});
