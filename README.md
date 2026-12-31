# Katabump Server Auto-Renewal Tool

[English Version](README_EN.md) | [中文说明](README.md)

这是一个用于 **KataBump 服务器自动续期检查 / 自动续期执行** 的 GitHub Actions 自动化项目。

项目会在定时任务中登录 KataBump，进入服务器详情页，尝试执行 Renew，并保存运行截图。它适合用于自己的 KataBump 账号和服务器，减少忘记续期导致实例过期的风险。

> 使用前请确保你有权操作对应 KataBump 账号，并遵守 KataBump、GitHub Actions、代理服务商的使用规则。若平台要求人工验证或人工确认，请以平台要求为准。

---

## ✅ 当前状态

当前版本已经支持：

- GitHub Actions 云端定时运行（每天 00:00 UTC）
- Node.js 24 运行环境
- 多账号批量处理，`USERS_JSON` Secret 配置账号
- 可选 Telegram 通知
- 自动上传运行截图 Artifacts
- 机场订阅链接自动转换为本地 sing-box 代理（`PROXY_SUB_URL`），**当前 workflow 只用订阅代理**
- Webshare 代理拉取步骤已暂时去掉（`WEBSHARE_PROXY_LIST_URL` 的说明保留在下面）
- **代理轮换**：所有可用代理洗牌后逐条尝试，而不是只抽一条
- 代理冷却持久化（Actions 缓存）：登录验证码类失败冷却 10 分钟，网络类失败冷却 26 小时
- 代理出口预检（HTTP 200 / 407 / 5xx / transport）
- 登录 Turnstile：先等 10 秒自动 token；拿不到就点一次 checkbox，仍失败（例如 600010）就**立刻结束本会话、换下一条代理**
- 识别 KataBump “还没到续期时间”的状态（`not_ready`）
- 到续期窗口后继续由 Cron 自动重试
- 所有代理都失败且都是「可换代理」类失败时，**直连再试一次**

---

## 🚀 GitHub Actions 云端运行（推荐）

这是最省心的方式。配置一次后，GitHub Actions 会每天自动运行。

### 1. Fork 仓库

先 Fork 本仓库到你自己的 GitHub 账号，然后在 **Actions** 页面启用 `Katabump Auto Renew` workflow。

### 2. 配置 GitHub Secrets

进入你的仓库：

```text
Settings → Secrets and variables → Actions → New repository secret
```

至少需要添加下面这个 Secret：

### `USERS_JSON` 必填

格式必须是 JSON 数组，建议压缩成一行：

```json
[{"username":"your_email@example.com","password":"your_password"}]
```

多账号示例：

```json
[{"username":"account1@example.com","password":"password1"},{"username":"account2@example.com","password":"password2"}]
```

---

## 🌐 代理配置（订阅代理）

KataBump 登录页有 Cloudflare Turnstile，GitHub Actions 的默认出口 IP 经常被判定为机器人（`600010`）。**目前 workflow 只使用 `PROXY_SUB_URL` 的订阅代理**（Webshare 的下载步骤已暂时去掉）；下面「来源 A」的说明保留，方便以后恢复。

### 来源 A：`WEBSHARE_PROXY_LIST_URL`（可选）

地址：https://www.webshare.io/?referral_code=sfojw2m7nss0

这个值填写 Webshare 的代理列表下载链接。

Webshare 下载出来的代理列表格式一般是：

```text
IP:PORT:USERNAME:PASSWORD
```

例如：

```text
31.59.20.176:6754:username:password
```

代理输入格式已冻结为以下三种之一：

```text
HOST:PORT
HOST:PORT:USERNAME:PASSWORD
http://USERNAME:PASSWORD@HOST:PORT
```

其中 `PORT` 必须是 1 到 65535 的十进制端口。HTTP URL 中的用户名和密码按 URL 编码填写；不带 `http://` 的行只按 Webshare 格式解释，不会猜测为其他语法。路径、查询参数、片段、多余字段以及包含空白、`@` 或反斜杠的主机会被拒绝。

> 注意：`WEBSHARE_PROXY_LIST_URL` 里包含下载 token，不要写进代码，不要公开贴到 README、Issue 或日志里，只放到 GitHub Secrets。

### 来源 B：`PROXY_SUB_URL`（可选，推荐；本仓库当前用的就是它）

填一个 base64 编码的 v2rayN 风格订阅链接（每行是 `ss://` / `vless://` / `vmess://`）。

workflow 会在「Run proxy runner」之前自动执行：

