# API слой UI App

## Назначение
Этот документ описывает API-слой клиентской части `ui-app/js`: как UI отправляет действия на backend, как работает адаптер VPN и где подключается Kotlin bridge.

Документ покрывает:
- внутренние модули API;
- формат payload и endpoint-карту;
- публичный API в `window`;
- контракт интеграции с `window.ZNET_BRIDGE`.

## Быстрая схема
```text
UI modules
  -> reportAction(ctx, action, payload)
  -> actionEndpoint(action)
  -> fireAndForget(endpoint, body)
  -> backend

Connection button
  -> createVpnApiAdapter(ctx)
  -> bridge vpn API (если есть) или mock API
  -> normalizeVpnStatus(...)
  -> UI state machine
```

## Файлы API-слоя
| Файл | Назначение |
|---|---|
| `api/api_base.js` | Общий payload и выбор endpoint по action |
| `api/api_telemetry.js` | Fire-and-forget отправка действий (`POST`) |
| `api/api_vpn_adapter.js` | Унификация VPN API (`connect/disconnect/getStatus`) |

## `api_base.js`

### `baseActionPayload(ctx)`
Формирует общий блок для всех действий:

```js
{
  userId: ctx.runtimeUserId,
  platform: ctx.runtimePlatform,
  appId: ctx.state.appId,
  ts: Date.now()
}
```

### `actionEndpoint(action)`
Возвращает endpoint по ключу action из `ACTION_ENDPOINTS` (`core/constants.js`).
Если action неизвестен, возвращает пустую строку.

## `api_telemetry.js`

### `fireAndForget(url, payload)`
- Отправляет `POST` JSON.
- Использует `keepalive: true`.
- Любые сетевые ошибки подавляются (no-op), чтобы не ломать UI.

### `reportAction(ctx, action, payload = {})`
- Вызывает `actionEndpoint(action)`.
- Если endpoint найден, отправляет payload:
  - `action`,
  - пользовательские поля из `payload`,
  - общий блок `baseActionPayload(ctx)`.

Итоговая форма тела запроса:

```js
{
  action: "vpn-action",
  phase: "request",
  intent: "connect",
  source: "button",
  userId: 123456789,
  platform: "tg",
  appId: "v2raytun",
  ts: 1730000000000
}
```

## `api_vpn_adapter.js`

### Контракт адаптера для UI
`createVpnApiAdapter(ctx)` всегда возвращает объект с методами:
- `connect(): Promise<NormalizedStatus>`
- `disconnect(): Promise<NormalizedStatus>`
- `getStatus(): Promise<NormalizedStatus>`

### Нормализованный статус
```ts
type NormalizedStatus = {
  state: "connected" | "connecting" | "disconnected" | "error";
  connected: boolean;
  connecting: boolean;
  error?: string;
  raw?: unknown;
};
```

### Поведение
- Если доступен `window.ZNET_BRIDGE.vpn` с `getStatus/connect/disconnect`, используется bridge-реализация.
- Иначе используется mock-реализация (`createMockVpnApi`) для браузерного режима.
- Внешние статусы приводятся к единому виду через `normalizeVpnStatus`.
- Коды ошибок нормализуются через `normalizeErrorCode`.

## Карта endpoint-ов
Полная карта хранится в `core/constants.js` в `ACTION_ENDPOINTS`.

Основные группы:
- App actions:
  - `open_app` -> `/api/app/open-app`
  - `copy_subscription` -> `/api/app/copy-subscription`
  - `open_raw` -> `/api/app/open-raw`
- UI telemetry:
  - `ui-click` -> `/api/app/ui/click`
- VPN:
  - `vpn-action` -> `/api/app/vpn/action`
- Профиль:
  - `toggle-edit-form`, `save-profile`, `cancel-edit`, `invite-friend`, `payment-history`, `usage-stats`, `notifications`, `support`, `tg-bot`, `edit-work`
- Серверы/настройки:
  - `select-server`
  - `open-settings-sheet`, `push-sheet`, `switch-toggle`, `radio-switch`, `checkbox-switch`, `close-overlay`, `close-all`, `back`
  - группы `routing-*`, `service-*`, `reload-service-logs`, `service-logs`
- Платежи:
  - `open-payment-sheet`, `pay-cta`

## Публичный API в `window`
Публикуется в `ui/ui_connection_button.js`:
- `window.ZNET_CONNECTION_API`
- `window.ZNET_UI.connection` (алиас)

Методы фасада:
- `getState()`
- `setIdle(options?)`
- `setConnecting(options?)`
- `setConnected(options?)`
- `setError(errorCode, options?)`
- `setStatus(input, options?)`
- `syncStatus(status, options?)`
- `connect()`
- `disconnect()`
- `toggle()`
- `refresh()`
- `startPolling()`
- `stopPolling()`
- `subscribe(listener)`

Этот API предназначен для внешнего управления состоянием кнопки подключения и синхронизации с bridge-слоем.

## Интеграция Kotlin bridge

### Где подключать
Bridge должен быть доступен до инициализации UI:
- глобально в `window.ZNET_BRIDGE.vpn`;
- с методами `getStatus`, `connect`, `disconnect`.

### Минимальный контракт
```js
window.ZNET_BRIDGE = {
  vpn: {
    async getStatus() {
      return { state: "connected" };
    },
    async connect() {},
    async disconnect() {},
  },
};
```

### Допустимые ответы `getStatus()`
Адаптер понимает:
- строку состояния (`"connected"`, `"connecting"`, `"error"`, `"disconnected"`),
- или объект вида `{ state, errorCode }`,
- также принимает поле `status` вместо `state`.

При `state === "error"` код ошибки берется из `errorCode` или `code`.

## Диагностика и типовые проблемы
- Нажатия на кнопку connect не уходят в backend:
  - проверьте наличие `reportAction` в `setupConnectBtn` (пробрасывается из `initApp`);
  - проверьте, что в `ACTION_ENDPOINTS` есть ключ `vpn-action`;
  - проверьте вкладку Network на `POST /api/app/vpn/action`.
- UI не синхронизируется с нативным VPN:
  - проверьте наличие `window.ZNET_BRIDGE.vpn` и трех методов контракта;
  - убедитесь, что `getStatus()` возвращает корректный формат.
- События теряются при закрытии вкладки:
  - используется `keepalive: true`, но браузер не гарантирует 100% доставку;
  - для критичных событий нужен подтверждаемый API-поток (не fire-and-forget).

## Рекомендации по развитию
- Вынести базовый URL API в конфиг среды (`ctx`), если backend не на том же origin.
- Добавить retry/backoff только для критичных событий (не для всех telemetry-ивентов).
- Добавить correlation/request id в `baseActionPayload`, если нужна сквозная трассировка.
