# Android VPN App — Полная техническая документация

## 1. Назначение проекта
Приложение — Android VPN-клиент с WebView-интерфейсом (JS/HTML/CSS в `app/src/main/assets/web/ui-app`) и нативным Kotlin-сервисным слоем.

Принцип архитектуры:
- фронтенд (Web UI) управляет интерфейсом и пользовательским флоу;
- нативный слой предоставляет bridge/API, управление VPN, quick settings tile, deep link, системные интеграции.

## 2. Точка входа и жизненный цикл

### 2.1 Activity и сервисы
- Launcher Activity: `WebUiActivity`
- VPN Service: `ZNetVpnService`
- Quick Settings Tile: `VpnQuickTileService`

Файл: `app/src/main/AndroidManifest.xml`

### 2.2 Что происходит при запуске
1. Стартует `WebUiActivity`.
2. Инициализируются:
- `SettingsStore`
- `BackendApiRepository`
- `VpnFacade`
- `ZNetWebBridge`
3. Поднимается нативный preloader overlay.
4. Конфигурируется WebView, регистрируются JS bridge-интерфейсы:
- `ZNetNative`
- `AndroidBridge`
5. Загружается web-приложение: `https://appassets.androidplatform.net/assets/web/ui-app/app_live.html?v=8`
6. После bootstrap фронтенд сообщает готовность через `AndroidBridge.appReady()` / `znet:app-ready`, и overlay скрывается.

Ключевой файл: `app/src/main/java/com/example/v2raylitetest/WebUiActivity.kt`

## 3. Структура слоёв

### 3.1 Web (UI)
Папка: `app/src/main/assets/web/ui-app`
- `app_live.html` — основной HTML
- `app.css` — стили
- `js/main.js` — bootstrap entry
- `js/core/initApp.js` — инициализация UI, загрузка данных, сигнал готовности
- `js/ui/*` — экраны/виджеты (server picker, профиль, кнопка connect и т.д.)

### 3.2 Bridge и backend-адаптер
- `ZNetWebBridge.kt` — основной RPC-мост Web -> Native
- `BackendApiRepository.kt` — HTTP-клиент к серверному API
- `DeviceOperatorResolver.kt` — определение мобильного оператора

### 3.3 VPN runtime
- `VpnFacade.kt` — orchestration уровня приложения (импорт подписки, выбор сервера, старт/стоп)
- `ZNetVpnService.kt` — foreground VPN service
- `ConfigRepository.kt` / `ProfileRepository.kt` — хранение конфигов/профилей
- `VpnRuntimeStateStore.kt` — состояние runtime для QS/восстановления

## 4. Как общаются фронт и нативная часть

## 4.1 Bridge-контракт
Основная точка: `ZNetNative.request(jsonString)`.
Формат запроса:
```json
{ "id": "req1", "method": "vpn.status.get", "params": {} }
```
Формат ответа:
```json
{ "ok": true, "id": "req1", "method": "vpn.status.get", "data": { ... } }
```
или
```json
{ "ok": false, "error": { "code": "...", "message": "..." } }
```

## 4.2 Разрешённые методы (основные)
Определены в `ZNetWebBridge.allowedMethods`.
Ключевые группы:
- app: `app.ping`
- profile/subscription: `profile.get`, `subscription.get`, `profile.sync`
- vpn/service: `vpn.start`, `vpn.stop`, `vpn.status.get`, `service.status`, `service.traffic.get`
- settings/routing: `vpn.settings.get/set`, `service.routing.get/set`
- servers/apps: `apps.list`, `apps.select`, `service.apps.list`
- payment: `payment.create`
- device: `device.operator.get`
- utility: `open.url`, `clipboard.copy`, `toast.show`

## 4.3 События Native -> Web
`WebUiActivity.emitEvent` шлёт в WebView `window.dispatchEvent(new CustomEvent('znet:event', { detail }))`.
Примеры:
- `vpn.statusChanged`
- `subscriptionUpdated`
- `paymentSuccess`
- `app.deepLink`

## 4.4 Сигнал готовности UI
Два канала:
- событие `znet:app-ready` (JS)
- прямой вызов `AndroidBridge.appReady()`

Это используется для безопасного скрытия native preloader только после реальной готовности интерфейса.

## 5. Как работает VPN

## 5.1 Старт
Путь:
- Web -> `vpn.start`
- `ZNetWebBridge` -> `VpnFacade.startVpn`
- `VpnFacade` подготавливает конфиг/маршрутизацию
- `WebUiActivity` через Host API просит старт foreground-сервиса
- `ZNetVpnService` поднимает VPN (tun), запускает native pipeline (`HevTunNative`)

