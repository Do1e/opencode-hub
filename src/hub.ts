import { createHmac, timingSafeEqual } from "node:crypto"
import { loginPage, machinesPage } from "./ui.ts"

// shortcut: one shared machine token, so any holder can register under any name; use per-machine tokens when machines are not equally trusted.
// shortcut: bodies travel as base64 JSON frames and nothing applies backpressure; move to binary frames if large uploads matter.

export interface HubOptions {
  token: string
  password: string
  domain: string
  port: number
  bind?: string
  /** Forward requests without hub credentials untouched, so the machine's own OpenCode auth decides (official app pairing). */
  passthrough?: boolean
}

type Pending = {
  res(status: number, headers: [string, string][]): void
  chunk(data: Uint8Array): void
  end(): void
  fail(message: string): void
}
type Client = Bun.ServerWebSocket<Conn>
type Machine = { name: string; ws: Bun.ServerWebSocket<Conn>; since: number; passthrough: boolean; pending: Map<string, Pending>; sockets: Map<string, Client> }
type Conn =
  | { kind: "tunnel"; machine?: Machine; timer?: ReturnType<typeof setTimeout> }
  | { kind: "client"; machine: Machine; id: string; path: string; protocols: string[]; inject: boolean }

const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
const COOKIE = "oc_hub"
const DROP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "content-length", "host", "accept-encoding"])
const EMPTY = new Set([204, 205, 304])
const CLOSE_OK = new Set([1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011])

export const closeCode = (code: number) => (code === 1005 ? 1000 : CLOSE_OK.has(code) || (code >= 3000 && code <= 4999) ? code : 1011)

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const cookies = (header: string) => header.split(";").map((c) => c.trim()).filter(Boolean)
const wantsHtml = (req: Request) => req.method === "GET" && (req.headers.get("accept") ?? "").includes("text/html")

/** Allows only relative paths on this origin or http(s) URLs under the hub's own domain. */
export function safeNext(raw: string | null | undefined, domain: string) {
  if (!raw) return "/"
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) return raw
  try {
    const u = new URL(raw)
    if ((u.protocol === "http:" || u.protocol === "https:") && (u.hostname === domain || u.hostname.endsWith("." + domain))) return u.toString()
  } catch {}
  return "/"
}

