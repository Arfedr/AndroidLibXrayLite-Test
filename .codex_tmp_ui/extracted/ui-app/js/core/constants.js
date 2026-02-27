/**
 * Shared UI and API constants.
 */
export const HARD_CODED_SERVERS_TXT = `
#profile-title: base64:Wi1ORVQgfCB0Z18xNDE2NjAzNjU2
#profile-update-interval: 1
#subscription-userinfo: upload=0; download=0; total=0; expire=1773923825
#support-url: https://t.me/zvo_net_support_bot
#update-always: true
announce: "Нажмите сюда для продления вашей подписки, или её редактирования"
announce-url: "https://cdn.zvo-net.ru/open/1416603656"
#profile-web-page-url: https://cdn.zvo-net.ru/open/1416603656
#subscription-auto-update-open-enable: 1

vless://ea08f4f4-055e-49a3-881a-e8b4f8d79dce@84.201.169.216:8090?type=xhttp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sun6-21.userapi.com&sid=6b2f4e6ac9b1d2f0&mode=auto&path=%2F#%E2%AD%90%20%D0%9F%D0%BE%D0%BB%D1%8C%D1%88%D0%B0%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%9C%D0%95%D0%93%D0%90%D0%A4%D0%9E%D0%9D%20%D0%A22%20%E2%AD%90
vless://32b95843-666e-43ad-9e15-829d5759a8d7@game.overload.ovh:6443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=chrome&sni=fldedone.serverstats.ru&sid=a20d3ed244c76426&spx=%2F&flow=xtls-rprx-vision#%F0%9F%87%AB%F0%9F%87%AE%D0%A4%D0%B8%D0%BD%D0%BB%D1%8F%D0%BD%D0%B4%D0%B8%D1%8F%20%7C%20%D0%91%D0%AB%D0%A1%D0%A2%D0%A0%D0%AB%D0%99%E2%9A%A1
vless://745a64b3-7287-4e1d-bc8d-71d4ba5cd1d3@41.216.182.242:443?type=tcp&security=reality&encryption=none&pbk=Z88oJkAlkDebvsJkQ72IO-SFa215Z3-kWzH8JtYMVUg&fp=chrome&sni=m.vk.ru&sid=b9339670&spx=%2F&flow=xtls-rprx-vision#%F0%9F%87%B8%F0%9F%87%AA%D0%A8%D0%B2%D0%B5%D1%86%D0%B8%D1%8F%20%7C%20%D0%91%D0%AB%D0%A1%D0%A2%D0%A0%D0%AB%D0%99%E2%9A%A1
vless://32b95843-666e-43ad-9e15-829d5759a8d7@178.154.207.153:443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=ads.x5.ru&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%A9%F0%9F%87%AA%D0%93%D0%B5%D1%80%D0%BC%D0%B0%D0%BD%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%9C%D0%95%D0%93%D0%90%D0%A4%D0%9E%D0%9D%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20%D0%A22
vless://32b95843-666e-43ad-9e15-829d5759a8d7@51.250.99.1:443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sun6-21.userapi.com&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%A9%F0%9F%87%AA%D0%93%D0%B5%D1%80%D0%BC%D0%B0%D0%BD%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%9C%D0%95%D0%93%D0%A4%D0%9E%D0%9D%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20%D0%A22
vless://32b95843-666e-43ad-9e15-829d5759a8d7@84.201.168.65:443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=ads.x5.ru&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%AB%F0%9F%87%AE%D0%A4%D0%B8%D0%BD%D0%BB%D1%8F%D0%BD%D0%B4%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20%D0%A22
vless://32b95843-666e-43ad-9e15-829d5759a8d7@178.154.200.64:8090?type=xhttp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sun6-22.userapi.com&sid=6b2f4e6ac9b1d2f0#%F0%9F%87%AB%F0%9F%87%AE%D0%A4%D0%B8%D0%BD%D0%BB%D1%8F%D0%BD%D0%B4%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%A22
vless://32b95843-666e-43ad-9e15-829d5759a8d7@51.250.16.219:7443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=ads.x5.ru&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%AB%F0%9F%87%AE%D0%A4%D0%B8%D0%BD%D0%BB%D1%8F%D0%BD%D0%B4%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%9C%D0%95%D0%93%D0%A4%D0%9E%D0%9D
vless://32b95843-666e-43ad-9e15-829d5759a8d7@51.250.20.115:8090?type=xhttp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sso.passport.yandex.ru&sid=6b2f4e6ac9b1d2f0#%F0%9F%87%AA%F0%9F%87%AA%D0%AD%D1%81%D1%82%D0%BE%D0%BD%D0%B8%D1%8F%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%9C%D0%95%D0%93%D0%A4%D0%9E%D0%9D
vless://32b95843-666e-43ad-9e15-829d5759a8d7@51.250.9.25:7443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=ads.x5.ru&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%B5%F0%9F%87%B1%D0%9F%D0%BE%D0%BB%D1%8C%D1%88%D0%B0%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20T2
vless://32b95843-666e-43ad-9e15-829d5759a8d7@178.154.221.31:8090?type=xhttp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sso.passport.yandex.ru&sid=6b2f4e6ac9b1d2f0#%F0%9F%87%B5%F0%9F%87%B1%D0%9F%D0%BE%D0%BB%D1%8C%D1%88%D0%B0%20%7C%20%D0%9C%D0%95%D0%93%D0%A4%D0%9E%D0%9D
vless://32b95843-666e-43ad-9e15-829d5759a8d7@51.250.9.25:8090?type=xhttp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=ads.x5.ru&sid=6b2f4e6ac9b1d2f0#%F0%9F%87%B5%F0%9F%87%B1%D0%9F%D0%BE%D0%BB%D1%8C%D1%88%D0%B0%20%7C%20%D0%9C%D0%95%D0%93%D0%A4%D0%9E%D0%9D%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20%D0%A22
vless://32b95843-666e-43ad-9e15-829d5759a8d7@84.201.169.216:443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=sun6-22.userapi.com&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%B5%F0%9F%87%B1%D0%9F%D0%BE%D0%BB%D1%8C%D1%88%D0%B0%20%7C%20%D0%9C%D0%A2%D0%A1%20%D0%91%D0%98%D0%9B%D0%90%D0%99%D0%9D%20%D0%A22
vless://93c53af4-5f29-43c9-b9e0-7401039e59ab@144.31.255.149:443?type=tcp&security=reality&encryption=none&pbk=cgC5bbhd5yBux640jhO_KBlkHnWTNwBrT1Y9_H8lgXA&fp=chrome&sni=m.vk.com&sid=e974bf7a9f09e198&flow=xtls-rprx-vision#%F0%9F%87%BA%F0%9F%87%B8%D0%A1%D0%A8%D0%90
vless://32b95843-666e-43ad-9e15-829d5759a8d7@147.45.49.163:8443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=jap.speedload.online&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%AF%F0%9F%87%B5%D0%AF%D0%BF%D0%BE%D0%BD%D0%B8%D1%8F
vless://32b95843-666e-43ad-9e15-829d5759a8d7@144.31.130.225:8443?type=tcp&security=reality&encryption=none&pbk=J5ITJbg5FQFembAfkogKHHQB6DigsFXQxK7xu-QMWUs&fp=qq&sni=cypr.speedload.online&sid=a20d3ed244c76426&flow=xtls-rprx-vision#%F0%9F%87%A8%F0%9F%87%BE%D0%9A%D0%B8%D0%BF%D1%80
`;

