# Katabump Server Auto-Renewal Tool

[English Version](README_EN.md) | [中文说明](README.md)

This project is a GitHub Actions automation script for renewing KataBump servers with Playwright. It logs in, opens the server detail page, attempts Renew, and saves screenshots for every run.

It is designed for **GitHub Actions on Ubuntu/Linux**.

> Make sure you are allowed to operate the KataBump account and follow KataBump, GitHub Actions and proxy provider rules. If the site asks for manual verification, respect that.

## ✨ Features

- **Twice-daily schedule** on GitHub Actions (00:00 and 10:00 UTC) + manual `workflow_dispatch`.
- **Multi-account** via the `USERS_JSON` secret.
- **Subscription proxies only (for now)**: a v2rayN-style base64 subscription (`ss://` / `vless://` / `vmess://`) from `PROXY_SUB_URL`, converted by `tools/sub_to_singbox.js` into a sing-box config with one local mixed inbound per node (`127.0.0.1:11001 … 11066`, all nodes in the subscription per run). The Webshare download step has been temporarily removed from the workflow.
- **Proxy rotation**: all non-cooling proxies are shuffled and tried one by one; every proxy attempt is a fresh Chrome session.
- **Cooldowns persisted in Actions cache** (`proxy-cooldown.json`):
  - login captcha failures: 10 minutes (`CAPTCHA_COOLDOWN_MINUTES`)
  - proxy network failures: 26 hours (`PROXY_COOLDOWN_HOURS`); the workflow sets `PROXY_COOLDOWN_HOURS: '3'` in the Run proxy runner step
- **Turnstile handling**: wait 10 s for an auto token; if none, click the checkbox once. If that click does not produce a token (e.g. error `600010`), the session is abandoned immediately and the next proxy is tried.
- **Direct fallback**: if every proxy fails with a rotation-type failure (network or login captcha), one direct (no proxy) attempt is made at the end.
- **Explicit outcomes**: `success`, `not_ready`, `already_renewed`, `login_failed`, `captcha_required`, `proxy_retry`, `error`.
- Screenshots are uploaded as the `screenshots` artifact; optional Telegram notifications.

---

## 🚀 GitHub Actions Cloud Run (Recommended)

1. **Fork this repository** to your GitHub account and enable the `Katabump Auto Renew` workflow on the **Actions** tab.
2. Go to **Settings → Secrets and variables → Actions → New repository secret**.
3. Add the required secret `USERS_JSON`:
   ```json
   [{"username":"your_email@example.com","password":"your_password"}]
   ```
   Multiple accounts are a JSON array of the same objects.
4. **(Recommended) Proxy secrets**

   ### `WEBSHARE_PROXY_LIST_URL` (not used by the current workflow)
   The Webshare download step has been temporarily removed; the workflow uses only subscription nodes now. Kept here in case it is restored.
   The Webshare proxy list download URL. Its list lines are normally:
   ```text
   IP:PORT:USERNAME:PASSWORD
   ```
   Accepted proxy line formats:
   ```text
   HOST:PORT
   HOST:PORT:USERNAME:PASSWORD
   http://USERNAME:PASSWORD@HOST:PORT
   ```
   Ports must be decimal 1–65535. Lines without `http://` are parsed only as the Webshare format. Paths, query strings, fragments, extra fields and unsafe host characters are rejected.

   ### `PROXY_SUB_URL` (optional, recommended)
   A base64 v2rayN-style subscription link (one `ss://` / `vless://` / `vmess://` URI per line). On every run the workflow:
   1. downloads sing-box 1.14.12 (linux-amd64, glibc) from the SagerNet GitHub release;
   2. runs `node tools/sub_to_singbox.js`: fetches the subscription, parses the nodes, takes up to `SINGBOX_NODE_LIMIT` nodes (the workflow sets **66**, i.e. all parsed nodes; the script default is 24), writes `singbox-config.json` (one mixed inbound `127.0.0.1:11001+i` per node, routed to that node) and `singbox-proxies.txt` (`127.0.0.1:PORT` lines);
   3. `sing-box check -c singbox-config.json`, starts `sing-box run` in the background;
   4. writes `singbox-proxies.txt` to `proxies.txt` (subscription nodes only), so `proxy_runner.js` rotates through the 66 subscription nodes in one shuffled pool.

   Optional env knobs for that step: `SINGBOX_NODE_LIMIT` (workflow sets 66; script default 24), `SINGBOX_BASE_PORT` (default 11001).
   Extra manual nodes: set the `EXTRA_PROXY_LINKS` secret (one `ss://` / `vless://` / `vmess://` URI per line); they are added to the node list first so they survive the `SINGBOX_NODE_LIMIT` cut.
   If `PROXY_SUB_URL` is empty the step is skipped; without proxies.txt the runner goes direct. A broken subscription makes the step fail (see `[sub_to_singbox]` in the log).

