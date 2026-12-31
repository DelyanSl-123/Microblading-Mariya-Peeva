# Supabase – настройка

Сайтът остава статичен на **GitHub Pages** (0 €), а за данни, акаунти и снимки използваме
**Supabase Free** (0 €): Postgres база, Auth, Storage и REST API. Тази стъпка добавя само основата –
клиент във frontend-а, папка `supabase/` с миграции и тестове, и GitHub Actions за keep-alive и deploy.
Следващите етапи (акаунти и роля „админ“, календар за записване, одобрение с имейли чрез Resend,
галерия) ще добавят таблици като нови миграции.

## Какво има в репото

| Път                                         | Какво е                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `frontend/src/lib/supabase-config.ts`       | Валидация на публичните настройки; билдът спира при secret/service_role ключ                                  |
| `frontend/src/lib/supabase.ts`              | `getSupabase()` – един общ клиент, зарежда SDK-то лениво (днес не влиза в бъндъла)                            |
| `supabase/config.jsonc`                     | Конфигурация за Supabase CLI (локален stack, Auth: пароли ≥ 8 символа с малка и главна буква, цифра и символ) |
| `supabase/migrations/…_init.sql`            | Основа: функциите не са публични по подразбиране + `public.keepalive()`                                       |
| `supabase/tests/*.test.sql`                 | pgTAP тестове, пускат се в CI (`supabase test db`)                                                            |
| `.github/workflows/supabase-keepalive.yml`  | Всеки ден 06:17 UTC вика `keepalive()`, за да не се паузира безплатният проект след 7 дни                     |
| `.github/workflows/supabase-migrations.yml` | След merge в `main` прилага новите миграции към облачния проект                                               |

## Еднократна настройка (собственикът на акаунта)