```text
下载 sing-box（固定版本 1.14.12，linux-amd64）
↓
node tools/sub_to_singbox.js：
  拉取 PROXY_SUB_URL → base64 解码 → 解析 ss / vless / vmess 节点
  → 抽取 66 个（订阅里的全部节点）→ 生成 singbox-config.json
  → 每个节点一个 mixed 本地入站：127.0.0.1:11001 … 127.0.0.1:11066
  → 生成 singbox-proxies.txt（66 行 127.0.0.1:PORT）
↓
sing-box check 校验配置
↓
后台启动 sing-box run -c singbox-config.json
↓
把 singbox-proxies.txt 写成 proxies.txt
↓
交给 proxy_runner.js 轮换
```

`proxies.txt` 共 66 条有效代理（全部来自订阅）。

可调参数（写在 workflow 该步骤的 `env` 里）：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `SINGBOX_NODE_LIMIT` | workflow 中设为 `66`（脚本默认 24） | 每次从订阅里抽多少个节点做本地端口；66 = 全部节点 |
| `SINGBOX_BASE_PORT` | `11001` | 本地端口起始值，节点 i 用 `起始值 + i` |

说明：

- 节点按 server:port 固定排序，本地端口与节点一一对应（`proxy-cooldown.json` 按 `127.0.0.1:PORT` 记录的冷却跨运行仍指向同一个节点）；`proxy_runner` 仍会在候选队列里打乱尝试顺序。
- 订阅里的节点如果失效/超时，只会影响那一条代理：预检失败会记为 `proxy_retry` 进入冷却，其余代理继续。
- 如果 `PROXY_SUB_URL` 为空，这一步会跳过；此时 `proxies.txt` 不存在，`proxy_runner` 会直连运行。
- 如果订阅链接失效导致解析出 0 个节点，`sub_to_singbox.js` 会报错、该步骤失败（日志里看 `[sub_to_singbox]`）。
- 额外手动指定的节点：设置 Secret `EXTRA_PROXY_LINKS`（一行一条 `ss://` / `vless://` / `vmess://` 链接），会追加进候选池并排在最前面（优先分配端口，不受 `SINGBOX_NODE_LIMIT` 截断影响）。

---

## 🍪 已登录 Cookie（可选，推荐）

如果你能在本地浏览器登录 dashboard.katabump.com，可以把登录后的 cookie 导出成 JSON 放进 Secret `KATABUMP_COOKIES`，直接跳过登录页和 Turnstile：

```json
[{"name":"kata_t","value":"...","domain":".dashboard.katabump.com","path":"/","secure":false,"httpOnly":false,"expirationDate":1814085636.5,"sameSite":"unspecified"},
 {"name":"katabump_s","value":"...","domain":".dashboard.katabump.com","path":"/","secure":true,"httpOnly":true,"expirationDate":1799477041.9,"sameSite":"lax"}]
```

（扩展导出的整份 JSON 也行，脚本会取里面的 `cookies` 数组。）

配置后每次运行：

- 注入 cookie，直接打开 `/dashboard`，跳过登录页和 Turnstile；
- 浏览器用抓 cookie 时的身份（macOS Chrome 159 UA + `zh-CN`），并关闭 stealth 插件的 UA 覆盖——UA / 语言对不上时服务端会踢掉会话、跳回 `/auth/login`；
- cookie 登录成功后会 POST `/api-client/set-lang` 把站点界面切回英文（zh-CN 下按钮是「续期」，选择器匹配不上）；
- cookie 失效（被重定向到登录页）时会自动退回原来的 Turnstile 登录流程；
- 每次运行发给 Telegram 的最终通知里会附加一行 cookie 有效期：剩不到 48 小时是 ⚠️ 提醒、已过期是 ❌，需要重新导出并更新 Secret。

没有配置 `KATABUMP_COOKIES` 时，行为和以前完全一样（登录页 + Turnstile）。

---

## 📬 Telegram 通知（可选）

如果希望续期成功、暂未到续期时间、登录失败等状态推送到 Telegram，可以添加：

### `TG_BOT_TOKEN`

从 Telegram 的 `@BotFather` 获取。

### `TG_CHAT_ID`

你的 Telegram 用户 ID 或群组 ID。

如果不配置，脚本会跳过 Telegram 通知，但 Actions 日志和截图仍然会保留。

---

## ⏰ 运行时间

当前 workflow 默认每天运行两次（多给 Turnstile 几次机会）：

```yaml
- cron: '0 0 * * *'
- cron: '0 10 * * *'
```

对应时间：

```text
UTC 00:00 / 10:00
北京时间 08:00 / 18:00
```

你也可以进入 GitHub 仓库的 **Actions** 页面，手动点击：

```text
Run workflow
```

立即测试一次。

> 注意：GitHub 在仓库 60 天没有任何活动时会自动把 scheduled workflow 停用（显示 Disabled），
> 需要在 Actions 页面重新 Enable，或者手动 Run workflow 一次。

---

## 🧪 如何判断运行成功

进入 GitHub Actions 的运行日志，重点看这几段：

