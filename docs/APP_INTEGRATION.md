# Z-NET Android: Integration Documentation

## 1. Purpose

This document describes the current app integration:

- frontend (`app/src/main/assets/web/ui-app`) is the main UI layer;
- Kotlin is a service/bridge layer (API transport, VPN operations, quick tile, deep links, settings persistence);
- free user bootstrap is API-driven and imports subscription config from server link;
- server picker data format is compatible with `ui_server_picker.js`.

---

## 2. Main Modules

### Android host / bridge

- `app/src/main/java/com/example/v2raylitetest/WebUiActivity.kt`
  - hosts WebView;
  - injects `ZNetBridge` / `ZNET_BRIDGE` contract at document start;
  - handles app deep links `znet://...`;
  - handles payment redirection from `/payment.html`.

- `app/src/main/java/com/example/v2raylitetest/ZNetWebBridge.kt`
  - receives JS bridge calls (`request(json)`); 
  - exposes methods like:
    - `subscription.get`, `profile.sync`
    - `payment.create`
    - `vpn.start`, `vpn.stop`, `vpn.status.get`
    - `device.operator.get`
    - settings/routing/apps/logs APIs.
  - composes payload expected by frontend.

### API transport

- `app/src/main/java/com/example/v2raylitetest/BackendApiRepository.kt`
  - Mobile API base: `https://cdn.zvo-net.ru`;
  - auth header: `X-API-Key`;
  - endpoints:
    - `POST /api/mobile/users/create`
    - `GET /api/mobile/users/{user_id}/link`
    - `POST /api/mobile/payments/create`;
  - stores user metadata (`user_id`, `user_login`, `vpn_uuid`, `device_id`).

### VPN + subscription import

- `app/src/main/java/com/example/v2raylitetest/vpn/VpnFacade.kt`
  - VPN lifecycle (`startVpn`, `stopVpn`);
  - subscription import from URL/text;
  - profile/config persistence in `profiles.json`;
  - subscription metadata persistence in `subscription_meta` shared prefs;
  - hourly refresh from the same subscription URL (`refreshSubscriptionIfDue`, 1h).

### Support modules

- `app/src/main/java/com/example/v2raylitetest/DeviceOperatorResolver.kt`
  - resolves mobile operator for UI filter and bridge method.

- `app/src/main/java/com/example/v2raylitetest/VpnQuickTileService.kt`
  - Android Quick Settings tile for fast VPN toggle.

- `app/src/main/java/com/example/v2raylitetest/settings/SettingsStore.kt`
  - service/routing/settings persistence.

---

## 3. Frontend Files (UI source of truth)

- `app/src/main/assets/web/ui-app/app_live.html`
- `app/src/main/assets/web/ui-app/app.css`
- `app/src/main/assets/web/ui-app/js/core/context.js`
- `app/src/main/assets/web/ui-app/js/core/initApp.js`
- `app/src/main/assets/web/ui-app/js/ui/ui_server_picker.js`
- `app/src/main/assets/web/ui-app/js/ui/ui_profile_badges.js`

Important:

- `isPremium` is calculated in frontend from `profile.status` (`active|paid|trial|ok|success` => premium).
- free style is applied in JS/CSS:
  - `.upbuy-btn.is-filled`
  - operator CTA (`data-operator-cta`) shown for free
  - operator options (`data-operator-options`) hidden for free.

---

## 4. Startup Flow (Free User)

On app open (`subscription.get` / `profile.sync`):

1. `BackendApiRepository.fetchBootstrapOrNull(...)`:
   - calls `POST /api/mobile/users/create` with `device_id`;
   - reads `user_id`, `login`, `vpn_uuid`, optional `conn_link`;
   - if `conn_link` missing, calls `GET /api/mobile/users/{user_id}/link`.

2. `ZNetWebBridge.loadSubscriptionPayload()`:
   - takes `subscriptionUrl` (`conn_link`);
   - calls `VpnFacade.importSubscriptionSync(subscriptionUrl)`.

3. `VpnFacade` parses subscription text:
   - reads `#profile-title`, `#status`, `#announce`, `#support-url`, etc.;
   - extracts each server name from VLESS fragment (not renaming all by profile title);
   - saves configs into `files/profiles.json`;
   - saves subscription metadata into `shared_prefs/subscription_meta.xml`.

4. Bridge returns frontend payload:
   - `profile.login` (priority: created API login, then profile title);
   - `profile.status` (subscription status, not VPN runtime state);
   - `servers` array;
   - `subscriptionUrl` and extra meta fields (`announce`, `supportUrl`, ...).

---

## 5. Status Logic (Free vs Paid)

### Critical rule implemented

- Subscription status is not tied to current VPN connected/disconnected state.
- `profile.status` comes from subscription/meta/API, fallback `inactive`.

This prevents false paid-style activation just because VPN is connected.

---

## 6. Config Naming Rules

Current behavior:

- each config name is parsed from VLESS fragment (`#...`) first part before `|`;
- flag/emoji markers are removed from config name text;
- fallback name is `host:port` if fragment has no usable text.

`#profile-title` is used as profile/group metadata, not as per-config name override.

---

## 7. Hourly Subscription Refresh

Implemented in `VpnFacade.refreshSubscriptionIfDue()`:

- stores `last_sync_ts`;
- on each `subscription.get/profile.sync`:
  - if URL changed -> immediate import;
  - if same URL and 1 hour passed -> re-download + re-import;
  - otherwise skip refresh.

Refresh source is exactly the same previously received subscription URL (`conn_link`).

---

## 8. Payment Flow

- JS calls `payment.create`;
- bridge calls `BackendApiRepository.createPaymentOrNull(...)`;
- backend call: `POST /api/mobile/payments/create` with:
  - `user_id`
  - `device_id`
  - `plan` (`1|3|6|12|trial`);
- confirmation URL opens externally;
- return deep link `znet://payment/success...`;
- app triggers `profile.sync` (with delay) to refresh subscription/profile data from backend.

---

## 9. Deep Links and Quick Tile

### Deep link

In manifest + `WebUiActivity`:

- scheme: `znet://`;
- payment return is handled and triggers sync;
- normal launch path remains unchanged.

### Quick Settings tile

`VpnQuickTileService`:

- toggles VPN on tap;
- opens main screen on preference/open flow;
- tile state reflects VPN state;
- icon is app icon (configured via service resource/manifest setup).

---

## 10. On-Device Data Locations (Debug)

Package sandbox (`run-as com.example.v2raylitetest`):

- `files/profiles.json`
  - imported VLESS configs shown in UI picker.

- `shared_prefs/znet_backend_api.xml`
  - `user_id`, `user_login`, `vpn_uuid`, `device_id`, endpoint/api overrides.

- `shared_prefs/subscription_meta.xml`
  - `profile_title`, `status`, `announce`, `support_url`, `subscription_url`, `last_sync_ts`.

---

## 11. API Override Keys (SharedPrefs)

Prefs file: `znet_backend_api`

- `base_url`
- `users_create_path`
- `users_link_template`
- `payment_create_path`
- `mobile_api_key`

If not provided, defaults are used from `BackendApiRepository.kt`.

---

## 12. Notes / Known Constraints

- If backend does not provide premium status endpoint/field, status fallback remains `inactive` (free UI).
- Frontend remains authoritative for visual behavior (`isPremium`, CTA styles, picker rendering).
- Kotlin layer must keep returning data in frontend-expected formats and aliases.