/**
 * Action endpoints map used for fire-and-forget telemetry calls.
 */
export const ACTION_ENDPOINTS = Object.freeze({
  open_app: "/api/app/open-app",
  copy_subscription: "/api/app/copy-subscription",
  open_raw: "/api/app/open-raw",
  "ui-click": "/api/app/ui/click",
  "toggle-edit-form": "/api/app/profile/toggle-edit-form",
  edit: "/api/app/profile/edit-field",
  "save-profile": "/api/app/profile/save",
  "cancel-edit": "/api/app/profile/cancel",
  "invite-friend": "/api/app/profile/invite-friend",
  "payment-history": "/api/app/profile/payment-history",
  "usage-stats": "/api/app/profile/usage-stats",
  notifications: "/api/app/profile/notifications",
  support: "/api/app/profile/support",
  "tg-bot": "/api/app/profile/tg-bot",
  "edit-work": "/api/app/profile/edit-work",
  "open-payment-sheet": "/api/app/payment/open-sheet",
  "pay-cta": "/api/app/payment/pay-cta",
  "vpn-action": "/api/app/vpn/action",
  "select-server": "/api/app/profile/select-server",
  "open-settings-sheet": "/api/app/settings/open-sheet",
  "push-sheet": "/api/app/settings/push-sheet",
  "switch-toggle": "/api/app/settings/switch-toggle",
  "rotate-toggle": "/api/app/settings/rotate-toggle",
  "radio-switch": "/api/app/settings/radio-switch",
  "checkbox-switch": "/api/app/settings/checkbox-switch",
  "save-sheet-text": "/api/app/settings/save-sheet-text",
  "apply-domain-preset": "/api/app/settings/apply-domain-preset",
  "routing-mode-all-vpn": "/api/app/settings/routing/mode/all-vpn",
  "routing-mode-only-selected": "/api/app/settings/routing/mode/only-selected",
  "routing-mode-all-except-selected": "/api/app/settings/routing/mode/all-except-selected",
  "routing-domains-save": "/api/app/settings/routing/domains/save",
  "routing-domains-apply-preset": "/api/app/settings/routing/domains/apply-preset",
  "service-setting-save": "/api/app/settings/service/setting/save",
  "service-setting-reset": "/api/app/settings/service/setting/reset",
  "service-setting-cancel": "/api/app/settings/service/setting/cancel",
  "service-vpn-dns-save": "/api/app/settings/service/vpn-dns/save",
  "service-vpn-dns-reset": "/api/app/settings/service/vpn-dns/reset",
  "service-vpn-dns-cancel": "/api/app/settings/service/vpn-dns/cancel",
  "service-socks-port-save": "/api/app/settings/service/socks-port/save",
  "service-socks-port-reset": "/api/app/settings/service/socks-port/reset",
  "service-socks-port-cancel": "/api/app/settings/service/socks-port/cancel",
  "service-mtu-save": "/api/app/settings/service/mtu/save",
  "service-mtu-reset": "/api/app/settings/service/mtu/reset",
  "service-mtu-cancel": "/api/app/settings/service/mtu/cancel",
  "service-apps-save": "/api/app/settings/service/apps/save",
  "service-apps-reset": "/api/app/settings/service/apps/reset",
  "service-apps-cancel": "/api/app/settings/service/apps/cancel",
  "service-apps-open-picker": "/api/app/settings/service/apps/open-picker",
  "service-apps-close-picker": "/api/app/settings/service/apps/close-picker",
  "reload-service-logs": "/api/app/settings/reload-service-logs",
  "service-logs": "/api/app/settings/service-logs",
  "settings-snapshot-save": "/api/app/settings/snapshot",
  "close-overlay": "/api/app/settings/close-overlay",
  "close-all": "/api/app/settings/close-all",
  back: "/api/app/settings/back",
});

