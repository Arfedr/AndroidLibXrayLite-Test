# UI App API Contract

## Scope
This document describes how `ui-app/js` exchanges data with backend endpoints for settings flow, including:
- one-shot full settings snapshot on settings sheet close;
- service logs loading endpoint;
- telemetry endpoint behavior.

## Transport Basics
All UI actions use JSON `POST` with `keepalive: true` (fire-and-forget) through:
- `api/api_telemetry.js` -> `reportAction(ctx, action, payload)`
- endpoint resolution from `core/constants.js` (`ACTION_ENDPOINTS`)

Common payload fields from `baseActionPayload(ctx)`:
```json
{
  "userId": 123456,
  "platform": "tg",
  "appId": "v2raytun",
  "ts": 1760000000000
}
```

## Settings Snapshot (Primary Integration Endpoint)

### Endpoint
- `POST /api/app/settings/snapshot`
- action key: `settings-snapshot-save`

### When UI sends this request
UI sends one full snapshot when settings picker is closed from any close path:
- back from root sheet
- close all
- click on settings backdrop
- outside click close
- toggle-button close
- escape close
- swipe close
- layout change close

Before sending snapshot, current sheet draft is persisted (if valid), so backend receives final state.

### Request payload
```json
{
  "action": "settings-snapshot-save",
  "scope": "settings-picker-panel",
  "reason": "backdrop",
  "viewId": "servers",
  "stackDepth": 1,
  "saved": true,
  "snapshot": {
    "schemaVersion": 1,
    "generatedAt": "2026-02-27T12:34:56.000Z",
    "routing": {
      "mode": "manual",
      "manual": {
        "excludeLocalServices": true,
        "excludeApps": true,
        "excludeDomains": false
      },
      "onlyApps": {
        "excludeLocalServices": true
      },
      "domains": [".ru", "rutube.com"],
      "domainsText": ".ru\nrutube.com"
    },
    "service": {
      "vpn_dns": "1.1.1.1, 8.8.8.8",
      "local_socks_port": "10808",
      "mtu": "1500",
      "apps": ["telegram", "chrome"],
      "routing_apps_only": ["telegram"],
      "routing_apps_exclude": ["chrome"]
    },
    "interface": {
      "connectionStatsVisible": true
    },
    "textDrafts": {
      "servers": ".ru\nrutube.com"
    }
  },
  "userId": 123456,
  "platform": "tg",
  "appId": "v2raytun",
  "ts": 1760000000000
}
```

### Response payload
```json
{
  "ok": true,
  "data": {
    "stored": true,
    "received_at": "2026-02-27T12:34:56.789012+00:00",
    "reason": "backdrop"
  }
}
```

### Backend behavior
`webhook.py`:
- validates that `snapshot` is an object;
- stores latest snapshots in in-memory ring buffer `SETTINGS_SNAPSHOT_BUFFER`;
- logs summary (`user_id`, `platform`, `app_id`, `reason`, `routing_mode`);
- returns ack JSON.

## Service Logs Endpoint (Data Output to UI)

### Endpoint
- `POST /api/app/settings/service-logs`
- action key: `service-logs`

### Request payload
```json
{
  "limit": 300
}
```

### Response payload
```json
{
  "ok": true,
  "logs": [
    "2026-02-27 12:33:01 INFO ...",
    "2026-02-27 12:33:02 INFO ..."
  ]
}
```

If no logs found:
```json
{
  "ok": true,
  "logs": ["Логи пока отсутствуют."]
}
```

## Routing + Apps Mapping (Important for Core)

Routing mode:
- `routing.mode = "smart"`: all via VPN except local services
- `routing.mode = "manual"`: all via VPN + manual exclusions
- `routing.mode = "only_apps"`: only selected apps via VPN

Two independent app lists are persisted:
- `service.routing_apps_only`: apps that must go through VPN (for `only_apps` mode)
- `service.routing_apps_exclude`: apps excluded from VPN (for manual exclusion mode)

These lists are separate and must not overwrite each other.

## Local Storage Sources Used by Snapshot
- routing: `znet_routing_settings_v1`
- service: `znet_service_settings_v1`
- interface: `znet_interface_settings_v1`
- text drafts: `znet_full_edit_text_*`

## Telemetry Endpoints vs Stateful Endpoints

Telemetry (fire-and-forget, analytics):
- `open-settings-sheet`, `push-sheet`, `radio-switch`, `checkbox-switch`, `back`, `close-all`, etc.

Stateful endpoints (used as data contract):
- `POST /api/app/settings/snapshot` (primary full state ingest)
- `POST /api/app/settings/service-logs` (UI data source)

Recommended backend/core integration:
1. Treat snapshot endpoint as source of truth for settings state.
2. Use telemetry endpoints only for UX analytics and action tracing.
3. Apply snapshot schemaVersion for backward-compatible parsing.