## 5.2 Стоп
- Web -> `vpn.stop`
- `VpnFacade.stopVpn`
- `WebUiActivity` -> `ZNetVpnService.ACTION_STOP`

## 5.3 Трафик/пинг
`VpnFacade.getTrafficStatsJson()`:
- снимает `TrafficStats` (rx/tx)
- считает скорость
- периодически делает ping probe
- отдаёт JSON в bridge метод `service.traffic.get`

## 5.4 Жизнь после сворачивания/закрытия
`ZNetVpnService` — foreground service (`stopWithTask=false`), поэтому VPN не должен падать при закрытии UI.

## 6. Импорт подписки и серверы

## 6.1 Источник данных
`ZNetWebBridge.loadSubscriptionPayload()`:
- запрашивает профиль/ссылку у `BackendApiRepository`
- при наличии `subscriptionUrl` импортирует через `VpnFacade.importSubscriptionSync(url)`
- или импортирует `subscriptionText`

## 6.2 Формат серверов для UI
Поддержка:
- текст подписки (несколько `vless://` строк)
- JSON (`servers` / `data.servers` / `payload.servers`)

Для UI picker соблюдается контракт, описанный в:
- `app/src/main/assets/web/ui-app/docs/server-picker-format.md`

## 6.3 Автообновление
`VpnFacade.refreshSubscriptionIfDue()` — обновляет подписку при истечении интервала (по умолчанию ~1 час).

## 7. Платёжный флоу
1. Front вызывает `payment.create`.
2. `BackendApiRepository.createPaymentOrNull(...)` создаёт платёж на сервере.
3. Возвращается URL оплаты (`paymentUrl/confirmation_url`).
4. Приложение открывает URL во внешнем браузере.
5. Возврат в приложение по deep link `znet://...`.
6. `WebUiActivity.handleIncomingIntent` отправляет событие `paymentSuccess`, затем через ~2 секунды запускает `profile.sync`.

## 8. Deep Link
Схема: `znet://`.
Обрабатывается в `WebUiActivity.handleIncomingIntent`.
Сценарии:
- `znet://payment/...` -> триггер обновления профиля/подписки
- остальные deep link -> `app.deepLink` в frontend

## 9. Quick Settings Tile
Класс: `VpnQuickTileService`.
Функции:
- toggle VPN (start/stop)
- отображение состояния `ACTIVE/INACTIVE`
- запуск `WebUiActivity` на экран подключения при системном открытии tile preferences/long press path.

## 10. Настройки и хранение данных

## 10.1 SharedPreferences
Используются для:
- backend API key/endpoints и user cache (`BackendApiRepository`)
- subscription meta (`VpnFacade`)
- selected profile id (`VpnFacade`)
- runtime VPN state (`VpnRuntimeStateStore`)

## 10.2 Локальные файлы
- runtime web fallback assets (`files/web_runtime`)
- xray/vpn configs (`files/...`)

## 11. Preloader и готовность UI
- native overlay живёт в `activity_web_main.xml` и управляется из `WebUiActivity`.
- скрытие не на `onPageFinished`, а после app-ready + проверок стабильности.
- после hide: `visibility=GONE`, анимации отменяются.

## 12. Compose в проекте
Compose включён в `build.gradle.kts`, но основной пользовательский поток сейчас идёт через `WebUiActivity` + WebView.
Compose-экраны (`ui/screens/*`) используются как вспомогательные/альтернативные модули.

## 13. Ключевые файлы
- `app/src/main/java/com/example/v2raylitetest/WebUiActivity.kt`
- `app/src/main/java/com/example/v2raylitetest/ZNetWebBridge.kt`
- `app/src/main/java/com/example/v2raylitetest/BackendApiRepository.kt`
- `app/src/main/java/com/example/v2raylitetest/vpn/VpnFacade.kt`
- `app/src/main/java/com/example/v2raylitetest/ZNetVpnService.kt`
- `app/src/main/java/com/example/v2raylitetest/VpnQuickTileService.kt`
- `app/src/main/assets/web/ui-app/js/core/initApp.js`
- `app/src/main/assets/web/ui-app/docs/server-picker-format.md`

## 14. Что важно не ломать при доработках
- Не переносить UI-логику из фронта в Kotlin без необходимости.
- Не менять формат bridge-ответов, который ожидает JS.
- Не ломать pipeline `subscription -> import -> profiles -> connect`.
- Не ломать foreground-поведение VPN service.
