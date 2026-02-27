# UI App JS (ES Modules)

## Обзор
Этот каталог содержит модульную версию клиентского JS для `ui-app`.
Код разделен по слоям (`core`, `api`, `ui`, `pwa`, `media`, `utils`) и загружается как нативные ES Modules без bundler.

Цели структуры:
- сохранить поведение интерфейса после рефакторинга монолита;
- убрать лишние глобальные утечки;
- оставить понятную точку расширения для Kotlin bridge.

## Точка входа
- Файл входа: `ui-app/js/main.js`.
- В HTML должен подключаться только он:

```html
<script type="module" src="./js/main.js"></script>
```

`main.js` только создает контекст (`createContext`) и вызывает `initApp(ctx)`.

## Структура каталогов
```text
ui-app/js/
  main.js
  README.md
  API_README.md
  core/
    constants.js
    context.js
    dom.js
    initApp.js
  api/
    api_base.js
    api_telemetry.js
    api_vpn_adapter.js
  ui/
    ui_action_status.js
    ui_app_dropdown.js
    ui_connection_button.js
    ui_edit_stacks_shared.js
    ui_full_edit_stack.js
    ui_inline_settings_stack.js
    ui_micro_anims.js
    ui_payment_sheet.js
    ui_profile_badges.js
    ui_profile_edit.js
    ui_server_picker.js
    ui_swiper_nav.js
  pwa/
    pwa_install.js
    pwa_sw.js
  media/
    media_video_loop.js
  utils/
    utils_dom.js
    utils_net.js
    utils_platform.js
    utils_storage.js
    utils_text.js
```

## Карта модулей
- `core/context.js`: чтение `#zvo-data`, сбор runtime-параметров, базового состояния и ссылок на DOM.
- `core/dom.js`: единая точка получения DOM-элементов (`null` допускается и обрабатывается в UI-модулях).
- `core/constants.js`: константы интерфейса, состояния соединения, action-to-endpoint карта, ключи storage.
- `core/initApp.js`: порядок инициализации приложения и связывание глобальных обработчиков.
- `api/api_base.js`: общий payload для действий и резолвер endpoint по action.
- `api/api_telemetry.js`: fire-and-forget POST для телеметрии/действий.
- `api/api_vpn_adapter.js`: унифицированный адаптер VPN API (`connect`, `disconnect`, `getStatus`) с fallback на mock.
- `ui/*`: экранная логика (кнопка подключения, dropdown-ы, профиль, payment sheet, навигация, стеки настроек, анимации).
- `pwa/*`: service worker и install prompt.
- `media/media_video_loop.js`: фоновые видео/луп.
- `utils/*`: утилиты для текста, storage, платформы, DOM и сетевых helpers.

## Публичный API в `window`
Публичными считаются только:
- `window.ZNET_CONNECTION_API` (основной фасад состояния/управления кнопкой подключения);
- `window.ZNET_UI.connection` (алиас к тому же API).

Остальные модули не должны протекать в глобальную область.

## Заглушки API и замена на Kotlin bridge
Текущая точка выбора API находится в `api/api_vpn_adapter.js`:
- если есть `window.ZNET_BRIDGE.vpn` с методами `getStatus`, `connect`, `disconnect`, используется bridge;
- иначе используется mock-реализация для веб-режима.

Минимальный контракт Kotlin bridge:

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

Нормализованный статус для UI:

```js
{
  state: "connected" | "connecting" | "disconnected" | "error",
  connected: boolean,
  connecting: boolean,
  error?: string,
  raw?: unknown
}
```

## Важные замечания
- Используйте только `type="module"` в HTML для точки входа.
- Проверяйте пути ассетов относительно файла HTML (`./resources/...`, `./icons/...` и т.д.).
- Не запускайте страницу через `file://` для PWA и fetch-сценариев; нужен HTTP(S) origin.
- При отсутствии DOM-узла модуль должен завершаться через early return, без падения приложения.
