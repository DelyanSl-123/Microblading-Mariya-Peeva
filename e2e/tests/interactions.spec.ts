import { test, expect, isMobile } from './fixtures';

test.describe('FAQ accordion', () => {
  test('first item is open and opening another closes it', async ({ page }) => {
    await page.goto('/');
    const items = page.locator('#faq details');
    await expect(items).toHaveCount(6);
    await expect(items.nth(0)).toHaveAttribute('open', '');
    await items.nth(1).locator('summary').click();
    await expect(items.nth(1)).toHaveAttribute('open', '');
    await expect(items.nth(0)).not.toHaveAttribute('open');
    await expect(items.nth(1).getByText(/12 и 24 месеца/)).toBeVisible();
  });

  test('works with the keyboard', async ({ page }) => {
    await page.goto('/');
    const summary = page.locator('#faq summary').nth(2);
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#faq details').nth(2)).toHaveAttribute('open', '');
  });
});

test.describe('Results gallery', () => {
  test('carousel of real photos right after the hero, without intro text', async ({ page }) => {
    await page.goto('/');
    const next = await page.locator('#top').evaluate((hero) => hero.nextElementSibling?.id ?? null);
    expect(next).toBe('results');
    const title = page.locator('#results-title');
    await expect(title).toHaveText('Реални резултати');
    // the heading starts on the left edge, with the photos
    expect(await title.evaluate((el) => getComputedStyle(el).textAlign)).toBe('left');
    const tb = (await title.boundingBox())!;
    const first = (await page.locator('#results-list > li').first().boundingBox())!;
    expect(Math.abs(tb.x - first.x)).toBeLessThan(2);
    await expect(page.locator('#results .section-lead')).toHaveCount(0);
    await expect(page.locator('.site-nav__list a[href="#results"]')).toHaveText('Реални резултати');

    const track = page.locator('#results-list');
    const photos = track.locator('> li');
    await expect(photos).toHaveCount(9);
    expect(await track.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    // all slides have the same size
    const sizes = await photos
      .locator('img')
      .evaluateAll((imgs) =>
        imgs.map((i) => `${Math.round(i.clientWidth)}x${Math.round(i.clientHeight)}`),
      );
    expect(new Set(sizes).size).toBe(1);

    const prev = page.getByRole('button', { name: 'Предишна снимка' });
    const nextBtn = page.getByRole('button', { name: 'Следваща снимка' });
    const count = page.locator('#results [data-carousel-count]');
    // both buttons always look and work the same; the carousel loops
    await expect(prev).toBeEnabled();
    await expect(nextBtn).toBeEnabled();
    const look = (b: typeof prev) =>
      b.evaluate((el) => {
        const cs = getComputedStyle(el);
        const svg = el.querySelector('svg')!.getBoundingClientRect();
        return [cs.opacity, cs.color, cs.borderColor, svg.width, svg.height].join('|');
      });
    expect(await look(prev)).toBe(await look(nextBtn));
    await expect(count).toHaveText('1 / 9');
    await nextBtn.click();
    await expect(count).toHaveText('2 / 9');
    await prev.click();
    await expect(count).toHaveText('1 / 9');
    // "previous" on the first photo goes to the end, "next" at the end back to the first
    await prev.click();
    await expect
      .poll(() => track.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft))
      .toBeLessThan(3);
    await expect(count).not.toHaveText('1 / 9');
    await nextBtn.click();
    await expect(count).toHaveText('1 / 9');

    // every photo opens in full size; there is no separate gallery page any more
    for (const link of await photos.locator('a').all()) {
      await expect(link).toHaveAttribute('href', /^images\/results\/ba-\d{2}-full\.webp$/);
    }
    await expect(page.getByRole('link', { name: 'Виж всички резултати' })).toHaveCount(0);
    await expect(page.locator('#results a[href*="instagram"]')).toHaveCount(0);
    await expect(page.locator('a[href*="gallery.html"]')).toHaveCount(0);
  });
});