/**
 * Generic icon map by app/action key.
 */
export const ICON_MAP = Object.freeze({
  windows: "svg-icon svg-icon--brand-windows",
  android: "svg-icon svg-icon--brand-android",
  ios: "svg-icon svg-icon--brand-apple",
  macos: "svg-icon svg-icon--brand-apple",
  linux: "svg-icon svg-icon--brand-ubuntu",
  android_tv: "svg-icon svg-icon--device-tv",
  apple_tv: "svg-icon svg-icon--device-tv",
  device: "svg-icon svg-icon--device-laptop",
  v2raytun: "svg-icon svg-icon--route",
  hiddify: "svg-icon svg-icon--shield-lock",
  happ: "svg-icon svg-icon--route",
  open: "svg-icon svg-icon--player-play",
  copy: "svg-icon svg-icon--copy",
  link: "svg-icon svg-icon--external-link",
  download: "svg-icon svg-icon--download",
});

/**
 * Explicit asset icons for some app ids.
 */
export const APP_ICON_ASSETS = Object.freeze({
  v2raytun: "resources/v2.svg",
  hiddify: "resources/hiddify.svg",
});

/**
 * Connection UI states.
 */
export const CONNECTION_UI_STATE = Object.freeze({
  IDLE: "IDLE",
  CONNECTING: "CONNECTING",
  CONNECTED: "CONNECTED",
  ERROR: "ERROR",
});

