# dictcards Backend

NestJS API для авторизации, пользовательских модулей, загрузки изображений и
доступа к словарным данным. Backend — единственный сервис проекта, который
работает с PostgreSQL.

## Стек

- NestJS 11
- Prisma 6
- PostgreSQL 15
- Passport JWT и `@nestjs/jwt`
- Swagger/OpenAPI
- Multer и `@nestjs/serve-static`
- Jest

По умолчанию сервер доступен на `http://localhost:3001`. Swagger UI находится
на `/api/docs`, OpenAPI JSON — на `/api/docs-json`.

## Модули

| Каталог | Назначение |
| --- | --- |
| `src/auth/` | Регистрация, парольный вход, Google OAuth, Яндекс ID, выпуск и проверка JWT |
| `src/dictcards/` | CRUD модулей и вложенных терминов с проверкой владельца |
| `src/dictionary/` | Кеш словарных ответов, вызов dictionary-service и аудиопрокси |
| `src/tts/` | Google Cloud TTS, ограничения запросов и кеш MP3 |
| `src/uploads/` | Загрузка файлов и выдача URL из `/uploads` |
| `src/prisma/` | Общий Prisma client и lifecycle подключения |
| `prisma/` | Схема базы данных и миграции |

## Модель данных

- `User` хранит уникальные `email` и `username`, bcrypt-хеш пароля, необязательный уникальный `yandexId`, версию сессии, хеш и срок действия ссылки восстановления.
- `Module`: название, описание, автор, владелец и количество терминов.
- `Term`: термин, определение, изображение, избранное и позиция в модуле.
- `DictionaryEntry`: кеш нормализованного словарного ответа по паре
  `(normalizedWord, dictionarySource)`.
- `DictionaryAudio`: стабильный ID и upstream URL аудиофайла.
- `TtsAudio`: MP3 и хеш запроса TTS; кеш не имеет автоматического срока истечения.

Удаление пользователя каскадно удаляет его модули, а удаление модуля — термины.
Если в `PATCH /dictcards/:id` передан массив `terms`, он задаёт полный состав
и порядок карточек. Backend в одной транзакции обновляет `termCount` и записывает
индекс каждой карточки в `Term.position`. Записи с переданными ID сохраняют
звёздочки. Если поле `terms` опущено, меняются только переданные поля модуля.

## Авторизация и доступ к модулям

`POST /auth/register` и `POST /auth/login` возвращают JWT со сроком жизни 60
минут. Защищённые маршруты используют `AuthGuard('jwt')` и ожидают заголовок:

```http
Authorization: Bearer <token>
```

Google OAuth реализован напрямую через OAuth endpoints Google:

1. `GET /auth/google` перенаправляет пользователя на Google.
2. `GET /auth/google/callback` обменивает `code` на профиль.
3. Backend перенаправляет на frontend `/auth/callback` с токеном и профилем в
   query string.

Яндекс ID использует PKCE и подписанную OAuth cookie; результат возвращается
во фрагменте URL. Подробности: [настройка и привязка аккаунтов](../docs/yandex-auth.md).

Доступ к модулю разрешён, если `Module.userId` совпадает с ID пользователя. Для
старых записей также поддерживается ветка `userId IS NULL AND author = username`.
Чужой или отсутствующий модуль возвращает 404, а не 403.

## Восстановление пароля

В `backend/.env` для локального запуска или в `.env.vps` на сервере задайте
`SMTP_HOST`, `SMTP_PORT` и `SMTP_FROM` (разрешённый адрес отправителя).
Если сервер требует авторизацию, укажите вместе `SMTP_USER` и `SMTP_PASSWORD`.
Порт 465 использует TLS с начала соединения. На остальных портах STARTTLS
обязателен в production и при передаче учётных данных. Проверьте публичный адрес приложения в `FRONTEND_URL`
(в production требуется HTTPS). Перезапустите backend с новым окружением.

Форма «Забыли пароль?» отправляет адрес в `POST /auth/forgot-password`.
Backend ищет точное совпадение с адресом аккаунта. При настроенном SMTP
для любого корректного адреса возвращается 202. Отправка идёт в фоне.
При отсутствии конфигурации возвращается 503. Письмо можно запросить
один раз в минуту. Новая ссылка заменяет предыдущую и действует 30 минут.
В БД сохраняется только SHA-256 токена. Страница `/reset-password` читает
токен из фрагмента URL и убирает его из адресной строки.