### 1. 代理准备

```text
[sub_to_singbox] subscription links: 66
[sub_to_singbox] parsable nodes: 66
[sub_to_singbox] wrote singbox-config.json with 66 nodes, ports 11001..11066
[sub_to_singbox] wrote singbox-proxies.txt (66 proxy lines)
...
[proxy-runner] proxies.txt 共 66 条有效代理
[proxy-runner] 已清理 5 条过期冷却
[proxy-runner] 有效代理 66 条，冷却后候选 66 条，本轮最多检查 66 条
```

### 2. 代理轮换

```text
[proxy-runner] ===== 代理尝试 1/66 =====
[proxy-runner] 设置 HTTP_PROXY=127.0.0.1:11018
...
[登录阶段] 检测到 Turnstile 错误码 600010，立即结束等待
[登录阶段] click sent → state=turnstile_adapter_error (sawProgress=false) → 结束本会话，换下一条代理
[proxy-runner] 代理 127.0.0.1:11018 冷却至 2026-12-30T10:55:42.000Z，原因: login_captcha_from_action_renew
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

一次运行的成功标准是最后一行 `用户处理完成 | 状态: success`（或 `not_ready`），并且 job 显示绿色。

### 3. 退出码与代理处理

`action_renew.js` 的退出码由 `proxy_runner.js` 解读：

| 退出码 | 含义 | proxy_runner 的处理 |
|---|---|---|
| `0` | success 续期成功 | 结束，成功 |
| `3` | not_ready 还没到续期时间 | 归一为成功结束 |
| `4` | already_renewed 已是最新 | 归一为成功结束 |
| `42` | PROXY_RETRY：登录 Turnstile 失败（`login_captcha_required`）或代理预检网络失败（`proxy_retry`） | 该代理冷却，换下一条 |
| `43` | RENEW_CAPTCHA_FAILED：续期弹窗 ALTCHA 失败 | 同一条代理重试 1 次，仍失败换下一条 |
| `5` | LOGIN_FAILED：账号/密码错误等 | 不重试，结束 |
| `1` | FATAL：其他错误 | 不换代理，结束 |
| `6` | NO_PROXY_AVAILABLE：所有代理都在冷却中 / 无有效代理 | 结束 |

代理冷却时间：

```text
登录验证码类失败（login_captcha_required）：CAPTCHA_COOLDOWN_MINUTES，默认 10 分钟
网络类失败（proxy_retry）：PROXY_COOLDOWN_HOURS，默认 26 小时（当前 workflow 在 Run proxy runner 步骤里设为 3 小时，避免误伤当天下一次定时运行）
```

冷却记录保存在 `proxy-cooldown.json`，通过 Actions 缓存跨运行保留；过期的记录会在下次运行时自动清理。

所有代理都失败、且失败类型都属于上表可换代理的两类（42 的两种）时，会**直连再试一次**（不走代理）。

### 4. 预检分类

```text
[代理] 检测到配置: 服务器=http://HOST:PORT, 认证=是
[代理] 正在验证代理连接...
[代理] 目标页面响应：HTTP 200，分类=target_reachable
```

预检分类包括 `target_reachable`、`target_server_error`、`proxy_auth_failed`、`upstream_gateway_error` 和 `transport_error`。只有代理认证、网关或传输错误会触发“代理问题”判定；普通目标服务器 5xx 不会被错误归因于代理。

### 5. 多账号、超时和 Telegram

单个无效账号会记为登录失败并发送账号级通知，但不会阻断后续正常账号。根 JSON 错误、根结构错误或空账号数组才会使整轮 FATAL。

```text
[proxy-runner] 启动 action_renew.js，超时=25 分钟，SIGTERM 宽限=12 秒...
```

子进程默认超时为 25 分钟，也可以通过 `ACTION_TIMEOUT_MINUTES` 调整（必须小于 30 分钟）。超时先向整个 Linux 子进程组发送 SIGTERM，等待 12 秒让业务执行清理逻辑，仍未退出时才发送 SIGKILL。配置 Telegram 后，每个账号的最终状态通知都会附带账号最终截图；图片上传失败只记录日志，不影响续期结果。

---

## ⏳ “还没到续期时间”不是失败

如果日志出现：

```text
You can't renew your server yet. You will be able to as of 30 June
用户处理完成 | 状态: not_ready
```

这表示脚本已经成功登录、进入服务器页面并提交 Renew 请求，但 KataBump 后端判断当前还没到允许续期的时间窗口。

这种情况不是脚本失败。等待下一次 Cron 自动运行即可。

> KataBump 免费机：每 4 天续期一次，只能在到期前 2 天内续期；过期 1 天后服务器和文件永久删除。

到可续期日期后，正常续期成功时通常会看到类似：

```text
Expiry 续期前 Expiry: 2026-12-30
[Expiry] 续期后 Expiry: 2027-01-03
   >> ✅ Expiry changed: 2026-12-30 -> 2027-01-03