5. **(Optional) Telegram**: `TG_BOT_TOKEN` (from @BotFather) and `TG_CHAT_ID`.

> Never commit or paste `USERS_JSON`, `PROXY_SUB_URL`, `WEBSHARE_PROXY_LIST_URL`, proxy credentials or Telegram tokens into the repo/README/issues — keep them in GitHub Secrets.

---

## 🍪 Logged-in cookie (optional, recommended)

You can export the cookies of a logged-in dashboard.katabump.com session as JSON and store them in the `KATABUMP_COOKIES` secret (a flat array, or the whole extension export containing a `cookies` array). When set, the run:

- injects the cookies and opens `/dashboard` directly, skipping the login page and Turnstile;
- uses the same browser identity as the capture (macOS Chrome 159 UA + `zh-CN`) and disables the stealth plugin's UA override (otherwise the server drops the session and redirects to `/auth/login`);
- POSTs `/api-client/set-lang` to switch the site UI back to English;
- falls back to the normal Turnstile login flow if the cookie is rejected (redirected to `/auth/login`);
- appends a cookie-expiry line to the Telegram final notification (⚠️ when < 48 h left, ❌ when expired).

Without `KATABUMP_COOKIES` the behaviour is unchanged (login page + Turnstile).

---

## 🧪 Reading a run

Proxy preparation:

```text
[sub_to_singbox] subscription links: 66
[sub_to_singbox] wrote singbox-config.json with 66 nodes, ports 11001..11066
...
[proxy-runner] proxies.txt 共 66 条有效代理
[proxy-runner] 有效代理 66 条，冷却后候选 66 条，本轮最多检查 66 条
```

Rotation:

```text
[proxy-runner] ===== 代理尝试 1/66 =====
[proxy-runner] 设置 HTTP_PROXY=127.0.0.1:11018
...
[登录阶段] 检测到 Turnstile 错误码 600010，立即结束等待
[登录阶段] click sent → state=turnstile_adapter_error (sawProgress=false) → 结束本会话，换下一条代理
[proxy-runner] 代理 127.0.0.1:11018 冷却至 ...，原因: login_captcha_from_action_renew
[proxy-runner] 选择下一个代理

[proxy-runner] ===== 代理尝试 6/66 =====
[proxy-runner] 设置 HTTP_PROXY=127.0.0.1:11015
...
[登录阶段] state=turnstile_token_ready，token length=773
[登录] 已点击 See 按钮，当前 URL: https://dashboard.katabump.com/servers/edit?id=...
[Expiry] 续期前 Expiry: 2026-12-30
[Expiry] 续期后 Expiry: 2027-01-03
   >> ✅ Expiry changed: 2026-12-30 -> 2027-01-03
用户处理完成 | 状态: success
```

Exit codes returned by `action_renew.js` and what `proxy_runner.js` does with them:

| Code | Meaning | Runner action |
|---|---|---|
| `0` | success | finish, success |
| `3` | not_ready (renew window not open yet) | normalized to success |
| `4` | already_renewed | normalized to success |
| `42` | PROXY_RETRY: login Turnstile failed (`login_captcha_required`) or proxy preflight network failure (`proxy_retry`) | cool this proxy down, try next |
| `43` | RENEW_CAPTCHA_FAILED (renew modal ALTCHA) | retry same proxy once, then next |
| `5` | LOGIN_FAILED (bad credentials etc.) | stop |
| `1` | FATAL (other error) | stop, no proxy switch |
| `6` | NO_PROXY_AVAILABLE (all cooling / no valid proxy) | stop |

Preflight categories: `target_reachable`, `target_server_error`, `proxy_auth_failed`, `upstream_gateway_error`, `transport_error` — only the last three (auth/gateway/transport) count as proxy failures.

Other runtime details:

- Child-process timeout defaults to 25 minutes (`ACTION_TIMEOUT_MINUTES`, must be < 30). On timeout the whole process group gets SIGTERM, 12 s grace, then SIGKILL.
- One invalid account is recorded as a login failure without blocking later accounts; only a broken root JSON / empty array is FATAL.
- Workflow job timeout is 40 minutes.
- GitHub disables scheduled workflows after 60 days of repository inactivity — re-enable it on the Actions tab if it shows Disabled.

---

## ⏳ `not_ready` is not a failure

```text
You can't renew your server yet. You will be able to as of 30 June
用户处理完成 | 状态: not_ready
```

The script logged in, opened the server page and submitted Renew; KataBump simply says the window is not open yet. Wait for the next cron run.

> KataBump free servers renew every 4 days and can only be renewed within the 2 days before expiry; 1 day after expiry the server and files are permanently deleted.

---

## 📸 Screenshots

Every run uploads the `screenshots` artifact (run page → Artifacts). Possible files: `username.png`, `not_ready_after_x.png/.html`, `captcha_required_x.png`, `login_turnstile_adapter_error_username.png/.html`, `login_turnstile_token_missing_username.png/.html`, `renew_success_x.png`, `error_x.png`.

---

## 🗂️ Project Structure

```text
.
├── action_renew.js                  # renewal script run inside each proxy attempt
├── proxy_runner.js                   # proxy rotation, cooldown, timeouts, exit-code controller
├── tools/
│   └── sub_to_singbox.js             # subscription → sing-box multi-node config + local proxy list
├── package.json
├── README.md                        # Chinese
├── README_EN.md                     # English (this file)
└── .github/workflows/renew.yml      # GitHub Actions workflow (daily cron + workflow_dispatch)
```

---

## 🧯 FAQ

1. **Webshare** — the Webshare download step has been removed from the workflow; only `PROXY_SUB_URL` subscription nodes are used now. (`WEBSHARE_PROXY_LIST_URL` docs above are kept for restoring it later.)
2. **`PROXY_SUB_URL is empty, skipping subscription proxies.`** — the sing-box step is skipped; without proxies.txt the run goes direct.
3. **`Proxy line format invalid`** — the Webshare list is not `IP:PORT:USERNAME:PASSWORD`; check the download-URL format. Subscription nodes are local `127.0.0.1:PORT` lines and are unaffected.
4. **Lots of `Turnstile 错误码 600010`** — Cloudflare treats that exit/session as a bot. Every new proxy is a fresh Chrome session; the first failed token attempt ends the session and the runner moves to the next proxy. That is why `PROXY_SUB_URL` with many different exit IPs is recommended.
5. **`[sub_to_singbox] ...` errors** — subscription expired/reset (renew it and update the `PROXY_SUB_URL` secret), or the subscription is not base64 v2rayN format (`ss://` / `vless://` / `vmess://`). A single dead node only makes that one local port fail preflight.
6. **`target_server_error`** — HTTP 500/501/505 from the target itself: not blamed on the proxy. 407 = proxy auth failed; 502/503/504 = upstream gateway; timeouts/DNS/conn-reset = `transport_error`.
7. **`PROXY_SUB_URL` / `WEBSHARE_PROXY_LIST_URL` are secrets** — do not put them in the repo.