export function startHub(o: HubOptions) {
  if (!o.token || !o.password || !o.domain) throw new Error("hub: token, password and domain are required")
  const machines = new Map<string, Machine>()
  const session = createHmac("sha256", o.password).update("opencode-hub/session/v1").digest("hex")

  const send = (m: Machine, msg: object) => void m.ws.send(JSON.stringify(msg))

  // Browsers keep Basic credentials per origin; the cookie spans every machine subdomain, so the password is typed once.
  const auth = (req: Request): "basic" | "cookie" | false => {
    if (cookies(req.headers.get("cookie") ?? "").some((c) => c.startsWith(COOKIE + "=") && same(c.slice(COOKIE.length + 1), session))) return "cookie"
    const h = req.headers.get("authorization") ?? ""
    if (!h.startsWith("Basic ")) return false
    const text = atob(h.slice(6))
    return same(text.slice(text.indexOf(":") + 1), o.password) && "basic"
  }

  const cookieAttrs = (req: Request, domain?: string) => {
    const dom = domain ? `; Domain=${domain}` : ""
    const secure = req.headers.get("x-forwarded-proto") === "https" ? "; Secure" : ""
    return `${dom}; Path=/; HttpOnly; SameSite=Lax${secure}`
  }
  const setCookie = (req: Request): [string, string][] => [["set-cookie", `${COOKIE}=${session}${cookieAttrs(req, o.domain)}; Max-Age=2592000`]]
  const clearCookie = (req: Request): [string, string][] => [
    ["set-cookie", `${COOKIE}=${cookieAttrs(req, o.domain)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`],
    ["set-cookie", `${COOKIE}=${cookieAttrs(req)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`],
  ]

  async function forward(m: Machine, req: Request, url: URL, inject: boolean) {
    const id = crypto.randomUUID()
    const body = req.body ? Buffer.from(await req.arrayBuffer()).toString("base64") : undefined
    const headers: [string, string][] = []
    for (const [k, v] of req.headers) {
      if (DROP.has(k) || (k === "authorization" && inject)) continue
      if (k !== "cookie") headers.push([k, v])
      else if (cookies(v).some((c) => !c.startsWith(COOKIE + "="))) headers.push([k, cookies(v).filter((c) => !c.startsWith(COOKIE + "=")).join("; ")])
    }
    return new Promise<Response>((resolve) => {
      let ctl!: ReadableStreamDefaultController<Uint8Array>
      const stream = new ReadableStream<Uint8Array>({
        start: (c) => void (ctl = c),
        cancel: () => {
          m.pending.delete(id)
          send(m, { t: "abort", id })
        },
      })
      m.pending.set(id, {
        res: (status, h) => resolve(new Response(EMPTY.has(status) ? null : stream, { status, headers: h })),
        chunk: (data) => ctl.enqueue(data),
        end: () => {
          m.pending.delete(id)
          ctl.close()
        },
        fail: (message) => {
          m.pending.delete(id)
          resolve(new Response(message, { status: 502 }))
          ctl.error(new Error(message))
        },
      })
      send(m, { t: "req", id, method: req.method, path: url.pathname + url.search, headers, body, inject })
    })
  }

  const list = () => [...machines.values()].map((m) => ({ name: m.name, since: m.since })).sort((a, b) => a.name.localeCompare(b.name))

  const originParts = (req: Request) => {
    const hostHeader = req.headers.get("host") ?? o.domain
    const port = hostHeader.includes(":") ? ":" + hostHeader.split(":")[1] : ""
    const proto = req.headers.get("x-forwarded-proto") ?? "http"
    return { hostHeader, port, proto }
  }

  const html = (body: string, status = 200, extra: [string, string][] = []) =>
    new Response(body, { status, headers: [["content-type", "text/html; charset=utf-8"], ["cache-control", "no-store"], ...extra] })

  const landing = (req: Request) => {
    const { proto, port } = originParts(req)
    return html(machinesPage({ domain: o.domain, proto, port, machines: list() }))
  }

  async function handleLogin(req: Request) {
    const params = new URLSearchParams(await req.text())
    const password = params.get("password") ?? ""
    const next = safeNext(params.get("next"), o.domain)
    if (!same(password, o.password)) return html(loginPage({ domain: o.domain, error: "Incorrect password.", next }), 401)
    return new Response(null, { status: 303, headers: [["location", next], ...setCookie(req)] })
  }

  return Bun.serve<Conn>({
    port: o.port,
    hostname: o.bind ?? "127.0.0.1",
    idleTimeout: 0,
    async fetch(req, srv) {
      const url = new URL(req.url)
      if (url.pathname === "/_healthz") return new Response("ok")
      if (url.pathname === "/_tunnel" && srv.upgrade(req, { data: { kind: "tunnel" } })) return

      const host = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase()
      const who = auth(req)
      const isHtml = wantsHtml(req)
      // Browser pages authenticate via the login cookie only; ignoring cached HTTP Basic headers makes Sign out reliable.
      const authed = isHtml ? who === "cookie" : Boolean(who)
      const unauthorized = () => new Response("unauthorized", { status: 401, headers: { "www-authenticate": 'Basic realm="opencode-hub"' } })

      if (host === o.domain) {
        if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 })
        if (url.pathname === "/_login" && req.method === "POST") return handleLogin(req)
        if (url.pathname === "/_logout" && req.method === "POST") {
          return new Response(null, { status: 303, headers: [["location", "/"], ["cache-control", "no-store"], ...clearCookie(req)] })
        }
        if (url.pathname === "/_machines") return who ? Response.json(list()) : unauthorized()
        if (!authed) return isHtml ? html(loginPage({ domain: o.domain, next: safeNext(url.searchParams.get("next"), o.domain) })) : unauthorized()
        return landing(req)
      }

      const redirectToLogin = () => {
        const { hostHeader, proto, port } = originParts(req)
        const target = `${proto}://${hostHeader}${url.pathname}${url.search}`
        return new Response(null, { status: 302, headers: { location: `${proto}://${o.domain}${port}/?next=${encodeURIComponent(target)}` } })
      }
      const deny = () => (isHtml ? redirectToLogin() : unauthorized())

      if (!authed && !o.passthrough) return deny()

      const name = host.endsWith("." + o.domain) ? host.slice(0, -o.domain.length - 1) : ""
      const m = machines.get(name)
      if (!m) return new Response(`machine "${name}" is offline`, { status: name ? 502 : 404 })

      // Without hub credentials the request goes to the machine as is. A plugin that does not announce passthrough
      // would still inject the local password for anyone, so such a machine keeps requiring hub credentials.
      const inject = authed
      if (!inject && !m.passthrough) return deny()

      if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
        const protocols = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((p) => p.trim()).filter(Boolean)
        const ok = srv.upgrade(req, {
          data: { kind: "client", machine: m, id: crypto.randomUUID(), path: url.pathname + url.search, protocols, inject },
          headers: protocols[0] ? { "sec-websocket-protocol": protocols[0] } : undefined,
        })
        return ok ? undefined : new Response("websocket upgrade failed", { status: 400 })
      }
      return forward(m, req, url, inject)
    },
    websocket: {
      open(ws) {
        const d = ws.data
        if (d.kind === "tunnel") d.timer = setTimeout(() => ws.close(4001, "no hello"), 5_000)
        else {
          d.machine.sockets.set(d.id, ws)
          send(d.machine, { t: "ws-open", id: d.id, path: d.path, protocols: d.protocols, inject: d.inject })
        }
      },
      message(ws, raw) {
        const d = ws.data
        if (d.kind === "client") {
          const text = typeof raw === "string"
          return send(d.machine, { t: "ws-data", id: d.id, bin: !text, data: text ? raw : Buffer.from(raw).toString("base64") })
        }
        let msg: any
        try {
          msg = JSON.parse(String(raw))
        } catch {
          return ws.close(4002, "bad frame")
        }
        const m = d.machine
        if (!m) {
          if (msg.t !== "hello" || msg.v !== 1) return ws.close(4004, "protocol mismatch")
          if (!same(String(msg.token), o.token) || !NAME.test(msg.name)) return ws.close(4003, "rejected: bad token or machine name")
          clearTimeout(d.timer)
          machines.get(msg.name)?.ws.close(4000, "replaced by a newer connection with the same name")
          const added: Machine = { name: msg.name, ws, since: Date.now(), passthrough: msg.passthrough === true, pending: new Map(), sockets: new Map() }
          d.machine = added
          machines.set(added.name, added)
          ws.send('{"t":"ready"}')
          return
        }
        const p = m.pending.get(msg.id)
        const c = m.sockets.get(msg.id)
        if (msg.t === "ping") ws.send('{"t":"pong"}')
        else if (msg.t === "res") p?.res(msg.status, msg.headers)
        else if (msg.t === "chunk") p?.chunk(Buffer.from(msg.data, "base64"))
        else if (msg.t === "end") p?.end()
        else if (msg.t === "err") p?.fail(msg.message)
        else if (msg.t === "ws-data") c?.send(msg.bin ? Buffer.from(msg.data, "base64") : msg.data)
        else if (msg.t === "ws-close") c?.close(closeCode(msg.code), String(msg.reason ?? ""))
      },
      close(ws, code, reason) {
        const d = ws.data
        if (d.kind === "client") {
          d.machine.sockets.delete(d.id)
          return send(d.machine, { t: "ws-close", id: d.id, code, reason })
        }
        clearTimeout(d.timer)
        const m = d.machine
        if (!m) return
        if (machines.get(m.name) === m) machines.delete(m.name)
        m.pending.forEach((p) => p.fail("machine disconnected"))
        m.sockets.forEach((c) => c.close(1011, "machine disconnected"))
      },
    },
  })
}