test.describe('Google reviews', () => {
  test('carousel of real reviews right after the photos', async ({ page }) => {
    await page.goto('/');
    const after = await page
      .locator('#results')
      .evaluate((el) => el.nextElementSibling?.id ?? null);
    expect(after).toBe('reviews');
    await expect(page.locator('#reviews-title')).toHaveText('Какво казват хората');

    const track = page.locator('#reviews-list');
    const cards = track.locator('> li');
    await expect(cards).toHaveCount(10);
    expect(await track.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    for (const card of await cards.all()) {
      await expect(card.locator('.review__stars')).toHaveAttribute(
        'aria-label',
        /^[1-5] от 5 звезди$/,
      );
      await expect(card.locator('.review__author')).not.toBeEmpty();
      await expect(card.locator('.review__text')).not.toBeEmpty();
      await expect(card.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/);
    }
    // newest first, verbatim text from Google
    await expect(cards.first().locator('.review__author')).toHaveText('Кристина Асенова');
    await expect(cards.first().locator('.review__text')).toContainText('Препоръчвам я с две ръце!');

    // long reviews start shortened and open in full with "Прочети още"
    const long = cards.filter({ hasText: 'Eli Petrova' });
    const more = long.getByRole('button', { name: 'Прочети още' });
    await long.scrollIntoViewIfNeeded();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    const shortH = (await long.locator('.review__text').boundingBox())!.height;
    await more.click();
    await expect(long.getByRole('button', { name: 'Скрий' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect((await long.locator('.review__text').boundingBox())!.height).toBeGreaterThan(shortH);
    await expect(cards.filter({ hasText: 'Monica Gerova' }).locator('.review__more')).toHaveCount(
      0,
    );
    await track.evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }));

    const count = page.locator('#reviews [data-carousel-count]');
    await expect(count).toHaveText('1 / 10');
    await page.getByRole('button', { name: 'Следващо мнение' }).click();
    await expect(count).toHaveText('2 / 10');
    await page.getByRole('button', { name: 'Предишно мнение' }).click();
    await expect(count).toHaveText('1 / 10');

    const google = page.getByRole('link', { name: /Виж всички в Google/ });
    await expect(google).toHaveAttribute('href', /^https:\/\/(share\.google|www\.google\.)/);
    await expect(google).toHaveAttribute('target', '_blank');
    await expect(google).toHaveAttribute('rel', /noopener/);
  });

  test('publish times are worked out from today, not fixed', async ({ page }) => {
    const card = (name: string) =>
      page.locator('#reviews-list > li').filter({ hasText: name }).locator('time');
    await page.clock.setFixedTime(new Date('2026-12-04T10:00:00Z'));
    await page.goto('/');
    await expect(card('Кристина Асенова')).toHaveText('преди 2 дни');
    await expect(card('Velizara Kamenova')).toHaveText('преди седмица');
    await expect(card('Monica Gerova')).toHaveText('преди месец');
    await expect(card('Eli Petrova')).toHaveText('преди 2 месеца');
    // a month later every label has moved on by itself
    await page.clock.setFixedTime(new Date('2027-01-05T10:00:00Z'));
    await page.reload();
    await expect(card('Кристина Асенова')).toHaveText('преди месец');
    await expect(card('Monica Gerova')).toHaveText('преди 2 месеца');
    await expect(card('Eli Petrova')).toHaveText('преди 3 месеца');
    await page.clock.setFixedTime(new Date('2027-11-05T10:00:00Z'));
    await page.reload();
    await expect(card('Eli Petrova')).toHaveText('преди година');
  });
});

test.describe('Mobile only', () => {
  test.skip(({ page }) => !isMobile(page), 'mobile layout');

  test('hamburger menu opens, navigates and closes with Escape', async ({ page }) => {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Отвори менюто' });
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Затвори менюто' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
    await toggle.click();
    await page
      .getByRole('navigation', { name: 'Основна навигация' })
      .getByRole('link', { name: 'Контакти' })
      .click();
    await expect(page).toHaveURL(/#contact$/);
    await expect(page.getByRole('navigation', { name: 'Основна навигация' })).toBeHidden();
    // "Процедури" in the menu opens their own page
    await toggle.click();
    await page
      .getByRole('navigation', { name: 'Основна навигация' })
      .getByRole('link', { name: 'Процедури' })
      .click();
    await expect(page).toHaveURL(/\/services\.html$/);
    await expect(page.getByRole('heading', { level: 1, name: /^Процедури/ })).toBeVisible();
  });

  test('open hamburger menu closes on a tap outside it, but not on the header', async ({
    page,
  }) => {
    for (const path of ['/', '/services.html']) {
      await page.goto(path);
      const nav = page.getByRole('navigation', { name: 'Основна навигация' });
      await page.getByRole('button', { name: 'Отвори менюто' }).click();
      await expect(nav).toBeVisible();
      // Theme switch in the header keeps the menu open
      await page.locator('[data-theme-toggle]').click();
      await expect(nav).toBeVisible();
      // Tap on the page just below the open menu (the hero) closes it
      const box = (await nav.boundingBox())!;
      await page.mouse.click(8, box.y + box.height + 16);
      await expect(nav).toBeHidden();
      await expect(page.getByRole('button', { name: 'Отвори менюто' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      // Tapping inside the menu (not on a link) does not close it
      await page.getByRole('button', { name: 'Отвори менюто' }).click();
      await nav.click({ position: { x: 5, y: 5 } });
      await expect(nav).toBeVisible();
      // Toggle button still closes it
      await page.getByRole('button', { name: 'Затвори менюто' }).click();
      await expect(nav).toBeHidden();
    }
  });

  test('hamburger menu leaves out "Реални резултати" and "За мен" on every page', async ({
    page,
  }) => {
    for (const path of ['/', '/services.html', '/prices.html']) {
      await page.goto(path);
      await page.getByRole('button', { name: 'Отвори менюто' }).click();
      const nav = page.getByRole('navigation', { name: 'Основна навигация' });
      await expect(nav.getByRole('link', { name: 'Реални резултати' })).toBeHidden();
      await expect(nav.getByRole('link', { name: 'За мен' })).toBeHidden();
      await expect(nav.getByRole('link', { name: 'Процедури' })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Контакти' })).toBeVisible();
      // the sections themselves stay on the home page
      if (path === '/') {
        await expect(page.locator('#results')).toHaveCount(1);
        await expect(page.locator('#about')).toHaveCount(1);
      }
    }
  });

  test('keyboard: Escape returns focus to the menu button', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Отвори менюто' }).click();
    await page
      .getByRole('navigation', { name: 'Основна навигация' })
      .getByRole('link')
      .first()
      .focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Отвори менюто' })).toBeFocused();
  });

  test('sticky bar invites to call and hides over the work-day calendar', async ({ page }) => {
    await page.goto('/');
    const bar = page.locator('[data-sticky-cta]');
    await page.mouse.wheel(0, 1200);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('Запази час по телефона');
    await expect(bar.getByRole('link', { name: 'Обади се' })).toHaveAttribute(
      'href',
      'tel:+359894434053',
    );
    await page.locator('#booking').scrollIntoViewIfNeeded();
    await expect(bar).toHaveClass(/is-away/);
  });

  test('touch targets are at least 44px', async ({ page }) => {
    await page.goto('/');
    const small = await page
      .locator('header button, header a, .btn, .chip, .socials a, summary')
      .evaluateAll((els) =>
        els
          .filter((e) => (e as HTMLElement).offsetParent !== null)
          .map((e) => ({
            t: (e.textContent ?? '').trim().slice(0, 20),
            h: e.getBoundingClientRect().height,
          }))
          .filter((r) => r.h < 44),
      );
    expect(small).toEqual([]);
  });
});
