# Supabase – настройка

Сайтът остава статичен на **GitHub Pages** (0 €), а за данни, акаунти и снимки използваме
**Supabase Free** (0 €): Postgres база, Auth, Storage и REST API. Тази стъпка добавя само основата –
клиент във frontend-а, папка `supabase/` с миграции и тестове, и GitHub Actions за keep-alive и deploy.
Следващите етапи (акаунти и роля „админ“, календар за записване, одобрение с имейли чрез Resend,
галерия) ще добавят таблици като нови миграции.

## Какво има в репото

| Път                                         | Какво е                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `frontend/src/lib/supabase-config.ts`       | Валидация на публичните настройки; билдът спира при secret/service_role ключ              |
| `frontend/src/lib/supabase.ts`              | `getSupabase()` – един общ клиент, зарежда SDK-то лениво (днес не влиза в бъндъла)        |
| `supabase/config.jsonc`                     | Конфигурация за Supabase CLI (локален stack, Auth: пароли ≥ 8 символа с букви и цифри)    |
| `supabase/migrations/…_init.sql`            | Основа: функциите не са публични по подразбиране + `public.keepalive()`                   |
| `supabase/tests/*.test.sql`                 | pgTAP тестове, пускат се в CI (`supabase test db`)                                        |
| `.github/workflows/supabase-keepalive.yml`  | Всеки ден 06:17 UTC вика `keepalive()`, за да не се паузира безплатният проект след 7 дни |
| `.github/workflows/supabase-migrations.yml` | След merge в `main` прилага новите миграции към облачния проект                           |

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
