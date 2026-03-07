# Project Documentation (Full)

## 1. Project Overview

Project: Android VPN client with Web UI frontend.

Core idea:
- UI and UX logic live in bundled frontend assets (`HTML/CSS/JS`);
- Kotlin/Android layer provides native services:
  - API transport
  - bridge methods for JS
  - VPN lifecycle
  - quick settings tile
  - deep links
  - persistent storage.

Entry point (current): `WebUiActivity`.

---

## 2. Repository Structure

Root:
- `app/` Android app module
- `tools/` utility scripts (symbolization)
- `build.gradle.kts`, `settings.gradle.kts` Gradle config
- `README.md` short build notes (Go/JNI pipeline)
- `gen_assets.sh` helper for geo data download

App module (`app/src/main`):
- `java/` Kotlin source
- `assets/` Web app and static assets
- `res/` Android resources (icons, strings, layouts)
- `cpp/` JNI C/C++ bridge sources
- `jni/` native sources (`hev-socks5-tunnel`)

---

## 3. Android Module Details

### 3.1 Manifest and app components

File: `app/src/main/AndroidManifest.xml`

Declared components:
- `WebUiActivity`:
  - `MAIN/LAUNCHER`
  - deep link `znet://...`
  - quick tile preferences handler action.
- `MainActivity` (legacy/internal)
- `LogsActivity` (legacy/internal)
- `ZNetVpnService` (foreground VPN service)
- `VpnQuickTileService` (Android Quick Settings tile)

Key permissions:
- `INTERNET`
- `QUERY_ALL_PACKAGES`
- `POST_NOTIFICATIONS`
- foreground service permissions for VPN/special use.

### 3.2 Build and dependencies

File: `app/build.gradle.kts`

Main settings:
- AGP 8.5.2
- Kotlin 1.9.24
- compile/target SDK 35
- min SDK 21
- Java/Kotlin target 17
- Compose enabled
- WebKit bridge dependency (`androidx.webkit`)
- `libv2ray.aar` linked from `app/libs/libv2ray.aar`.

ABIs:
- `arm64-v8a`
- `armeabi-v7a`
- `x86_64`

---

## 4. Runtime Architecture

## 4.1 UI host and bridge

### `WebUiActivity.kt`

Responsibilities:
- initializes WebView + asset loader;
- injects JS bridge contract at document start (`ZNetBridge`, `ZNET_BRIDGE`);
- handles external navigation;
- handles payment page open flow;
- processes deep links (`znet://payment/...`);
- emits custom web events (`znet:event`).

### `ZNetWebBridge.kt`

Responsibilities:
- entrypoint for JS calls (`request(json)`).
- whitelist of allowed methods.
- method dispatch to native features:
  - app/profile info
  - VPN start/stop/status
  - settings/routing/apps/logs/traffic
  - subscription sync
  - payment creation
  - operator detection.

Bridge compatibility:
- supports both `window.ZNetBridge.call(...)` and `window.ZNET_BRIDGE.call(...)`.

---

## 4.2 Backend/API transport

### `BackendApiRepository.kt`

Current mobile API contract:
- base: `https://cdn.zvo-net.ru`
- auth header: `X-API-Key`
- endpoints:
  - `POST /api/mobile/users/create`
  - `GET /api/mobile/users/{user_id}/link`
  - `POST /api/mobile/payments/create`

What it stores in shared prefs (`znet_backend_api`):
- `device_id`
- `user_id`
- `user_login`
- `vpn_uuid`
- `installation_id`
- optional endpoint/api overrides.

Bootstrap flow:
- ensure/create user;
- obtain `conn_link`;
- return normalized payload for bridge.

Payment flow:
- sends `user_id + device_id + plan`;
- maps response `confirmation_url` to bridge-friendly aliases.

---

## 4.3 VPN and subscription handling

### `VpnFacade.kt`

Responsibilities:
- VPN start/stop pipeline;
- Xray config generation and runtime orchestration;
- profile/config repositories interaction;
- installed apps/routing/log/traffic APIs for frontend;
- subscription import from URL/text;
- hourly refresh for the same subscription URL.

Subscription behavior:
- parses subscription text (`#...` metadata + `vless://...` lines);
- stores configs in `files/profiles.json`;
- stores subscription metadata in `shared_prefs/subscription_meta.xml`.

Important status rule:
- subscription status is not tied to current VPN connected state;
- `profile.status` uses subscription/meta status (free/paid logic stays correct).

Naming behavior:
- config display names are parsed from VLESS fragment text;
- `#profile-title` is profile metadata/group, not forced config name.

---

## 4.4 Operator detection

### `DeviceOperatorResolver.kt`