1. **Акаунт и проект.** На [supabase.com](https://supabase.com) → _New project_:
   име `mariya-peeva-pmu`, регион **Central EU (Frankfurt)**, план **Free**. Запишете паролата на базата
   в password manager.
2. **Публичните стойности** (_Project Settings → API Keys_ / _Data API_):
   - Project URL – `https://<ref>.supabase.co`
   - **Publishable key** – `sb_publishable_…` (или legacy `anon`).
     Те са публични по дизайн – виждат се в браузъра; данните се пазят от Row Level Security.
   - ⚠️ **Secret key** (`sb_secret_…` / `service_role`) **никога** не се слага във frontend-а, в
     Variables или в чата. Ако изтече – _Revoke_ в таблото.
3. **GitHub → Settings → Secrets and variables → Actions**:

   | Вид      | Име                        | Стойност                                                                              |
   | -------- | -------------------------- | ------------------------------------------------------------------------------------- |
   | Variable | `SUPABASE_URL`             | Project URL                                                                           |
   | Variable | `SUPABASE_PUBLISHABLE_KEY` | Publishable key                                                                       |
   | Variable | `SUPABASE_PROJECT_REF`     | `<ref>` от URL-а                                                                      |
   | Secret   | `SUPABASE_ACCESS_TOKEN`    | [Access token](https://supabase.com/dashboard/account/tokens) (за deploy на миграции) |
   | Secret   | `SUPABASE_DB_PASSWORD`     | Паролата на базата от стъпка 1                                                        |

4. **Първи deploy:** _Actions → Supabase migrations → Run workflow_, после _Supabase keep-alive → Run workflow_
   (трябва да върне текущия час на сървъра). След това _Deploy to GitHub Pages → Run workflow_, за да
   влязат публичните стойности в сайта.
5. **Auth URL-и** (_Authentication → URL Configuration_): Site URL
   `https://delyansl-123.github.io/Microblading-Mariya-Peeva/` (по-късно – истинският домейн).

Докато стъпки 2–4 не са направени, всички workflow-и минават със синьо предупреждение и сайтът работи
точно както досега.

## Запазване на час от сайта (от 30.12.2026)

Миграция `20261230090000_appointments.sql` заменя правилото „само по телефона“ от следващата секция
(акаунти само с покана остава в сила).

- **Работни часове:** админът избира ден, отваря часове (кръгли, начало от 10:00 до 18:00) и запазва –
  таблица `work_hours`, `admin_set_work_hours()`. Последният час се сменя с нова миграция
  (`last_work_hour()`) и `LAST_HOUR` в `frontend/src/lib/appointments.ts`. Час със заявка не може да се
  затвори, преди да бъде отказан.
- **Посетител:** `list_open_hours()` (само дни и свободни часове) и `book_appointment()`. Процедурата е по
  желание, от списъка в админа (`procedures`), и се пази като текст към часа. Часът се
  заема веднага със статус `pending`; уникален индекс пази от двойно записване. Лимити: 5 заявки на
  час от един IP адрес (хеш, до 1 ден), 3 предстоящи часа за един телефон, 40 заявки на ден.
- **Админ, „Запазени часове“:** `admin_list_appointments`, `admin_decide_appointment` (потвърди / откажи
  заявка / откажи потвърден час), `admin_delete_appointment` (минали и отказани). Червената точка в
  менюто е за неотворени заявки; отворената страница проверява за нови всяка минута.
- **Изтриване:** 30 дни след датата на часа – при всяка нова заявка и от ежедневния `keepalive()`.
- **Имейли и Google календар:** малък Google Apps Script в Google профила на админа
  (`frontend/src/lib/google-script.ts`). Страницата го вика от браузъра на админа след всяко решение.
  Безплатно е, без домейн и сървър; лимитът на обикновен Gmail е 100 получатели на ден. Адресът и
  ключът са в `google_link` и се дават само на админ с двуфакторен вход. Скриптът помни какво е
  изпратил, така че „Изпрати пак“ не праща два пъти. Настройката е описана стъпка по стъпка в
  админа → „Google календар и имейли“.
- Ако скриптът в репото се промени, админът трябва да го копира отново: _Deploy → Manage deployments →
  Edit → New version_ (адресът остава същият).
- Тестове: `supabase/tests/appointments.test.sql`, `frontend/test/appointments.test.ts`,
  `frontend/test/google-script.test.ts`, `e2e/tests/appointments.spec.ts`, `e2e/tests/work-days.spec.ts`.

## Записване само по телефона (05.12.2026 – 30.12.2026)

Сайтът **няма регистрация, клиентски профили и онлайн записване**. На началната страница секция
„Кога работя“ показва календар с работните дни и бутон „Обади се“. Часът се запазва по телефона.

**Какво вижда посетителят:** календар (до 5 месеца напред), в който работните дни са отбелязани.
Нищо в него не се натиска. Дните се четат анонимно с обикновен `fetch` (без Supabase SDK на началната
страница). Ако сайтът не е свързан със Supabase, се показва само бутонът за обаждане.

**Админ (Мария):** `…/login.html` – входът **не е свързан** от никъде в сайта (и е `noindex`). След вход
`account.html` показва „Работни дни“: натискаш ден → работен, пак → махнат; бързи бутони
„Отвори Пн – Сб“ и „Затвори месеца“ (второ натискане за потвърждение) за показания месец.
Стар клиентски профил, ако влезе, вижда „Нямаш достъп“.

**База (`supabase/migrations/20261205090000_work_days_phone_booking.sql`):**

- `work_days` (дата) – RLS, без права за API-то.
- `list_work_days(from, to)` – за всички; връща само датите от днес до 200 дни напред.
- `admin_set_work_days(дати[], вкл/изкл)` – само админ; до 62 дни наведнъж, от днес до 1 година напред.
- Функциите за онлайн записване и грижа за клиентката са **премахнати** (`free_slots`, `book_slot`,
  `my_bookings`, `admin_schedule`, `admin_procedures` …). Таблиците `availability_slots`, `bookings`,
  `client_preferences` и данните в тях **остават**, но API-то няма достъп до тях.
- **Акаунти само с покана:** тригер на `auth.users` отказва нов акаунт, създаден през Supabase Auth,
  ако имейлът не е поканен с `invite_admin()`. Записи, направени директно в SQL Editor, не се спират.
- Тестове: `supabase/tests/work_days.test.sql` (34 pgTAP проверки).

### Еднократни стъпки в Supabase Dashboard

1. **Authentication → Sign In / Providers → „Allow new users to sign up“: изключено.**
   (В `supabase/config.jsonc` локално вече е `enable_signup: false`; тригерът по-горе пази и ако това
   бъде забравено.)
2. **Authentication → URL Configuration** (остава от преди): Site URL
   `https://delyansl-123.github.io/Microblading-Mariya-Peeva/`, Redirect URLs
   `https://delyansl-123.github.io/Microblading-Mariya-Peeva/**` – нужни за линковете в имейлите (напр. покана за админ).
3. **Нов админ:** _SQL Editor_ → `select public.invite_admin('имейл');` → после
   _Authentication → Users → Add user → Create new user_ със същия имейл и парола
   (или „Send invitation“). Съществуващ акаунт става админ веднага със същата функция.
   Админ → клиент: `select public.set_user_role('имейл', 'client');`.
4. **Забравена парола:** на сайта няма такава страница (по желание на клиента, 05.12.2026). Нова
   парола за админа се задава от _Authentication → Users → (потребителят) → … → Reset password /
   Update user_ в Supabase Dashboard.
5. **Смяна на паролата (от 05.12.2026):** влезлият админ я сменя сам от `account.html#password`
   (текуща парола + нова два пъти, правилата на Supabase). Влязъл админ вижда и бутон „Админ“ в
   хедъра на началната страница; за останалите посетители го няма.

История: етапи 1–3а (регистрация, онлайн записване, грижа за клиентката – PR #8, #9, #12) бяха
премахнати по желание на клиента; старите им миграции остават, защото миграциите не се редактират.

## Съдържание, което админът редактира (от 05.12.2026)

На `account.html` админът има раздели **Работни дни**, **Снимки**, **Цени**, **Коя съм аз** и
**Въпроси**.

- Миграция `20261205120000_site_content.sql`: таблици `site_photos`, `price_groups`,
  `price_items`, `about_content`, `about_points`, `faq_items` (RLS, без директен достъп през API).
  Четене: `site_content()` (anon). Писане само от админ: `admin_add_photo`, `admin_update_photo`,
  `admin_delete_photo`, `admin_order_photos`, `admin_save_prices`, `admin_save_about`,
  `admin_save_faq`. Началното съдържание е копие на досегашното.
- Снимките се качват в публичния bucket `site-photos` (само админ пише, JPEG до 3 MB). Браузърът
  побира всяка снимка цялата в рамка 4:5 и качва 2 размера (800 и 1600 px) – около 0,5 MB на
  снимка, т.е. стотици снимки остават далеч под 1 GB на Free плана.
- Сайтът: при билд HTML-ът се попълва от базата (или от вграденото съдържание, ако базата не
  отговаря), а в браузъра последното съдържание се зарежда на живо. Pages workflow-ът се билдва и
  всеки ден в 03:41 UTC, за да вижда Google новите текстове и въпроси (FAQ schema).
- Миграция `20261205150000_home_content.sql` добавя раздели **Начална страница** и **Отзиви**:
  таблица `home_content` (текст на първата секция, ред и заглавия на секциите) и `site_reviews`
  (отзиви от Google); `site_content()` връща още `hero`, `sections`, `titles`, `reviews`. Писане:
  `admin_save_hero`, `admin_save_sections`, `admin_save_reviews`.
- Форматиране (`frontend/src/lib/rich-text.ts`): текстовете пазят кратки тагове `[b]`, `[i]`,
  `[accent]`, `[serif]`, `[sans]`, `[big]`, `[small]`. Сайтът екранира всичко и превръща само тях
  в фиксирани елементи – никакъв HTML от админа не стига до страницата. Само двата шрифта на сайта,
  един акцентен цвят и две стъпки размер, за да остане дизайнът.
- Миграция `20261205170000_hero_layout.sql` добавя режим **„Подреди“** на началната страница:
  `home_content.hero_blocks` (слоган, бутони, отличие+години) и `hero_facts` (отличие, години);
  `site_content()` връща още `heroLayout`. Писане: `admin_save_layout(p_sections, p_blocks,
p_facts)` – само за админ, приема само пълна пермутация на познатите ключове. Местенето е по
  места (не свободни x/y), за да остане сайтът еднакво подреден на телефон и компютър.
- Миграция `20261205190000_drop_process_section.sql` маха секцията „Четири стъпки до
  перфектните вежди“ (`process`) от реда и заглавията; `home_section_keys()` вече има 7 секции.

## Безплатна консултация по снимка (от 22.12.2026)

`consultation.html` изпраща снимка, телефон и съобщение по желание. Мария ги вижда в
`account.html#consultations` („Запитвания“) и отваря чата във Viber с един бутон.

- Миграция `20261222190000_consultations.sql`: таблица `consultations` (RLS, без достъп през API).
  Посетителят може само `send_consultation()`. Админът: `admin_list_consultations`,
  `admin_consultation_photo`, `admin_set_consultation_handled`, `admin_delete_consultation`.
- Избраният файл е до 10 MB и поне 400 × 400 px (проверява се в браузъра). Снимката се смалява до
  JPEG (най-много 1200 px, до 500 KB, без данни за място) и се пази в реда на запитването, а не в
  Storage: няма публичен линк и няма права за качване за посетители. Миграция
  `20261229210000_smaller_consultation_photo.sql` пази лимита от 500 KB и в базата.
- Червената точка в менюто показва неотворени запитвания (`seen_at`, `admin_mark_consultations_seen()`);
  числото до нея е броят без отговор.
- Лимити: 5 запитвания на час от един IP адрес (пази се само хеш, до 1 ден), 3 на ден за един телефон,
  40 на ден и 150 MB снимки общо. Скрито поле спира простите ботове.
- Запитванията се изтриват след 60 дни – при всяко ново запитване и от ежедневния `keepalive()`.
- Тестове: `supabase/tests/consultations.test.sql`, `frontend/test/consultation.test.ts`,
  `e2e/tests/consultation.spec.ts`.

## Двуфакторен вход с Google Authenticator (от 07.12.2026)

Админът влиза с парола **и** 6-цифрен код от Google Authenticator (TOTP, Supabase Auth MFA –
безплатно, без SMS).

- Миграция `20261207200000_admin_mfa.sql`: `public.is_admin()` е вярно само за сесия с код
  (`aal2` в JWT). Всички `admin_*` функции, Storage правилата за снимките и четенето на всички
  профили минават през нея, така че само с открадната парола нищо не може да се промени.
- `login.html`: след паролата се показва стъпка „Код за вход“.
- `account.html`: ако приложението още не е настроено, първо се показва еднократната настройка
  (QR код или ключ + първи код). Таб „Защита“: статус и „Смени телефона“ (новият телефон се
  свързва, после старият се премахва). Смяната на паролата също иска код.
- Тестове: `supabase/tests/admin_mfa.test.sql`, `frontend/test/mfa.test.ts`, `e2e/tests/mfa.spec.ts`.

### Стъпки в Supabase Dashboard

1. **Authentication → Multi-Factor** (или Sign In / Providers → Multi-Factor): „Authenticator app
   (TOTP)“ трябва да е **Enabled** – по подразбиране е включено във всеки проект.
2. Нищо друго. След като миграцията се приложи, при следващото отваряне на админ страницата
   Мария ще види настройката с QR кода.

### Изгубен телефон

В Supabase Dashboard: **Authentication → Users →** потребителят **→** изтрий MFA фактора
(или в SQL Editor: `delete from auth.mfa_factors where user_id = '<id>';`). След това
админът влиза с паролата и настройва новия телефон.

## Локална разработка

Изисква Docker.

```bash
npx supabase@3.4.0 start          # Postgres + Auth + REST + Studio на http://127.0.0.1:54323
npx supabase@3.4.0 status         # показва локалния URL и publishable key → сложете ги в .env
npx supabase@3.4.0 test db        # pgTAP тестовете
npx supabase@3.4.0 db reset       # чиста база: миграции + supabase/seed.sql
npx supabase@3.4.0 migration new <име>   # нова миграция
npx supabase@3.4.0 stop
```

## Правила за следващите миграции

- Всяка нова таблица в `public` → `enable row level security` и политики в **същата** миграция,
  плюс pgTAP тест, че `anon` не вижда чужди данни.
- Функциите не са изпълними от `anon`/`authenticated`, докато не им дадем изрично `grant execute`.
- `security definer` функции – само с `set search_path = ''`.
- Миграциите не се редактират след merge – само нови.

## Ограничения на Free плана (към 11.2026)

500 MB база, 1 GB Storage, 50 000 активни потребители/месец, 2 безплатни проекта, пауза след 7 дни
без активност (затова е keep-alive workflow-ът), без автоматични backup-и за възстановяване.
GitHub спира scheduled workflow-ите след 60 дни без commit в репото – тогава keep-alive трябва да се
включи наново от _Actions_.

## История на промените

Всяка промяна по съдържанието (процедури, ценоразпис, снимки, отзиви, „Коя съм аз“, въпроси,
начална страница, работни дни) се записва в `public.content_history`: състоянието на раздела
точно преди промяната, кой (имейл) и кога. Записва се и промяна от SQL редактора (без имейл).
Пазят се последните 100 записа на раздел. В админа: Меню → „История на промените“ → „Какво е
променено“ → „Върни както беше преди тази промяна“ (двойно натискане). Връщането също се
записва, така че може да се отмени. Снимките вече не се трият от Storage при махане, за да може
да се върнат.