`POST /auth/reset-password` принимает новый пароль от 8 символов до 72 байт
UTF-8. При успехе backend возвращает 204, отправляет уведомление и увеличивает
`User.sessionVersion`. Защищённые запросы сверяют эту версию с JWT.
Токены, выпущенные до миграции, считаются версией 0. Повторное использование
ссылки или истечение срока даёт 410.

## API

### Состояние

- `GET /` — простой ответ для healthcheck backend.

### Авторизация

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/forgot-password` — `{ email }`
- `POST /auth/reset-password` — `{ token, password }`
- `GET /auth/google`
- `GET /auth/google/callback`
- `GET /auth/yandex`
- `GET /auth/yandex/callback`

### Модули — Bearer JWT обязателен

- `POST /dictcards`
- `GET /dictcards?skip=0&take=20&q=...` — необязательный поиск по названию
  без учёта регистра в пределах доступных пользователю модулей.
- `GET /dictcards/:id`
- `PATCH /dictcards/:id` — существующие термины можно передать с `id`, чтобы сохранить их ID и избранное; записи без `id` создаются заново, отсутствующие в списке удаляются. Все переданные ID должны быть уникальны и принадлежать модулю.
- `PATCH /dictcards/:moduleId/terms/:termId` — редактирование одного термина без изменения его ID, порядка и избранного; обязательны строки `term` и `definition` (хотя бы одна непустая). Поле `image` можно опустить для сохранения изображения, передать URL для замены или `null` для удаления. Проверяются владелец модуля и принадлежность термина.
- `PATCH /dictcards/:moduleId/terms/:termId/favorite` — установить избранное через `{ "isFavorite": true }` или `{ "isFavorite": false }`. Меняется только флаг выбранного термина; требуется владелец модуля, ответ содержит сохранённый термин.
- `DELETE /dictcards/:id`

### Словарь

- `GET /dictionary/lookup?word=<word>&source=cambridge|oxford` — требует JWT.
- `GET /dictionary/audio/:id` — публичный аудиопрокси; `<audio>` не может
  отправить Bearer-заголовок.

Backend ищет запись по нормализованному слову и выбранному словарю в PostgreSQL.
Для ответа с определением, транскрипцией или аудио срок кеша задаёт
`DICTIONARY_CACHE_TTL_DAYS` (по умолчанию 30 дней). Подтверждённое отсутствие
статьи кешируется на пять минут. Старые пустые записи перепроверяются через
пять минут с момента записи даже при более позднем `expiresAt`.
В ответе `/dictionary/lookup` поле `expiresAt` содержит фактический срок действия
в формате ISO 8601 (UTC) или `null` для бессрочной записи. Параллельные запросы
одного слова из одного словаря обслуживаются вместе в пределах процесса.
При таймауте или нераспознанной странице источника API возвращает 502.

Аудиопрокси хранит соответствие ID и URL. Успешные ответы разрешено кешировать
в браузере 30 дней. Если источник аудио вернул 404 или 410, прокси помечает
словарные записи с этой ссылкой как просроченные и возвращает 404. При следующем
запросе слова бэкенд заново получает ссылки. Временные сбои не сбрасывают кеш.

### Загрузки

- `POST /upload` — требует JWT; multipart form-data, одно поле `file`, до 10 МиБ.
- `/uploads/*` — статическая раздача загруженных файлов.

Тип и содержимое файла не проверяются; запрос без файла пока приводит к ошибке
сервера. VPS Nginx добавляет `Content-Security-Policy: sandbox` и
`X-Content-Type-Options: nosniff` к `/uploads/`. Его лимит `10m` относится ко
всему запросу, включая multipart-обёртку, поэтому фактический допустимый файл
через этот proxy немного меньше 10 МиБ.

## Переменные окружения

| Переменная | Назначение | Значение по умолчанию |
| --- | --- | --- |
| `PORT` | Порт backend | `3001` |
| `DATABASE_URL` | PostgreSQL connection string | обязательно |
| `JWT_SECRET` | Подпись JWT | небезопасный dev fallback |
| `FRONTEND_URL` | CORS, OAuth и ссылки восстановления | `http://localhost:3000` |
| `SMTP_HOST` / `SMTP_FROM` | Почтовый сервер и адрес отправителя | нужны для восстановления пароля |
| `SMTP_PORT` | Порт SMTP | `587` |
| `SMTP_USER` / `SMTP_PASSWORD` | Учётные данные SMTP | не заданы |
| `GOOGLE_CLIENT_ID` | Google OAuth client | нужен только для Google OAuth |
| `GOOGLE_CLIENT_SECRET` | Google OAuth secret | нужен только для Google OAuth |
| `GOOGLE_CALLBACK_URL` | Google callback URL | `http://localhost:3001/auth/google/callback` |
| `YANDEX_CLIENT_ID` / `YANDEX_CLIENT_SECRET` | Яндекс OAuth | нужны только для Яндекс ID |
| `YANDEX_CALLBACK_URL` | Яндекс callback URL | `http://localhost:3001/auth/yandex/callback` |
| `GOOGLE_TTS_API_KEY` | Серверный ключ Google TTS; при наличии имеет приоритет над ADC | не задан |
| `GOOGLE_APPLICATION_CREDENTIALS` | Путь к файлу ADC credentials внутри backend | стандартный поиск ADC |
| `TTS_VOICE_UK` / `TTS_VOICE_US` | Голоса UK/US | `en-GB-Chirp3-HD-Achernar` / `en-US-Chirp3-HD-Achernar` |
| `DICTIONARY_SERVICE_URL` | Адрес внутреннего dictionary-service | `http://localhost:4000` вне Compose |
| `DICTIONARY_CACHE_TTL_DAYS` | Срок словарного кеша | `30` |
| `DICTIONARY_BACKEND_TIMEOUT_MS` | Таймаут backend → dictionary-service | `9000` |

Для Docker development создайте `backend/.env`:

```dotenv
DATABASE_URL=postgresql://myuser:mypassword@postgres:5432/dictcards_db
JWT_SECRET=dev-secret-change-me
FRONTEND_URL=http://localhost:3000
GOOGLE_CALLBACK_URL=http://localhost:3001/auth/google/callback
DICTIONARY_SERVICE_URL=http://dictionary-service:4000
```

## Установка и запуск

Пароли и JWT в примерах — только для development. Production требует отдельных
случайных значений: [правила хранения и проверки секретов](../docs/security.md).

Из корня репозитория:

```bash
npm --prefix backend install
(cd backend && npx prisma generate && npx prisma migrate deploy)
npm --prefix backend run start:dev
```

При запуске backend на хосте используйте PostgreSQL и dictionary-service через
`localhost`. В Docker Compose используются имена сервисов `postgres` и
`dictionary-service`.

## Prisma

```bash
cd backend

# Обновить Prisma Client после изменения schema.prisma
npx prisma generate

# Создать миграцию в локальной БД и ввести её название по запросу Prisma
npx prisma migrate dev

# Применить готовые migrations
npx prisma migrate deploy
```

Изменение `schema.prisma` всегда требует повторного `prisma generate`.

## Проверки

```bash
npm --prefix backend run build
npm --prefix backend test -- --runInBand
npm --prefix backend run test:e2e
npm --prefix backend run test:cov
```

`test:e2e` запускает приложение с подключением к PostgreSQL по `DATABASE_URL`.
`npm run lint` запускает ESLint с `--fix` и может изменить файлы.

## Связанные сервисы

- Общий запуск и production: [корневой README](../README.md)
- Frontend: [frontend/PROJECT_OVERVIEW.md](../frontend/PROJECT_OVERVIEW.md)
- Внутренний dictionary-service: `../dictionary-service/`

## Google Text-to-Speech

`POST /tts` accepts `{ "text": "hello", "variant": "uk" }` (or `"us"`),
requires a bearer JWT, and returns MP3 bytes. Google credentials stay in the
backend. See [setup, deployment, limits, and cache details](../docs/google-tts.md).
