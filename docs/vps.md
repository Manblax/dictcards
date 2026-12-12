# VPS: dictcards.com

6 декабря 2026 года Dictcards развёрнут на VPS Forgiving Stefan по адресу
`85.198.103.98` из коммита `b5eef4d`. Состояние работающего сервера можно
проверить командами из раздела «Состояние и логи».

Для запуска приложения используется `docker-compose.vps.yml`.
GitHub Actions собирает образы и публикует их в GHCR. Nginx обслуживает frontend и маршруты API на
одном HTTPS-адресе. PostgreSQL и сервисы приложения не публикуют порты наружу.
Кнопки Google/Яндекс включены через `SOCIAL_AUTH_ENABLED=true`.
Статус проверки OAuth описан ниже.
Google Cloud TTS подключён через серверный `GOOGLE_TTS_API_KEY`. Ключ ограничен
API `texttospeech.googleapis.com` и исходящим IPv4 VPS `85.198.103.98`.

## Развёрнутый сервер

- Адрес: https://dictcards.com
- Адрес VPS https://85.198.103.98 перенаправляет на домен.
- Каталог: `/opt/dictcards`
- Переменные и секреты: `/opt/dictcards/.env.vps` (права 600).
- Сертификаты: `/var/lib/dictcards/letsencrypt`.
- HTTP challenge: `/var/lib/dictcards/acme`.
- Данные: Docker volumes `dictcards-vps_postgres_data` и
  `dictcards-vps_backend_uploads`.

Исходники скопированы с рабочего компьютера, `.git` на сервер не переносится.
PostgreSQL и каталог загрузок созданы заново. Исходники перенесены из Git без локальных `.env`.
Значения Google/Яндекс OAuth отдельно перенесены в серверный `.env.vps`.
Личные Google ADC credentials на сервер не переносились.

## Домен и OAuth

Домен `dictcards.com` направлен на VPS `85.198.103.98`. Выпущен отдельный
сертификат Let’s Encrypt `dictcards-domain`. В `.env.vps` настроены:

```dotenv
PUBLIC_HOST=dictcards.com
NGINX_TEMPLATE=./deploy/nginx/vps-domain.conf.template
```

Frontend собран с `NEXT_PUBLIC_API_URL=https://dictcards.com`. HTTP и
HTTPS-адрес по IP перенаправляют на домен. Таймер продлевает сертификаты
`dictcards-ip` и `dictcards-domain`. Тестовое продление обоих прошло успешно.

Адреса возврата для существующих OAuth-приложений:

- Google: `https://dictcards.com/auth/google/callback`.
- Яндекс: `https://dictcards.com/auth/yandex/callback`.

Google OAuth Client ID и секрет клиента задаются в серверном `.env.vps`.
7 декабря Google принял доменный адрес возврата и открыл форму входа.
Владелец подтвердил вход с аккаунтом Google. Для Яндекса проверены
перенаправление и открытие страницы входа провайдера.
Кнопки включены через `SOCIAL_AUTH_ENABLED=true` и проверены на страницах входа
и регистрации. Google/Яндекс показываются по существующему правилу определения
страны.

## Google TTS

На VPS используются голоса `en-GB-Chirp3-HD-Achernar` и
`en-US-Chirp3-HD-Achernar`. Проверены реальные запросы `/tts` для UK и US:
оба вернули MP3 с HTTP 200; повторный запрос вернул тот же звук из кеша.
API-ключ хранится только в `/opt/dictcards/.env.vps` и окружении backend.
Он не передаётся во frontend и не входит в Docker-образ.

## Включение восстановления пароля

