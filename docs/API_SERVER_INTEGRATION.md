# API Server Integration — Документация

## 1. Цель API-слоя
Нативный слой приложения не реализует бизнес-логику подписки локально. Его задача:
- вызвать серверные endpoint'ы;
- получить профиль/ссылку/платёжные данные;
- отдать данные во фронтенд через bridge в ожидаемом формате.

Реализация: `app/src/main/java/com/example/v2raylitetest/BackendApiRepository.kt`.

## 2. Базовый контракт Mobile API
Базовый URL (по умолчанию):
- `https://cdn.zvo-net.ru`

Аутентификация:
- Header: `X-API-Key: <MOBILE_API_KEY>`

Базовый формат ответа:
```json
{ "ok": true, "data": { ... } }
```
или
```json
{ "ok": false, "error": "..." }
```

## 3. Используемые endpoint'ы

## 3.1 Создание/получение mobile-пользователя
`POST /api/mobile/users/create`

Request body:
```json
{ "device_id": "android_xxx" }
```

Используется в `ensureMobileUserOrNull()`.

Что сохраняется локально:
- `user_id`
- `login`
- `name/display_name` (если есть)
- `avatar`/`photo` (если есть)
- `vpn_uuid`
- `status` (если есть)

## 3.2 Получение subscription link
`GET /api/mobile/users/{user_id}/link`

Используется в `fetchUserLinkPayloadById(userId)`.

Что извлекается:
- `conn_link` (или `link`)
- profile fields (`name`, `avatarUrl`, `status`) если сервер их вернул

Fallback:
- если link не пришёл, но есть `vpn_uuid`, строится `https://ok24-server.com/.netlify/functions/subscription/{vpn_uuid}`.

## 3.3 Создание платежа
`POST /api/mobile/payments/create`

Request body:
```json
{
  "user_id": 123,
  "device_id": "android_xxx",
  "plan": "1"
}
```

В `createPaymentOrNull(...)` извлекается URL оплаты из полей:
- `confirmation_url`
- `confirmationUrl`
- `payment_url`
- `url`

И возвращается унифицированный объект для bridge:
- `paymentUrl`
- `url`
- `redirectUrl`
- `data`

## 4. Как API связывается с bridge

Поток `subscription.get` / `profile.sync`:
1. Web вызывает bridge-метод.
2. `ZNetWebBridge.loadSubscriptionPayload()` вызывает `backendApi.fetchBootstrapOrNull(operator)`.
3. На основе ответа API + локального meta формируется payload:
- `profile`
- `status`
- `servers`
- `subscriptionUrl`
- `subscription`
4. Payload возвращается во фронт.

Поток `payment.create`:
1. Web вызывает `payment.create`.
2. `ZNetWebBridge` вызывает `backendApi.createPaymentOrNull(...)`.
3. Возвращает payment URL и флаг `opened`.

## 5. Как происходит импорт серверов

1. API даёт `subscriptionUrl` или `subscriptionText`.
2. `ZNetWebBridge` вызывает:
- `vpnFacade.importSubscriptionSync(subscriptionUrl)`, или
- `vpnFacade.importSubscriptionTextSync(subscriptionText, "subscription:inline")`.
3. `VpnFacade` парсит VLESS, обновляет профили/серверы.
4. Во фронт уходит массив `servers` в формате, который понимает `ui_server_picker.js`.

Важно: фронтенд ожидает форматы из `server-picker-format.md`.

## 6. Формат серверов для фронта
Поддерживаются 2 канала:
- raw subscription text (`vless://...` по строкам)
- JSON (`servers`, `data.servers`, `payload.servers`)

Для JSON-элемента поддерживаются алиасы URL-поля:
- `url|vless|uri|link|raw|config`

Документ формата:
- `app/src/main/assets/web/ui-app/docs/server-picker-format.md`

## 7. isPremium / статус подписки
В итоговом payload для UI:
- `status` берётся из server profile/status
- `subscription.mode` = `paid`/`free` по `BackendApiRepository.isPremiumStatus(status)`

Активные статусы (премиум):
- `active`, `paid`, `trial`, `ok`, `success` (includes, case-insensitive)

## 8. Кэширование и идентификаторы
`BackendApiRepository` хранит в SharedPreferences:
- installation id
- device id (`android_...`)
- cached user id/login/name/avatar/status
- api settings

Ключевые методы:
- `installationId()`
- `deviceId()`
- `apiKey()`

## 9. Конфигурация endpoint'ов и ключа
Источник: SharedPreferences `znet_backend_api`.

Параметры:
- `baseUrl`
- `usersCreatePath`
- `usersLinkTemplate`
- `paymentCreatePath`
- `apiKey`

Дефолты зашиты в `BackendApiRepository` (DEFAULT_*).

## 10. Сетевой транспорт
HTTP-клиент: `HttpURLConnection`.

Параметры:
- timeout connect/read
- `Accept: application/json`
- `Content-Type: application/json; charset=utf-8`
- `X-API-Key`

Если вызов идёт с main thread, запрос исполняется через single-thread `Executor` + `FutureTask`.

## 11. Где добавлять/обновлять зависимости

## 11.1 Gradle зависимости приложения
Файл: `app/build.gradle.kts`

Текущие ключевые зависимости:
- `androidx.webkit:webkit`
- Compose stack
- `libs/libv2ray.aar`

## 11.2 V2Ray AAR
Подключение:
```kotlin
implementation(files("libs/libv2ray.aar"))
```

Генерация/обновление AAR (gomobile task'и):
- `ensureGoMobile`
- `gomobileInit`
- `buildGoJniDebug`
- `buildGoJniRelease`

Если меняется `libv2ray`/Go-код, AAR нужно пересобрать и обновить в `app/libs/libv2ray.aar`.

## 12. Практический флоу (prod)
1. Приложение стартует.
2. `subscription.get` -> backend создаёт/находит пользователя, отдаёт link/profile.
3. Приложение импортирует подписку и отдаёт сервера в UI.
4. Пользователь выбирает тариф -> `payment.create` -> open confirmation URL.
5. Возврат по `znet://payment/...`.
6. Приложение вызывает `profile.sync` и обновляет servers/status из сервера.

## 13. Ошибки и fallback
- Если API временно недоступен: `fetchBootstrapOrNull` возвращает `null`.
- Bridge формирует безопасный fallback из локальных данных (`fetchProfileOrNull`/local profile).
- UI не должен получать поломанный JSON-формат.

## 14. Что нельзя делать в клиенте
- Нельзя локально “активировать подписку” без server ответа.
- Нельзя самостоятельно генерировать серверный профиль как источник истины.
- Нельзя менять контракт серверов так, чтобы ломался `ui_server_picker.js`.

## 15. Ключевые файлы
- `app/src/main/java/com/example/v2raylitetest/BackendApiRepository.kt`
- `app/src/main/java/com/example/v2raylitetest/ZNetWebBridge.kt`
- `app/src/main/java/com/example/v2raylitetest/vpn/VpnFacade.kt`
- `app/src/main/assets/web/ui-app/docs/server-picker-format.md`
- `app/build.gradle.kts`
