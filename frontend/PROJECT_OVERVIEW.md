# dictcards Frontend: обзор архитектуры

Frontend находится в `frontend/` и построен на Next.js App Router. Он сочетает
Server Components для защищённой загрузки данных и Client Components для форм,
настроек, аудио и интерактивных упражнений.

## Технологии

- Next.js 16
- React 19
- TypeScript 5 в strict mode
- Tailwind CSS 4
- DaisyUI 5
- dnd-kit для сортировки терминов
- Vitest, Testing Library и jsdom для unit/component tests
- Playwright для browser E2E

Точные версии зависимостей зафиксированы в `package-lock.json`.

## Маршруты

| Маршрут | Рендеринг | Назначение |
| --- | --- | --- |
| `/` | Server Component | Гостевой landing или шесть последних модулей |
| `/register` | Server + Client | Регистрация и выбор OAuth-провайдера по стране |
| `/login` | Server + Client | Парольный вход, Google OAuth и Яндекс ID |
| `/auth/callback` | Client Component | Сохранение результата Google/Яндекс OAuth |
| `/library` | Server + Client | Первая страница модулей и бесконечная догрузка |
| `/search?q=...` | Server + Client | Поиск своих модулей по названию с догрузкой |
| `/create` | Server + Client | Защищённая форма создания модуля |
| `/module/[id]` | Server + Client | Детали модуля, редактирование карточек, избранное, экспорт и выбор режима |
| `/module/[id]/edit` | Server + Client | Защищённое редактирование модуля |
| `/module/[id]/card` | Server + Client | Карточки с переворотом и оценкой |
| `/module/[id]/learn` | Server + Client | Заучивание |
| `/module/[id]/test` | Server + Client | Настраиваемый тест |
| `/module/[id]/write` | Server + Client | Письменное упражнение |
| `/module/[id]/spell` | Server + Client | Написание термина на слух |
| `/settings` | Client Component | Аккаунт, тема, словарь и произношение |

Защищённые Server Components читают cookie `token`. Если токен отсутствует или истёк, они
перенаправляют на `/login?redirect=<route>`. После входа redirect проходит через
`resolveSafeRedirect`, чтобы исключить внешние URL.

## Получение данных

`lib/api.ts` задаёт адреса API и выполняет запросы к модулям, словарю, TTS и авторизации.

```text
Server Component
  └─ getModuleForPage(id, destination)
       ├─ getServerAuthToken()
       └─ getModule(id, { token })
            └─ INTERNAL_API_URL

Client Component
  └─ getModule/createModule/lookupDictionary(...)
       └─ localStorage.token
            └─ NEXT_PUBLIC_API_URL
```

- На сервере базовый URL берётся из `INTERNAL_API_URL`.
- В браузере используется `NEXT_PUBLIC_API_URL`.
- Если server-side URL не задан, он наследует публичный URL.
- `NEXT_PUBLIC_API_URL` в Docker-образе фиксируется во время сборки.
- При ответе 401/403 функции `getModules` и `getModule` выбрасывают `SessionRejectedError`.
  Загрузчики в `lib/server-modules.ts` перенаправляют на страницу входа с адресом возврата.
  Другие ошибки получения списка показываются на главной, в библиотеке и поиске как сбой загрузки.

## Авторизация

Backend выдаёт JWT на 60 минут. Frontend хранит одну сессию в двух
представлениях:

| Хранилище | Потребитель |
| --- | --- |
| `localStorage.token` | Клиентские API-вызовы |
| `localStorage.user` | User menu и страница настроек |
| cookie `token` | Server Components |

`persistAuthSession` и `clearAuthSession` из `lib/auth.ts` обновляют оба
представления токена. Cookie истекает в момент `exp` из JWT. `AuthSessionSync`
восстанавливает её из localStorage только для действующего токена с профилем.
При истечении срока сессии компонент очищает данные входа и вызывает
`router.refresh()`. Подпись и отзыв сессии проверяет backend.

Cookie намеренно не является httpOnly, потому что её синхронизирует браузерный
код. Это архитектурное ограничение текущей версии.

Регистрация сразу возвращает JWT и профиль, после чего форма сохраняет сессию.
Серверные страницы `/login` и `/register` выбирают Google или Яндекс по стране.
`SOCIAL_AUTH_ENABLED=false` в окружении Next.js скрывает обе кнопки; это не
отключает маршруты OAuth на backend. Подробнее: [видимость кнопок](../docs/google-auth-country.md).

## Модули и словарь

### Просмотр и библиотека

- Главная страница загружает до шести недавних модулей.
- `/library` получает первые 20 модулей на сервере.
- `InfiniteModuleList` догружает следующие страницы при пересечении sentinel.
- Модули группируются по текущей неделе, прошлой неделе и месяцам.
- Поиск из header открывает `/search?q=...`. Backend ищет подстроку в названии
  без учёта регистра и сохраняет ограничение по владельцу.
