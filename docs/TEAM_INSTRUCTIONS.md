# Рабочая Инструкция Для Разработки

## 1. Что нужно установить

1. Установить `Android Studio` (последняя стабильная версия).
2. Установить `JDK 17`.
3. Установить `Android SDK` (platform + build-tools под `compileSdk 35`).
4. Установить `Android NDK` (для native-сборки из `app/src/main/cpp` и `app/src/main/jni`).
5. Установить `Go` и `gomobile` (для `libv2ray.aar` пайплайна).
6. Установить `ADB` и проверить, что устройство видно через `adb devices`.

---

## 2. Что запускать

1. Сборка:
   - `.\gradlew.bat :app:compileDebugKotlin`
2. Установка на устройство:
   - `.\gradlew.bat :app:installDebug`
3. Полная пересборка при проблемах:
   - `.\gradlew.bat :app:clean :app:installDebug`

---

## 3. Что не трогать (зона владельца VPN)

Ниже зоны, которые **не изменяем** без отдельного согласования:

1. `app/src/main/java/com/example/v2raylitetest/vpn/`
2. `app/src/main/java/com/example/v2raylitetest/ZNetVpnService.kt`
3. `app/src/main/java/com/example/v2raylitetest/MyVpnService.kt`
4. `app/src/main/cpp/`
5. `app/src/main/jni/`
6. `app/src/main/assets/tun2socks/`
7. пайплайн `libv2ray.aar` и связанные задачи в `app/build.gradle.kts` (часть Go/JNI).

Смысл: вся логика VPN, туннеля, нативной маршрутизации и низкоуровневого подключения — зона владельца VPN.

---

## 4. Что можно менять

Разрешённая зона изменений:

1. Web UI:
   - `app/src/main/assets/web/ui-app/`
   - `app/src/main/assets/www/` (если используется в текущем сценарии)
2. Bridge и API-слой:
   - `WebUiActivity.kt`
   - `ZNetWebBridge.kt`
   - `BackendApiRepository.kt`
   - UI-связанные части `settings/`, `webview/`, `bridge/`
3. Deep link, платёжный flow, профиль/кабинет, операторские фильтры, отрисовка и UX.

---

## 5. Правила изменений

1. Не ломать существующее VPN-подключение.
2. Не переносить UI-логику из JS во Flutter/Compose/Kotlin без необходимости.
3. Сохранять формат данных, ожидаемый `ui_server_picker.js`.
4. Для free/premium полагаться на `profile.status`, а не на факт подключения VPN.
5. Все сетевые вызовы делать в фоне (без `NetworkOnMainThreadException`).

---

## 6. Что проверять перед сдачей

1. Первый запуск:
   - создаётся/получается free-пользователь через API;
   - приходит `conn_link`;
   - серверы импортируются.
2. UI:
   - для free статуса отображается free-стиль покупки;
   - в профиле сверху отображается ник пользователя, созданный API.
3. Платёж:
   - создаётся платёж через API;
   - открывается `confirmation_url`;
   - возврат по `znet://...` не ломает обычный запуск.
4. Quick tile:
   - иконка корректная;
   - toggle VPN работает;
   - открывает главный экран.

---

## 7. Комментарий по ответственности

В плане VPN и низкоуровневой части (туннель, маршрутизация, native/NDK/JNI) — работа владельца VPN.

Во всём остальном (фронтенд, bridge, API-интеграция, deep link, оплата, UX) — можно вносить изменения.

