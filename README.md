# Mariya Peeva PMU Studio

Фирмен сайт за студио за перманентен грим (микроблейдинг, пудрови вежди, акварелни устни, очна линия)
с онлайн записване на час. Изграден по дизайна от Figma – страница **„Вариант 3 — Коментари на клиента“**
(desktop 1440 + mobile 390, светла и тъмна тема).

| Desktop (светла)                        | Desktop (тъмна)                        | Mobile (светла)                        | Mobile (тъмна)                        |
| --------------------------------------- | -------------------------------------- | -------------------------------------- | ------------------------------------- |
| ![](docs/screenshots/desktop-light.jpg) | ![](docs/screenshots/desktop-dark.jpg) | ![](docs/screenshots/mobile-light.jpg) | ![](docs/screenshots/mobile-dark.jpg) |

## Архитектура

```
frontend/   Vite + TypeScript (без framework), чист CSS с design tokens, self-hosted шрифтове
backend/    Node 22 + Express 5 + TypeScript, SQLite (node:sqlite), zod валидация, helmet, rate limit
e2e/        Playwright тестове (desktop + mobile), axe-core проверки за достъпност
supabase/   Supabase (Free): CLI конфигурация, SQL миграции, pgTAP тестове – виж docs/supabase.md
.github/    GitHub Actions: lint, typecheck, unit/API тестове, E2E, Lighthouse, Supabase DB, keep-alive
```

В production backend-ът сервира готовия frontend (`frontend/dist`) и API-то на един порт.

### Онлайн записване (Supabase)

Посетителят избира работен ден и свободен час от календара на началната страница и оставя име, телефон и
имейл. Часът е зает, докато администраторът го потвърди или откаже в „Запазени часове“; отговорът отива по
имейл, а потвърденият час – в неговия Google календар (виж
[docs/supabase.md](docs/supabase.md#запазване-на-час-от-сайта-от-30122026)). Може и по телефона.
Няма регистрация и клиентски профили. Express API-то по-долу е от първата версия и сайтът вече
не го използва; ще бъде премахнато отделно.

### API (стара версия, не се използва от сайта)

| Метод | Път                          | Описание                                                                        |
| ----- | ---------------------------- | ------------------------------------------------------------------------------- |
| GET   | `/api/health`                | Health check (200 / 503 ако базата не отговаря)                                 |
| GET   | `/api/services`              | Списък с услуги и цени (EUR)                                                    |
| GET   | `/api/slots?date=YYYY-MM-DD` | Свободни часове за дата (422 при невалидна/минала/неделя/твърде далечна дата)   |
| GET   | `/api/slots/next`            | Първият свободен час (за мобилната лента „Свободен час“)                        |
| POST  | `/api/bookings`              | Нова заявка → 201; 409 зает час; 415 не-JSON; 422 грешни полета; 429 rate limit |
| GET   | `/api/bookings`              | Списък заявки за администратор (`Authorization: Bearer $ADMIN_TOKEN`)           |

Грешките са в единен формат: `{ "error": { "code", "message", "fields?" } }`.

**Правила за записване:** понеделник–събота, часове 09:00 / 10:30 / 13:00 / 15:30 / 17:00, от утре до 60 дни напред
(часова зона Europe/Sofia). Един активен запис на час – гарантирано от уникален индекс в базата.

**Сигурност:** CSP без inline скриптове, HSTS (production), nosniff, frame-ancestors none, лимит 10 KB на тялото,
rate limit на POST, honeypot срещу ботове, само JSON (защита от CSRF чрез форми), параметризирани заявки,
логове без лични данни. Известяване по имейл чрез Resend (по избор, през `RESEND_API_KEY`).

## Локална разработка

```bash
nvm use            # Node 22
npm ci
cp .env.example .env
npm run dev        # backend :3000 + Vite :5173 (proxy към /api)
```

Production билд: `npm run build && npm start` → http://localhost:3000

## Тестове

| Команда              | Какво проверява                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run lint`       | Prettier                                                                                                |
| `npm run typecheck`  | TypeScript (frontend, backend, e2e)                                                                     |
| `npm test`           | Unit + API тестове (Vitest + Supertest), coverage праг 90% за backend                                   |
| `npm run test:e2e`   | Playwright, desktop 1440 и Pixel 7: потоци, axe (WCAG 2.1 AA) светла/тъмна тема, без хоризонтален скрол |
| `npm run lighthouse` | Lighthouse CI: a11y ≥ 95, SEO ≥ 90, best practices ≥ 90 (грешка), performance ≥ 85 (предупреждение)     |

E2E изисква билд (`npm run build`) – тестовете вдигат production сървъра с база в паметта.

## Конфигурация

Вижте [`.env.example`](.env.example). Настройка на Supabase (акаунт, ключове, GitHub Variables/Secrets):
[`docs/supabase.md`](docs/supabase.md). При билд `VITE_SITE_URL` задава домейна за canonical, Open Graph, sitemap и robots.

## SEO

- Заглавие, описание, canonical, Open Graph и Twitter карта за началната страница и политиката за поверителност.
- Входът за администратора, „Работни дни“ и 404 са с `noindex` и не са в `sitemap.xml`.
- Structured data (JSON-LD): `WebSite`, `BeautySalon`, `Person` в `frontend/index.html`; `FAQPage` се генерира при билд от
  секцията ЧЗВ (`frontend/src/lib/seo.ts`), така че въпросите в Google винаги съвпадат със сайта.
- `robots.txt` и `sitemap.xml` (с `lastmod`) се генерират при билд от `VITE_SITE_URL`.
- Google Search Console (безплатно): добавете сайта като „URL prefix“, изберете „HTML tag“ и запишете само токена в
  GitHub → Settings → Secrets and variables → Actions → Variables като `GOOGLE_SITE_VERIFICATION`. След деплой
  потвърдете и подайте `sitemap.xml`.
- На `github.io/<repo>/` търсачките не четат `robots.txt` (той трябва да е в корена на домейна), затова sitemap се подава
  ръчно в Search Console. Със собствен домейн това отпада.

## Placeholder съдържание (за потвърждение от студиото)

- Адрес (в schema е само „София“, без улица), работно време, домейн `example.com`
- Цени и продължителности на процедурите (в евро); цената на ламиниране на мигли (от 50 €, 1 ч.) е примерна
- Секцията с отзиви е премахната по дизайн 3.1 до получаване на реални отзиви; статистиките в hero са заменени с факти за услугата (по-късно премахнати); ретушът (корекция) е платен – 79 € по ценоразписа на студиото
- Каруселът „Преди и след“ на началната страница (отделна страница-галерия няма) е с 9 реални снимки на Мария (`frontend/public/images/results/ba-01…09`, AVIF/WebP/JPG + `-full.webp`); снимките на картите за ламиниране на мигли и вежди са примерни
- Линкове към Facebook / TikTok, Google Maps (Instagram е реалният @mariyapeeva_browartist, в `frontend/src/lib/contacts.ts`)
- Отговорите на ЧЗВ (без първия) и текстът на политиката за поверителност