用户处理完成 | 状态: success
```

---

## 📸 截图与调试文件

每次运行都会上传截图 Artifact。

在 Actions 运行详情页底部可以看到：

```text
Artifacts → screenshots
```

里面可能包含：

```text
username.png
not_ready_after_x.png
not_ready_after_x.html
captcha_required_x.png
modal_unknown_state_x.png
login_turnstile_adapter_error_username.png / .html
login_turnstile_token_missing_username.png / .html
renew_success_x.png
error_x.png
```

这些文件用于排查登录、Turnstile、续期窗口、页面状态变化等问题。

---

## 🐧 GitHub Actions Linux 运行环境

Workflow 是本项目唯一支持的运行方式：Ubuntu、Node.js 24、Xvfb，以及由 Playwright 依赖步骤准备的 Chrome。Workflow 会执行 `npm ci`，启动订阅代理（sing-box 本地端口），通过代理预检目标登录地址，使用 Playwright 原生代理配置启动浏览器，按顺序处理账号并上传截图 Artifact。job 总超时 40 分钟。

---

## 🗂️ 项目结构

```text
.
├── action_renew.js                  # GitHub Actions 环境使用的续期脚本
├── proxy_runner.js                   # 代理轮换、冷却、超时和退出码控制器
├── tools/
│   └── sub_to_singbox.js             # 订阅链接 → sing-box 多节点配置 + 本地端口列表
├── package.json
├── README.md                        # 中文说明
├── README_EN.md                     # 英文说明
└── .github/workflows/renew.yml      # GitHub Actions 定时任务
```

---

## 🔐 安全注意事项

请不要提交或公开以下内容：

```text
USERS_JSON
KataBump 邮箱密码
KATABUMP_COOKIES（登录 cookie）
PROXY_SUB_URL（机场订阅链接）
WEBSHARE_PROXY_LIST_URL
HTTP_PROXY 完整链接
代理用户名和密码
TG_BOT_TOKEN
TG_CHAT_ID
```

以上内容全部放在 GitHub Secrets 中，不要写进代码、Issue 或 README。

---

## 🧯 常见问题

### 1. Webshare 代理

当前 workflow 已去掉 Webshare 拉取步骤，只用 `PROXY_SUB_URL` 的订阅代理。`WEBSHARE_PROXY_LIST_URL` 的配置说明保留在上面，以后要恢复时把 workflow 里的 `Download proxy list` 步骤加回来即可。

### 2. `PROXY_SUB_URL is empty, skipping subscription proxies.`

说明没有配置订阅链接，这一步跳过（当前 workflow 没有其它代理来源，会走直连）。

### 3. `Proxy line format invalid`

说明下载到的代理列表不是：

```text
IP:PORT:USERNAME:PASSWORD
```

该提示只会在使用 Webshare 列表时出现；订阅节点走的是本地 `127.0.0.1:PORT` 行，不受此限。

### 4. `用户处理完成 | 状态: not_ready`

说明还没到 KataBump 允许续期的时间。不是失败，等下一次 Cron 即可。

### 5. `登录失败`

检查：

```text
USERS_JSON 是否是合法 JSON
邮箱是否正确
密码是否正确
账号是否需要人工登录确认
```

### 6. `target_server_error`

HTTP 500、501、505 等普通目标服务器错误说明请求已经到达目标服务，不会因此冷却代理。HTTP 407 表示代理认证失败；502、503、504 表示上游网关错误；网络超时、DNS 失败和连接重置会归类为 `transport_error`。

### 7. 日志里大量 `Turnstile 错误码 600010`

Cloudflare 判定当前出口/会话为机器人。现在每条新代理都是全新的 Chrome 会话，第一次拿不到 token 就立刻放弃该代理，由 `proxy_runner` 换下一条；只有「widget 未就绪」这类前置状态才会在同一会话里重试（最多 5 次）。这就是为什么要用 `PROXY_SUB_URL` 提供多个不同出口的节点。

### 8. `[sub_to_singbox] ...` 报错

- 订阅链接过期/被重置：重新生成订阅链接，更新 `PROXY_SUB_URL` Secret。
- 订阅格式不是 base64 的 v2rayN 格式（`ss://` / `vless://` / `vmess://`）：本项目只解析这三种。
- 单节点失效不影响整个运行：只会让那一条本地端口预检失败后被冷却。

### 9. Actions 有 Node 20 弃用提示

当前 workflow 已使用：

```yaml
node-version: '24'
```

如果你的 fork 里仍然看到 Node 20，请检查 `.github/workflows/renew.yml` 是否已经同步更新。