При первом развёртывании этой функции обновите на VPS `docker-compose.vps.yml`
и используемый шаблон в `deploy/nginx/`. Автодеплой обновляет образы приложения
и применяет миграции, а эти файлы остаются на сервере. Добавьте
[параметры SMTP](../backend/README.md#восстановление-пароля) в `.env.vps`.
После обновления backend пересоздайте контейнер Nginx для генерации конфигурации
из шаблона. Маршруты `/auth/forgot-password` и `/auth/reset-password` должны
попадать на backend. Nginx ограничивает их суммарно до 10 запросов в минуту
на IP с возможностью кратковременного всплеска в 5 запросов.

## Автодеплой

После успешного CI для push в `main` [CD](../.github/workflows/cd.yml) публикует три
образа и запускает задание `Deploy dictcards.com`. Теги и ручной запуск CD только
публикуют образы. Для повторной попытки деплоя используйте **Re-run failed jobs**
в исходном запуске CD, пока коммит остаётся последним в `main`.

Сервер сверяет SHA с GitHub и проверяет текущие контейнеры. Перед обновлением
он сохраняет архив PostgreSQL в `/var/backups/dictcards/automatic/`, проверяет
чтение через `pg_restore` и записывает SHA-256 и предыдущий тег. Дампы остаются
на VPS. Контролируйте свободное место через `df -h /` и `du -sh /var/backups/dictcards`.

Скрипт загружает образы по digest из текущей сборки, сверяет метки коммита и
публичный адрес API. Затем повторно проверяет `main`, применяет миграции и обновляет
только backend, dictionary-service и frontend. После проверок Docker, Nginx и HTTPS
(`/login` → 200, `/dictcards` без сессии → 401) он сохраняет `IMAGE_TAG=ghcr-<SHA>`
в `.env.vps`. Повторный запуск для установленного SHA только проверяет доступность.

При ошибке миграции старые контейнеры остаются запущенными. Лог находится рядом
с дампом в `migration.log`. При ошибке запуска или проверки скрипт пытается вернуть
предыдущие образы. Миграции и данные сохраняются, поэтому изменения схемы должны
быть совместимы с предыдущей версией. Если нужно восстановить БД, сначала оцените
записи, сделанные после дампа. Автоматического восстановления БД нет.

### Настройка доступа

1. В GitHub Actions задайте переменные репозитория `API_HOST=dictcards.com`,
   `NEXT_PUBLIC_API_URL=https://dictcards.com`, `VPS_HOST` с адресом VPS и
   `VPS_KNOWN_HOSTS` с проверенной строкой OpenSSH для этого адреса.
2. Для окружения `production` разрешите деплой только из ветки `main`.
   Создайте отдельную пару Ed25519 вне репозитория. Закрытый ключ храните в
   секрете окружения `VPS_DEPLOY_KEY`. Для GHCR используется временный токен
   задания с правом чтения пакетов.
3. На настроенном VPS из проверенной копии проекта выполните от root
   `./scripts/install-vps-cd.sh < /path/to/deploy-key.pub`. Команда заменяет
   единственный ключ пользователя `dictcards-deploy`. Ему разрешён только
   запуск `/usr/local/sbin/dictcards-release` без аргументов. Для проверки
   выполняйте `./scripts/test-release-vps.sh` в обычном локальном окружении.

Автодеплой обновляет образы приложения. Изменения Compose, Nginx, скрипта
релиза и окружения администратор переносит отдельно. Для обновления скрипта
после проверки выполните от root на VPS
`install -o root -g root -m 755 scripts/release-vps.sh /usr/local/sbin/dictcards-release`.

## Ручная сборка на VPS

Дождитесь завершения активного CD. Задайте в `.env.vps` отдельный тег
`IMAGE_TAG=vps-<короткий SHA>` для ручной сборки, чтобы сохранить образы отката.

Чтобы развернуть коммит `HEAD`, выполните из корня локального репозитория:

```bash
git archive --format=tar.gz HEAD | ssh root@85.198.103.98 \
  'cd /opt/dictcards && tar -xzf - && ./scripts/deploy-vps.sh'
```

В архив входят файлы выбранного коммита. Закрытое окружение берётся из
`/opt/dictcards/.env.vps`. Перед выпуском проверьте содержимое коммита.
[Проверка секретов](security.md)
Скрипт последовательно собирает образы, применяет миграции через
`backend-migrate` и ждёт готовности сервисов.
Обновление может вызвать короткий перерыв в работе.

## Состояние и логи

На VPS:

```bash
cd /opt/dictcards
docker compose --env-file .env.vps -f docker-compose.vps.yml ps
docker compose --env-file .env.vps -f docker-compose.vps.yml logs --tail=100
systemctl list-timers 'dictcards-*'
journalctl -u dictcards-tls-renew.service -n 30
```

## TLS

[Let's Encrypt поддерживает IP-сертификаты](https://letsencrypt.org/2026/03/11/shorter-certs-certbot.html)
с коротким сроком действия. Таймер `dictcards-tls-renew.timer` проверяет
продление дважды в сутки и перезагружает Nginx после успешной команды Certbot.
Порт 80 должен оставаться доступным для HTTP challenge.

Проверка продления без замены действующего сертификата:

```bash
cd /opt/dictcards
./scripts/renew-vps-tls.sh --dry-run
```

## Резервные копии

Перед автоматическим обновлением [скрипт релиза](#автодеплой) создаёт дамп
PostgreSQL. При ручном запуске `./scripts/deploy-vps.sh` сделайте копию БД
отдельно до применения миграций.

## Повторное развёртывание на чистом сервере

Установите Docker Engine с Compose plugin, скопируйте проект в `/opt/dictcards`
и перейдите в этот каталог. Создайте файл окружения на новом сервере и
заполните его до запуска приложения.

```bash
install -m 600 .env.vps.example .env.vps
```

Укажите `PUBLIC_IP` и задайте `IMAGE_TAG=vps-<короткий SHA>` для первого
коммита. При запуске только по IP удалите строки `PUBLIC_HOST` и `NGINX_TEMPLATE`.
Замените примеры `POSTGRES_PASSWORD` и `JWT_SECRET` уникальными значениями.

Пароль БД должен быть безопасен для URL; используйте `openssl rand -hex 32`
отдельно для пароля БД и JWT. Значения из dev Compose и примеров не подходят
для production. `.env.vps` исключён из Git; не добавляйте его принудительно.
Без дополнительных настроек кнопки OAuth скрыты (`SOCIAL_AUTH_ENABLED=false`).
После настройки провайдеров включите их явно; `GOOGLE_TTS_API_KEY` задаётся
отдельно для TTS и не заменяет OAuth credentials.

Создайте каталоги `/var/lib/dictcards/acme` и `/var/lib/dictcards/letsencrypt`.
До запуска основного Nginx поднимите временный HTTP-сервер на порту 80,
обслуживающий `/.well-known/acme-challenge/` из `/var/lib/dictcards/acme`.
Запросите сертификат (Certbot 5.4+):

```bash
docker compose --env-file .env.vps -f docker-compose.vps.yml run --rm certbot \
  certonly --webroot -w /var/www/certbot --preferred-profile shortlived \
  --ip-address YOUR_PUBLIC_IPV4 --cert-name dictcards-ip \
  --non-interactive --agree-tos --email YOUR_EMAIL
```

Этих настроек достаточно для запуска по IP с шаблоном `vps.conf.template`.
Для восстановления доменной конфигурации укажите `PUBLIC_HOST` и `NGINX_TEMPLATE`
из раздела «Домен и OAuth». До запуска Nginx подготовьте в
`/var/lib/dictcards/letsencrypt/live/` сертификат `dictcards-ip` для перенаправления
со старого адреса и `dictcards-domain` для домена. В обоих каталогах шаблон
ожидает `fullchain.pem` и `privkey.pem`.

После подготовки сертификатов остановите временный HTTP-сервер и выполните
`./scripts/deploy-vps.sh`. Установите таймер продления TLS:

```bash
cp deploy/systemd/dictcards-tls-renew.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now dictcards-tls-renew.timer
```

## Архив проверок предыдущего VPS

При первом развёртывании production-зависимости frontend были обновлены до
Next.js 16.4.3 и React 19.2.9; тогда `npm audit --omit=dev` для frontend не
показал известных уязвимостей. Были обновлены совместимые серверные зависимости.
На момент той проверки в backend оставались предупреждения
для цепочки Prisma CLI, `multer` и `js-yaml`; полное устранение требует отдельной
проверки совместимости. Это развёртывание не заменяет аудит безопасности приложения.

Загрузка файлов требует JWT и ограничена 10 МиБ. Nginx добавляет CSP `sandbox`
к ответам `/uploads/`, поскольку файлы и frontend размещены на одном origin.
Лимит Nginx применяется ко всему multipart-запросу, поэтому файл должен быть
немного меньше 10 МиБ.

При проверке реального сервера исправлена регистрация: backend теперь возвращает
JWT вместе с созданным пользователем, как ожидает frontend. Прошли 294 unit-теста
и проверка в Chromium: регистрация, вход, обновление страницы с сохранением
сессии, CRUD модулей, открытие всех учебных режимов, словарь Cambridge, загрузка
изображений, запрет анонимных загрузок и мобильная ширина. Тестовые аккаунты,
модули и изображения удалены. Проверка Certbot `renew --dry-run` завершилась
успешно через работающий Nginx.

После переключения на dictcards.com повторно проверены регистрация и вход по
паролю, SSR-сессия, CRUD модулей, загрузки, учебные маршруты, словарь и TTS.
Проверка продления доменного сертификата через `renew --dry-run` прошла успешно.
