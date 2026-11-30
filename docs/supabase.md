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

## Акаунти (етап 1)

**Какво има:** вход, регистрация, забравена парола, нова парола и страница „Моят профил“
(`login.html`, `register.html`, `forgot-password.html`, `reset-password.html`, `account.html`).
В хедъра на сайта има бутон „Вход“ / „Моят профил“. SDK-то се зарежда само на тези страници.

**База (`supabase/migrations/…_profiles.sql`):**

- `public.profiles` – по един ред за всеки потребител (име, телефон, роля `client` / `admin`).
  Създава се автоматично от тригер при регистрация. Каквото и да прати браузърът при регистрация,
  ролята винаги е `client`.
- RLS: клиентът вижда и редактира **само своя** профил (само име и телефон); админът вижда всички.
  Ролята **не може** да се смени през API-то (нито от клиент, нито от админ) – само от SQL Editor.
- Тестове: `supabase/tests/profiles.test.sql` (34 pgTAP проверки).

### Еднократни стъпки в Supabase Dashboard

1. **Authentication → URL Configuration**
   - _Site URL_: `https://delyansl-123.github.io/Microblading-Mariya-Peeva/`
   - _Redirect URLs_ → _Add URL_: `https://delyansl-123.github.io/Microblading-Mariya-Peeva/**`
     (и `http://localhost:5173/**` за локална разработка).
2. **Authentication → Sign In / Providers → Email**
   - _Confirm email_: **включено** (препоръчително – иначе всеки може да се регистрира с чужд имейл).
   - _Minimum password length_: `8`; _Password requirements_:
     _Lowercase, uppercase letters, digits and symbols_. Сайтът проверява същите правила още докато
     се пише (списък с отметки под полето). Внимание: Supabase брои само латински букви (a–z, A–Z) и
     символите `!@#$%^&*()_+-=[]{};'\:"|<>?,./~` (и обратната кавичка) – кирилица, интервал или € не се броят.
3. **Имейли.** Вграденият имейл сървър на Supabase е само за тестове: праща малко имейли на час и
   (към момента) само до адресите на членовете на екипа в Supabase. За истински клиенти трябва
   _Authentication → Emails → SMTP Settings_ с Resend (нужен е собствен домейн, потвърден в Resend).
   Това влиза в етап 3; дотогава регистрацията и забравената парола работят за адресите от екипа.
4. **Мария да стане админ** – след като се регистрира и потвърди имейла си:
   _SQL Editor_ → `select public.set_user_role('имейлът-на-мария', 'admin');`
   (обратното: `…, 'client'`). Функцията не може да се извика от сайта.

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