/**
 * CSS class map for connection states.
 */
export const CONNECTION_STATE_CLASS = Object.freeze({
  [CONNECTION_UI_STATE.IDLE]: "is-idle",
  [CONNECTION_UI_STATE.CONNECTING]: "is-connecting",
  [CONNECTION_UI_STATE.CONNECTED]: "is-connected",
  [CONNECTION_UI_STATE.ERROR]: "is-error",
});

/**
 * Text copy for connect button title.
 */
export const CONNECTION_COPY = Object.freeze({
  [CONNECTION_UI_STATE.IDLE]: { line1: "ИНТЕРНЕТ", line2: "ДЛЯ ВАС" },
  [CONNECTION_UI_STATE.CONNECTING]: { line1: "СОЗДАЕМ", line2: "ТУННЕЛЬ" },
  [CONNECTION_UI_STATE.CONNECTED]: { line1: "ТУННЕЛЬ", line2: "АКТИВЕН" },
});

/**
 * Avatar generation constants.
 */
export const AVATAR_EMOJIS = Object.freeze([
  "\u{1F98A}", "\u{1F43A}", "\u{1F43C}", "\u{1F42F}", "\u{1F981}", "\u{1F438}",
  "\u{1F419}", "\u{1F989}", "\u{1F435}", "\u{1F428}", "\u{1F427}", "\u{1F433}",
  "\u{1F984}", "\u{1F41D}", "\u{1F98B}", "\u{1F422}", "\u{1F996}", "\u{1F432}",
  "\u{1F34B}", "\u{1F340}", "\u{1F319}", "\u{2B50}", "\u{26A1}", "\u{1F525}",
  "\u{1F9CA}", "\u{1F30A}", "\u{1F33F}", "\u{1F349}", "\u{1F355}", "\u{2615}",
  "\u{1F3A7}", "\u{1F579}\u{FE0F}", "\u{1F4BE}", "\u{1F9E9}", "\u{1F527}", "\u{1F6F0}\u{FE0F}",
]);

/**
 * Avatar gradient palette.
 */
export const AVATAR_PALETTE = Object.freeze([
  "#2C99FF", "#CEFF00", "#8B5CF6", "#FF4D9D", "#00D4FF", "#FFB020",
  "#34D399", "#F97316", "#22C55E", "#A3E635", "#60A5FA", "#F43F5E",
  "#14B8A6", "#E879F9", "#FB7185", "#38BDF8",
]);

export const SYSTEM_LOGIN_RE = /^((vk|tg|site|app|st)_\d+)$/i;
export const HUMAN_LOGIN_RE = /^([a-z]+)_([a-z]+)_(\d{1,4})$/i;
export const LEGACY_SYSTEM_LOGIN_RE = /^z\d+$/i;

export const INSTALL_PROMPT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const INSTALL_PROMPT_DISMISSED_AT_KEY = "znet_install_prompt_dismissed_at";

export const SELECTED_SERVER_STORAGE_KEY = "znet_selected_server";
