# opencode-hub

English | [简体中文](README.zh-CN.md)

Reverse-tunnel hub for OpenCode machines. The [opencode-hub-plugin](https://github.com/Do1e/opencode-hub-plugin) on each machine dials in and registers by hostname. Opening `https://<hostname>.opencode.example.com` in your browser shows that machine's own OpenCode Web UI.

```mermaid
flowchart LR
    Client["Browser / opencode --server"] -->|HTTPS| Nginx["nginx"]
    Nginx --> Hub["opencode-hub"]
    subgraph A["Machine A"]
        PluginA["Plugin"] --> LocalA["Local OpenCode"]
    end
    subgraph B["Machine B"]
        PluginB["Plugin"] --> LocalB["Local OpenCode"]
    end
    PluginA -->|Outbound WebSocket| Hub
    PluginB -->|Outbound WebSocket| Hub
```

- Machines need no public domain, open ports, or reverse proxy — only outbound access to the hub.
- The hub handles authentication, machine registration, and request forwarding; the Web UI is served entirely by each machine's OpenCode instance.

## Deployment

You need two DNS records pointing to the hub: `opencode.example.com` and `*.opencode.example.com`. HTTPS is terminated by nginx and requires a wildcard certificate (Let's Encrypt wildcard certificates require DNS-01 validation).

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `HUB_TOKEN` | Yes | Shared token for machine registration. Every machine's plugin must use the same value |
| `HUB_PASSWORD` | Yes | Password to access the hub. Any username is accepted; the OpenCode client always uses `opencode` |
| `HUB_DOMAIN` | Yes | Root domain, e.g. `opencode.example.com`. Machine URLs are `<hostname>.<HUB_DOMAIN>` |
| `PORT` | No | Listening port, defaults to `8080` |
| `HUB_BIND` | No | Bind address, defaults to `127.0.0.1` (`0.0.0.0` in the Docker image) |
| `HUB_PASSTHROUGH` | No | Set to `1` to enable passthrough mode so the official app can connect. Disabled by default. See below |

### Docker

Pull and run the image from Docker Hub (supports `linux/amd64` and `linux/arm64`; replace `latest` with a specific version tag such as `0.1.0` if needed):

```bash
docker pull do1e/opencode-hub:latest
docker run -d --name opencode-hub --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -e HUB_TOKEN=... -e HUB_PASSWORD=... -e HUB_DOMAIN=opencode.example.com \
  do1e/opencode-hub:latest
```

To build locally, run `docker build -t opencode-hub .` first, then replace the image name above with `opencode-hub`.

### nginx

See [`examples/nginx.conf`](examples/nginx.conf). Three settings are required:

- `proxy_set_header Host $host`: the hub routes to machines by the Host subdomain.
- `Upgrade` and `Connection` headers: the terminal uses WebSocket.
- `proxy_buffering off` and long timeouts: event streams are long-lived connections.

## Usage

- **Browser**: Open `https://opencode.example.com`, enter `HUB_PASSWORD` on the login page to view the list of online machines (auto-refreshes every 5 seconds), and click a card to open that machine's OpenCode Web UI. Login state is stored in a domain-wide cookie so switching machines does not require re-entering the password; you can sign out anytime from the top-right corner.
- **Terminal TUI**: `OPENCODE_PASSWORD=<HUB_PASSWORD> opencode --server https://<hostname>.opencode.example.com`
- **API**: `curl -u opencode:<HUB_PASSWORD> https://<hostname>.opencode.example.com/api/info`
- The machine list JSON is available at `https://opencode.example.com/_machines`.

## Official App

The official app connects by redeeming a pairing link for a session token and using that token as its password. It does not know `HUB_PASSWORD`, so passthrough mode must be enabled.

1. Set `HUB_PASSTHROUGH=1` on the hub.
2. On the target machine, run:

   ```bash
   opencode pair --url https://<hostname>.opencode.example.com
   ```

3. Scan the QR code or paste the link in the app. Repeat for each machine.

Passthrough rules:

- Requests carrying `HUB_PASSWORD` (browser pages accept only the login cookie; non-HTML requests such as API/TUI accept the cookie or Basic auth): behavior is unchanged — the hub strips these credentials and the plugin injects the local machine password.
- Other requests: the hub forwards them as-is, including the `Authorization` header. Each machine's OpenCode decides whether to allow the request or return `401`.
- The machine list page `/` and `/_machines` always require `HUB_PASSWORD`.

Credentials used by each access method:

| Access Method | Passthrough Off (Default) | Passthrough On (`HUB_PASSTHROUGH=1`) |
|---|---|---|
| Browser at root domain `/` | `HUB_PASSWORD` (hub login page) | `HUB_PASSWORD` (hub login page) |
| Browser at machine subdomain (logged in on root domain) | No password needed (plugin injects local password) | No password needed (plugin injects local password) |
| Browser directly at machine subdomain (not logged in to hub) | Redirects to hub login page (`HUB_PASSWORD`) | Opens the machine's own login page (machine password) |
| Official app (`opencode pair`) | Not supported | Session token issued by the machine |
| TUI / API / client with manual password to subdomain | `HUB_PASSWORD` | Either `HUB_PASSWORD` or machine password |

Trade-offs of enabling passthrough:

- The hub is no longer the sole gatekeeper. Each machine's own OpenCode password is exposed to the public internet, the same as exposing `opencode serve` directly behind a domain. Use a strong password (passwords auto-generated by the OpenCode daemon are long random strings).
- Anyone can probe a subdomain to tell whether a machine with that name is online.
- Opening a subdomain directly in a browser without logging in to the hub shows the machine's own login page instead of redirecting to the hub login page. To use `HUB_PASSWORD`, sign in at the root domain first.

## Tunnel Protocol

The plugin connects to `/_tunnel`. All frames are JSON text frames.

| Direction | Frame | Description |
|---|---|---|
| Machine → hub | `hello {v:1, name, token, passthrough?}` | Must be sent within 5 seconds of connecting, otherwise the connection is closed. `passthrough: true` indicates the plugin supports `inject` |
| hub → Machine | `ready` | Registration succeeded |
| Machine → hub | `ping` | Sent every 20 seconds; hub replies with `pong` |
| hub → Machine | `req {id, method, path, headers, body?, inject?}` | `body` is base64-encoded. When `inject` is `false`, the plugin must not inject the local password; defaults to `true` when omitted |
| Machine → hub | `res {id, status, headers}`, `chunk {id, data}`, `end {id}`, `err {id, message}` | `data` is base64-encoded |
| hub → Machine | `abort {id}` | Client aborted the request |
| hub → Machine | `ws-open {id, path, protocols, inject?}` | Browser opened a WebSocket. `inject` has the same meaning as in `req` |
| Bidirectional | `ws-data {id, bin, data}` | When `bin` is `true`, `data` is base64-encoded |
| Bidirectional | `ws-close {id, code, reason}` | |

Close codes: `4000` replaced by another machine with the same name, `4001` no `hello` sent, `4002` malformed frame, `4003` invalid token or name, `4004` protocol version mismatch.
