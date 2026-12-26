# HTTPS для медиатеки

В основном файле `~/aiostreams/.env` задайте DUCKDNS_NAME (одна метка без
.duckdns.org), DUCKDNS_TOKEN и HTTPS_PORT. Для существующей установки
`python3 deploy/home/settings.py migrate` перенесёт токен из старого файла
в .env на самом сервере. Старый файл остаётся для действующего cron до
переключения. Сохраните прежнее имя для повторного использования сертификатов.

Из корня клона выполните

```sh
sh deploy/home/https/manage.sh check
sh deploy/home/https/manage.sh ipv4
sh deploy/home/https/manage.sh issue
```

Команда issue принимает условия Let's Encrypt и регистрирует ACME-аккаунт
без адреса почты. Скрипт проверяет конфигурацию и сертификат перед запуском
Nginx. Ключи и рабочие данные Certbot остаются в ~/aiostreams/https/state.
Токен получает только разовый контейнер Certbot через секрет Compose.

Для внешнего доступа пробросьте только HTTPS_PORT. Интерфейс администратора
и панель приглашений остаются в домашней сети. Адрес медиатеки имеет вид
`https://<имя>.duckdns.org:<порт>/jellyfin/web/`. Nginx заменяет локальный
адрес в ссылках на воспроизведение, сохраняя подписанные пути и параметры.

После проверки замените старые задания cron у владельца установки.
Пример для клона в ~/aiostreams-src

```cron
7,22,37,52 * * * * cd "$HOME/aiostreams-src" && sh deploy/home/https/manage.sh ipv4
33 3,15 * * * cd "$HOME/aiostreams-src" && sh deploy/home/https/manage.sh renew
```

Для смены конфигурации Nginx повторите issue. Не запускайте одновременно
другой клиент, меняющий TXT-запись этого поддомена.