- Результаты поиска используют `InfiniteModuleList` с `query`; догрузка сохраняет
  запрос, а группировка по датам отключена.

### Создание и редактирование

`ModuleForm` работает в режимах `create` и `edit`:

- управляет названием, описанием и массивом терминов;
- поддерживает drag-and-drop и keyboard sorting;
- позволяет импортировать несколько карточек из текста;
- загружает изображения через `/upload`;
- запрашивает определения через `/dictionary/lookup`;
- отправляет весь модуль через `POST /dictcards` или `PATCH /dictcards/:id`.

В режиме `edit` форма передаёт серверные ID существующих карточек. Backend
сохраняет их ID и звёздочки, записывает порядок из формы, присваивает ID новым
карточкам и удаляет пропущенные.

На странице модуля `ModuleTermList` сохраняет текст и изображение одной карточки
через `updateTerm`, а звёздочку — отдельным запросом `setTermFavorite`.
`ModuleActions` открывает диалог экспорта. `lib/module-export.ts` форматирует
термины и определения всего модуля с выбранными разделителями.

### Словарные данные

Пользователь выбирает Cambridge или Oxford в `/settings`. Предпочтение хранится
в localStorage и добавляется к lookup-вызову. Backend возвращает определения,
примеры, IPA и UK/US audio URL. В списке терминов модуля `PronunciationButton`
загружает IPA при приближении строки к области просмотра и показывает его рядом
с кнопками UK/US. Аудиофайл загружается при первом воспроизведении.

Ошибки доступа к словарю (таймауты, блокировка, нераспознанная страница) возвращают
ошибку и не сохраняются как пустые записи. Подтверждённые HTTP 404 кэшируются на
backend не более пяти минут; старые пустые записи также перепроверяются через
пять минут. Oxford может следовать явной подсказке написания, если отличаются
только пробелы или дефисы (например, `ice-breaker` → `icebreaker`). Если статья
содержит определение или аудио, но не содержит IPA, транскрипция остаётся пустой.

`lib/pronunciation-cache.ts` объединяет одновременные запросы транскрипции
и воспроизведения. После проверки памяти вкладки приложение ищет в IndexedDB
транскрипции и относительные пути UK/US по ID пользователя, словарю и
нормализованному слову. Срок составляет до 7 дней, для пустого ответа до
5 минут. Серверный `expiresAt` ограничивает оба срока. Если IndexedDB недоступна,
приложение использует память вкладки и API. Редактор по-прежнему запрашивает
определения через API.

В памяти вкладки аудио хранится по URL записи либо тексту TTS и акценту.
Blob URL сохраняются при переходах между словами, модулями и режимами до
перезагрузки. При выходе или смене аккаунта приложение останавливает звук,
освобождает Blob URL, удаляет записи предыдущего пользователя из IndexedDB
и отбрасывает запоздавшие ответы. Если аудиопрокси сообщает об удалении записи,
плеер заново запрашивает ссылки один раз за попытку воспроизведения.

`hooks/usePronunciation.ts` и `lib/pronunciation.ts` управляют воспроизведением
во всём приложении. Card/Spell пробуют выбранный акцент словаря, другой акцент,
затем Google TTS. Кнопки UK/US сохраняют выбранный акцент и при отсутствии записи
используют TTS. Learn/Test озвучивают текст напрямую через TTS. Браузерного
`speechSynthesis` fallback нет. Подробнее: [Google TTS](../docs/google-tts.md).

## Учебные режимы

Все пять маршрутов загружают модуль на сервере и передают данные клиентскому
компоненту упражнения. Логика каждого режима находится в `lib/<mode>-exercise.ts`.

| Режим | Компонент | Поведение |
| --- | --- | --- |
| `card` | `CardExercise` | Переворот, оценка знания и отмена последней оценки |
| `learn` | `LearnExercise` | До 7 терминов за этап. Для каждого термина нужно выбрать ответ и один раз ввести его правильно. Если терминов меньше четырёх, остаётся только ввод. |
| `test` | `TestExercise` | Настройка типов вопросов и итоговая оценка |
| `write` | `WriteExercise` | Ввод термина по определению с повторением ошибок |
| `spell` | `SpellExercise` | Ввод на слух, разбор ошибок и повторное написание |

Состояние каждого режима хранится в `sessionStorage` под ключом
`dictcards:<mode>:<moduleId>`. Версия и fingerprint терминов позволяют отвергать
устаревшие сессии. Учебный прогресс не записывается в backend.

На странице модуля звёздочка сохраняет термин в избранное. Вкладки «Все» и
«Избранные» показывают количество карточек; выбранная вкладка задаёт набор для
всех пяти учебных режимов. Параметр `?starred=1` сохраняет этот выбор при
перезагрузке и возврате из упражнения. Для избранного используются отдельные
ключи `dictcards:<mode>:<moduleId>:starred`; пустой набор не заменяется всеми
терминами. Для каждого набора проверяются ID, порядок, текст терминов и
определений. Изменение звёздочки сохраняет попытку по всем карточкам.
При следующем открытии избранного изменение состава запускает новую попытку.

