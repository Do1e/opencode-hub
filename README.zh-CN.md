# opencode-hub

[English](README.md) | 简体中文

OpenCode 机器的反向隧道中心。每台机器上的 [opencode-hub-plugin](https://github.com/Do1e/opencode-hub-plugin) 主动连到这里，按主机名注册。你在浏览器里打开 `https://<主机名>.opencode.example.com`，看到的就是那台机器自己的 OpenCode Web UI。

```mermaid
flowchart LR
    Client["浏览器 / opencode --server"] -->|HTTPS| Nginx["nginx"]
    Nginx --> Hub["opencode-hub"]
    subgraph A["机器 A"]
        PluginA["插件"] --> LocalA["本机 OpenCode"]
    end
    subgraph B["机器 B"]
        PluginB["插件"] --> LocalB["本机 OpenCode"]
    end
    PluginA -->|出站 WebSocket| Hub
    PluginB -->|出站 WebSocket| Hub
```

- 机器不需要公网域名、开放端口或反向代理，只需要能访问到 hub。
- hub 负责认证、登记机器、转发请求，Web UI 完全来自各机器的 OpenCode。

## 部署

需要两条 DNS 记录指向 hub：`opencode.example.com` 和 `*.opencode.example.com`。HTTPS 由 nginx 终结，需要泛域名证书（Let's Encrypt 的泛域名证书只能用 DNS-01 验证）。

### 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `HUB_TOKEN` | 是 | 机器注册用的共享令牌。每台机器的插件都要配置同一个值 |
| `HUB_PASSWORD` | 是 | 你访问 hub 的密码。用户名任意，OpenCode 客户端固定使用 `opencode` |
| `HUB_DOMAIN` | 是 | 根域名，例如 `opencode.example.com`。机器地址是 `<主机名>.<HUB_DOMAIN>` |
| `PORT` | 否 | 监听端口，默认 `8080` |
| `HUB_BIND` | 否 | 监听地址，默认 `127.0.0.1`。Docker 镜像里是 `0.0.0.0` |
| `HUB_PASSTHROUGH` | 否 | 设为 `1` 开启透传模式，让官方 APP 可以连接。默认关闭。见下文 |

### Docker

从 Docker Hub 拉取镜像运行（支持 `linux/amd64`、`linux/arm64`，也可将 `latest` 替换为具体版本标签，如 `0.1.0`）：

```bash
docker pull do1e/opencode-hub:latest
docker run -d --name opencode-hub --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -e HUB_TOKEN=... -e HUB_PASSWORD=... -e HUB_DOMAIN=opencode.example.com \
  do1e/opencode-hub:latest
```

如需本地构建，先执行 `docker build -t opencode-hub .`，再将上方命令中的镜像名替换为 `opencode-hub`。

### nginx

见 [`examples/nginx.conf`](examples/nginx.conf)。三处配置不能省：

- `proxy_set_header Host $host`：hub 按 Host 的子域名选机器。
- `Upgrade` 和 `Connection` 头：终端使用 WebSocket。
- `proxy_buffering off` 和长超时：事件流是长连接。

## 使用

- **浏览器**：打开 `https://opencode.example.com`，在登录页输入 `HUB_PASSWORD`，进入在线机器列表（每 5 秒自动刷新），点卡片直接打开该机器的 OpenCode Web UI。登录状态通过覆盖整个域名的 cookie 保存，切换机器不需要再输入密码，也可随时点击右上角退出登录。
- **终端 TUI**：`OPENCODE_PASSWORD=<HUB_PASSWORD> opencode --server https://<主机名>.opencode.example.com`
- **API**：`curl -u opencode:<HUB_PASSWORD> https://<主机名>.opencode.example.com/api/info`
- 机器列表的 JSON 在 `https://opencode.example.com/_machines`。

## 官方 APP

APP 的连接方式是：兑换配对链接，拿到一个会话 token，之后把 token 当作密码使用。它不知道 `HUB_PASSWORD`，所以需要开启透传模式。

1. 在 hub 上设置 `HUB_PASSTHROUGH=1`。
2. 在要连接的机器上运行：

   ```bash
   opencode pair --url https://<主机名>.opencode.example.com
   ```

3. 在 APP 里扫描二维码，或粘贴链接。每台机器单独添加一次。

透传规则：

- 带有 `HUB_PASSWORD` 的请求（浏览器页面仅认登录 cookie，API/TUI 等非 HTML 请求认 cookie 或 Basic 认证）：行为不变，hub 去掉这些凭据，插件注入本机密码。
- 其他请求：hub 原样转发，包括 `Authorization` 头。由机器自己的 OpenCode 决定放行还是返回 `401`。
- 机器列表页 `/` 和 `/_machines` 始终需要 `HUB_PASSWORD`。

各使用方式所用凭据对照：

| 使用方式 | 未开启透传（默认） | 开启透传（`HUB_PASSTHROUGH=1`） |
|---|---|---|
| 浏览器访问根域名 `/` | `HUB_PASSWORD`（hub 登录页） | `HUB_PASSWORD`（hub 登录页） |
| 浏览器访问机器子域名（已在根域名登录） | 免输密码（插件自动注入本机密码） | 免输密码（插件自动注入本机密码） |
| 浏览器直接打开机器子域名（未登录 hub） | 自动跳转到 hub 登录页，输入 `HUB_PASSWORD` | 进入机器自己的登录界面，使用机器密码 |
| 官方 APP（`opencode pair` 配对） | 不支持 | 机器签发的会话 token |
| TUI / API / 客户端手动填密码连子域名 | `HUB_PASSWORD` | `HUB_PASSWORD` 或机器密码均可 |

开启透传的代价：

- hub 不再是唯一的门。机器自己的 OpenCode 密码直接暴露在公网，和直接用域名暴露 `opencode serve` 的做法相同。请使用强密码。OpenCode 后台服务自动生成的密码是随机长串。
- 任何人都可以通过请求某个子域名，判断同名机器是否在线。
- 浏览器直接打开子域名、又没有登录过 hub 时，会看到机器自己的登录界面，而不是跳转到 hub 登录页。若想使用 `HUB_PASSWORD`，请先在根域名登录。

## 隧道协议

插件连接 `/_tunnel`，所有帧都是 JSON 文本帧。

| 方向 | 帧 | 说明 |
|---|---|---|
| 机器 → hub | `hello {v:1, name, token, passthrough?}` | 连接后 5 秒内必须发送，否则被关闭。`passthrough: true` 表示插件理解 `inject` |
| hub → 机器 | `ready` | 注册成功 |
| 机器 → hub | `ping` | 每 20 秒一次，hub 回 `pong` |
| hub → 机器 | `req {id, method, path, headers, body?, inject?}` | `body` 为 base64。`inject` 为 `false` 时插件不得注入本机密码，缺省按 `true` 处理 |
| 机器 → hub | `res {id, status, headers}`、`chunk {id, data}`、`end {id}`、`err {id, message}` | `data` 为 base64 |
| hub → 机器 | `abort {id}` | 客户端取消请求 |
| hub → 机器 | `ws-open {id, path, protocols, inject?}` | 浏览器打开 WebSocket。`inject` 含义同 `req` |
| 双向 | `ws-data {id, bin, data}` | `bin` 为 true 时 `data` 是 base64 |
| 双向 | `ws-close {id, code, reason}` | |

关闭码：`4000` 被同名机器顶替，`4001` 没有发送 hello，`4002` 帧格式错误，`4003` 令牌或名字不合法，`4004` 协议版本不匹配。