Responsibilities:
- reads mobile/network operator from Android services;
- normalizes value for frontend filtering;
- exposed through bridge method `device.operator.get`.

---

## 4.5 Quick settings tile

### `VpnQuickTileService.kt`

Responsibilities:
- quick toggle connect/disconnect from notification shade;
- tile state sync with VPN state;
- opens app main screen for tile preference/open flow.

---

## 4.6 Settings persistence

### `settings/SettingsStore.kt`

Responsibilities:
- stores service/routing/UI-related preferences;
- serializes/deserializes JSON config for bridge methods.

---

## 5. Frontend (Web UI) Layer

Path: `app/src/main/assets/web/ui-app`

Main files:
- `app_live.html` app shell
- `app.css` styles
- `js/core/context.js` context bootstrap and `isPremium` resolution
- `js/core/initApp.js` UI initialization and behavior wiring
- `js/ui/ui_server_picker.js` server parsing/picker/filter logic
- `js/ui/ui_profile_badges.js` status and badge rendering.

Free/Premium behavior:
- `isPremium` computed from `profile.status` (`active|paid|trial|ok|success`);
- free mode applies purchase-focused style:
  - filled upbuy buttons
  - operator CTA shown
  - operator selection buttons hidden/blocked.

Server picker compatibility:
- accepts text subscription (`vless://...` lines);
- accepts JSON `servers` in root or `data.servers` or `payload.servers`;
- supports server object alias fields (`url/vless/uri/link/raw/config`, etc.).

---

## 6. Native / JNI / Go Stack

### 6.1 C/C++ bridge

Path: `app/src/main/cpp`
- `CMakeLists.txt`
- `native-lib.cpp`
- `hevbridge.c`

### 6.2 JNI native sources

Path: `app/src/main/jni/hev-socks5-tunnel`
- native tunnel dependencies used by VPN runtime.

### 6.3 Go mobile binding (`libv2ray.aar`)

Defined tasks in `app/build.gradle.kts`:
- `buildGoJniDebug`
- `buildGoJniRelease`

`README.md` documents:
- gomobile build steps
- symbol artifacts
- symbolization command.

---

## 7. Data Storage (On Device)

App sandbox key files:

- `files/profiles.json`
  - imported VLESS configs shown in server picker.

- `files/xray_config.json`
  - runtime Xray config.

- `files/hev_tun.yaml`
  - runtime tunnel config.

- `shared_prefs/znet_backend_api.xml`
  - API/user/device metadata and endpoint overrides.

- `shared_prefs/subscription_meta.xml`
  - profile title/status/support/announce/subscription URL/last sync time.

- `shared_prefs/web_ui.xml`
  - selected profile and UI-side persistent fields.

---

## 8. Deep Link and Payment

Deep link scheme:
- `znet://...`

Payment return path:
- payment page redirects back to app via `znet://payment/...`;
- app emits payment event and triggers profile/subscription sync.

---

## 9. Legacy and Parallel Code Paths

Some classes/screens exist in parallel:
- root package `MainActivity.kt` and `ui/screens/main/MainActivity.kt`
- root `LogsActivity.kt` and `ui/screens/logs/LogsActivity.kt`
- `bridge/CabinetBridge.kt`, `HevBridge.kt`, `webview/*`.

Current production entrypoint is `WebUiActivity`; legacy classes may still be useful for fallback/debug, but not primary runtime flow.

---

## 10. Build, Run, and Verification

Typical commands:
- compile Kotlin:
  - `.\gradlew.bat :app:compileDebugKotlin`
- install to connected device:
  - `.\gradlew.bat :app:installDebug`
- clean rebuild:
  - `.\gradlew.bat :app:clean :app:compileDebugKotlin`

Device checks:
- `adb shell pm clear com.example.v2raylitetest`
- `adb shell am start -n com.example.v2raylitetest/.WebUiActivity`
- inspect app files:
  - `adb shell run-as com.example.v2raylitetest ls -la /data/user/0/com.example.v2raylitetest/files`
  - `adb shell run-as com.example.v2raylitetest cat /data/user/0/com.example.v2raylitetest/shared_prefs/znet_backend_api.xml`
  - `adb shell run-as com.example.v2raylitetest cat /data/user/0/com.example.v2raylitetest/shared_prefs/subscription_meta.xml`

---

## 11. Operational Rules (Current)

- Do not replace frontend architecture with native UI logic.
- Keep VPN connection logic intact when changing bridge/API code.
- Keep server data format compatible with `ui_server_picker.js`.
- Import and refresh configs from server-provided subscription link.
- Keep free/premium UI behavior driven by subscription status, not VPN connection state.

