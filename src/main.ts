#!/usr/bin/env bun
import { startHub } from "./hub.ts"

const env = (name: string) => process.env[name]?.trim() ?? ""
const missing = ["HUB_TOKEN", "HUB_PASSWORD", "HUB_DOMAIN"].filter((name) => !env(name))
if (missing.length) {
  console.error(`opencode-hub: missing environment variable(s): ${missing.join(", ")}`)
  process.exit(1)
}

const passthrough = ["1", "true"].includes(env("HUB_PASSTHROUGH").toLowerCase())
const server = startHub({
  token: env("HUB_TOKEN"),
  password: env("HUB_PASSWORD"),
  domain: env("HUB_DOMAIN").toLowerCase(),
  port: Number(env("PORT") || 8080),
  bind: env("HUB_BIND") || "127.0.0.1",
  passthrough,
})
console.log(`opencode-hub listening on ${server.hostname}:${server.port} for *.${env("HUB_DOMAIN")}${passthrough ? " (passthrough on)" : ""}`)