## Режим `write`

Страница `/module/[id]/write` загружает модуль на сервере и передаёт в
`WriteExercise` ID, название, выбранные термины и флаг `starredOnly`.
Упражнение сохраняет прогресс локально.

### Состояния упражнения

```text
Новый этап
  └─ Вопрос
       └─ Проверка ответа
            ├─ Правильно ───────────────┐
            ├─ Не знаю / ошибка ────────┤
            └─ Ручная переоценка ───────┤
                                        ↓
                              Следующий вопрос
                                        ↓
                              Конец текущего этапа
                                ├─ есть ошибки → новый этап
                                └─ ошибок нет → итоговая сводка
```

Первый этап содержит выбранные термины в случайном порядке. Следующий этап получает
только ошибки предыдущего этапа и снова перемешивает их. Ответ считается
правильным после `trim().toLowerCase()`; внутренние пробелы и пунктуация не
нормализуются.

`lib/write-exercise.ts` содержит чистый reducer-подобный state machine и
валидацию сохранённых данных. `WriteExercise` отвечает за рендеринг и эффекты.

### Восстановление

Состояние хранится в `sessionStorage`:

```text
dictcards:write:<moduleId>
dictcards:write:<moduleId>:starred
```

Payload содержит номер версии, fingerprint терминов, активную очередь,
результаты текущего этапа, feedback и историю завершённых этапов. Сессия
отбрасывается, если JSON повреждён, версия неизвестна, нарушены state-инварианты
или изменился состав, порядок либо текст карточек выбранного набора.

## Темы и стили

Темы объявлены в `app/globals.css` и применяются через `data-theme` на `<html>`:

- `dark-classic` — default;
- `light-classic`;
- `light`;
- `dark`.

Помимо DaisyUI tokens используются CSS-переменные `--app-*` для панелей,
границ, текста, полей, dropdown и focus-состояний. Компонентам следует
использовать эти токены вместо raw цветов, чтобы одна разметка корректно
работала во всех темах.

## Клиентское хранение

| Ключ | Storage | Назначение |
| --- | --- | --- |
| `token` | localStorage + cookie | JWT |
| `user` | localStorage | Профиль пользователя |
| `preferred-theme` | localStorage | Активная тема |
| `preferred-dictionary-source` | localStorage | Cambridge или Oxford |
| `preferred-pronunciation-variant` | localStorage | UK или US |
| `dictcards:<mode>:<moduleId>` | sessionStorage | Состояние card/learn/test/write/spell |
| `dictcards:<mode>:<moduleId>:starred` | sessionStorage | Отдельная сессия по избранным терминам |

Имена ключей тем и словаря также экспортируются из соответствующих файлов
`lib/`; при изменении следует обновить эту таблицу.

## Структура

```text
frontend/
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── login/ register/ auth/callback/
│   ├── library/ search/ create/ settings/
│   └── module/[id]/
│       ├── page.tsx
│       ├── edit/page.tsx
│       └── card/ learn/ test/ write/ spell/   # page.tsx в каждом режиме
├── components/
│   ├── layout/
│   ├── ModuleForm.tsx
│   ├── ModuleTermList.tsx
│   ├── ModuleActions.tsx
│   ├── ModuleStudyModes.tsx
│   ├── StudyScope.tsx
│   ├── PronunciationButton.tsx
│   ├── MobileTextField.tsx
│   └── *Exercise.tsx
├── hooks/usePronunciation.ts
├── lib/
│   ├── api.ts
│   ├── auth.ts
│   ├── server-auth.ts
│   ├── theme.ts
│   ├── dictionary-settings.ts
│   ├── pronunciation.ts
│   ├── pronunciation-cache.ts
│   ├── study-scope.ts
│   └── *-exercise.ts
├── types/module.ts
├── test/setup.ts
├── e2e/
└── responsive/
```

`lib/mockData.ts` сохранён только для собственных unit tests и не участвует в
работе приложения.

## Тестирование

```bash
# Unit и component tests
npm --prefix frontend test

# Watch mode
npm --prefix frontend run test:watch

# Browser E2E
npm --prefix frontend run test:e2e
npm --prefix frontend run test:e2e:responsive

# TypeScript и production compilation
npm --prefix frontend run build
```

Vitest-файлы находятся рядом с кодом. `test/setup.ts` очищает storage, cookie и
тему после каждого теста. Основной набор Playwright запускается в Chromium,
Firefox и WebKit. Адаптивные тесты используют отдельный Next.js-сервер
и тестовый API. [Настройка и покрытие](RESPONSIVE.md)

## Известные границы

- Учебная история всех режимов не отправляется на backend и не синхронизируется между
  устройствами или вкладками.
