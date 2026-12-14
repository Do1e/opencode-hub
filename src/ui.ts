export interface MachineSummary {
  name: string
  since: number
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

const ago = (since: number, now = Date.now()) => {
  const s = Math.max(0, Math.floor((now - since) / 1000))
  if (s < 60) return "just now"
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m ago`
  return `${Math.floor(h / 24)}d ${h % 24}h ago`
}

const CSS = `
:root{--bg:#0b0d10;--card:#13171d;--card-h:#191f28;--bd:#242b35;--bd-h:#394454;--fg:#e8edf4;--mut:#8b96a6;--acc:#3b82f6;--acc-h:#2563eb;--ok:#22c55e;--err:#ef4444;--err-bg:rgba(239,68,68,.12);color-scheme:dark light}
@media(prefers-color-scheme:light){:root{--bg:#f5f7fa;--card:#fff;--card-h:#f8fafc;--bd:#e2e8f0;--bd-h:#cbd5e1;--fg:#0f172a;--mut:#64748b;--acc:#2563eb;--acc-h:#1d4ed8;--ok:#16a34a;--err:#dc2626;--err-bg:rgba(220,38,38,.08)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.wrap{max-width:860px;margin:0 auto;padding:36px 20px 64px}
.center{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
.panel{width:100%;max-width:380px;background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:28px;box-shadow:0 12px 32px rgba(0,0,0,.18)}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:17px;letter-spacing:-.01em}
.logo{width:28px;height:28px;border-radius:8px;background:var(--fg);color:var(--bg);display:grid;place-items:center;font-weight:700;font-size:13px}
.sub{color:var(--mut);font-size:13px;margin-top:4px}
label{display:block;font-size:13px;color:var(--mut);margin:20px 0 6px}
.field{position:relative;display:flex;align-items:center}
input[type=password],input[type=text]{width:100%;padding:10px 42px 10px 12px;border-radius:9px;border:1px solid var(--bd);background:var(--bg);color:var(--fg);font:inherit;outline:none;transition:border-color .15s}
input:focus{border-color:var(--acc)}
.eye{position:absolute;right:8px;background:none;border:0;color:var(--mut);cursor:pointer;padding:4px 6px;font-size:12px;border-radius:6px}
.eye:hover{color:var(--fg)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 14px;border-radius:9px;border:1px solid var(--bd);background:var(--card);color:var(--fg);font:inherit;font-weight:500;cursor:pointer;transition:background .15s,border-color .15s}
.btn:hover{background:var(--card-h);border-color:var(--bd-h)}
.btn-p{width:100%;margin-top:16px;padding:10px 16px;background:var(--acc);border-color:var(--acc);color:#fff}
.btn-p:hover{background:var(--acc-h);border-color:var(--acc-h)}
.err{margin-top:14px;padding:9px 12px;border-radius:9px;background:var(--err-bg);border:1px solid var(--err);color:var(--err);font-size:13px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:20px;border-bottom:1px solid var(--bd)}
.actions{display:flex;align-items:center;gap:8px}
.badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:var(--card);border:1px solid var(--bd);font-size:12px;color:var(--mut)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none;box-shadow:0 0 0 3px rgba(34,197,94,.18)}
.dot.off{background:var(--mut);box-shadow:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin-top:22px}
.card{display:flex;flex-direction:column;gap:10px;padding:16px 18px;border-radius:12px;background:var(--card);border:1px solid var(--bd);text-decoration:none;color:inherit;transition:border-color .15s,background .15s,transform .15s}
.card:hover{background:var(--card-h);border-color:var(--bd-h);transform:translateY(-1px)}
.card-h{display:flex;align-items:center;justify-content:space-between;gap:8px}
.name{display:flex;align-items:center;gap:9px;font-weight:600;font-size:15px;min-width:0}
.name span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.arrow{color:var(--mut);font-size:15px;transition:transform .15s,color .15s}
.card:hover .arrow{transform:translateX(2px);color:var(--fg)}
.meta{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--mut);font-size:12px}
.host{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.empty{margin-top:28px;padding:42px 24px;text-align:center;border:1px dashed var(--bd);border-radius:14px;color:var(--mut)}
.empty h2{margin:0 0 8px;color:var(--fg);font-size:16px;font-weight:600}
.empty p{margin:6px 0;font-size:13px}
.empty code{padding:2px 6px;border-radius:5px;background:var(--card);border:1px solid var(--bd);color:var(--fg);font-size:12px}
.foot{margin-top:20px;color:var(--mut);font-size:12px;display:flex;justify-content:space-between;align-items:center}
`

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`

export function loginPage(o: { domain: string; error?: string; next?: string }) {
  const next = o.next && o.next !== "/" ? `<input type="hidden" name="next" value="${esc(o.next)}">` : ""
  const err = o.error ? `<div class="err" role="alert">${esc(o.error)}</div>` : ""
  return page(
    `Sign in · ${o.domain}`,
    `<main class="center"><section class="panel">
      <div class="brand"><span class="logo mono">oc</span><span>opencode-hub</span></div>
      <div class="sub mono">${esc(o.domain)}</div>
      ${err}
      <form method="post" action="/_login">
        ${next}
        <label for="pw">Password</label>
        <div class="field">
          <input id="pw" name="password" type="password" autocomplete="current-password" autofocus required placeholder="Enter hub password">
          <button type="button" class="eye" id="toggle" aria-label="Show password">Show</button>
        </div>
        <button type="submit" class="btn btn-p">Sign in</button>
      </form>
    </section></main>
    <script>
      const pw=document.getElementById("pw"),t=document.getElementById("toggle");
      t.onclick=()=>{const s=pw.type==="password";pw.type=s?"text":"password";t.textContent=s?"Hide":"Show";pw.focus()};
    </script>`,
  )
}

export function machinesPage(o: { domain: string; proto: string; port: string; machines: MachineSummary[] }) {
  const now = Date.now()
  const sorted = [...o.machines].sort((a, b) => a.name.localeCompare(b.name))
  const emptyHtml = `<div class="empty">
        <h2>No machines online</h2>
        <p>Start OpenCode on a machine with <code>opencode-hub-plugin</code> enabled.</p>
        <p>Set <code>OC_HUB_URL=${esc(o.proto)}://${esc(o.domain)}${esc(o.port)}</code> and <code>OC_HUB_TOKEN</code>.</p>
      </div>`
  const cards = sorted.length
    ? `<div class="grid">${sorted
        .map((m) => {
          const host = `${m.name}.${o.domain}${o.port}`
          const href = `${o.proto}://${host}/`
          return `<a class="card" href="${esc(href)}" target="_blank" rel="noopener noreferrer">
            <div class="card-h"><div class="name"><span class="dot"></span><span class="mono">${esc(m.name)}</span></div><span class="arrow">↗</span></div>
            <div class="meta"><span class="host mono">${esc(host)}</span><span>${esc(ago(m.since, now))}</span></div>
          </a>`
        })
        .join("")}</div>`
    : emptyHtml

  const cfg = JSON.stringify({ domain: o.domain, proto: o.proto, port: o.port }).replace(/</g, "\\u003c")

  return page(
    `Machines · ${o.domain}`,
    `<main class="wrap">
      <header class="top">
        <div>
          <div class="brand"><span class="logo mono">oc</span><span>opencode-hub</span></div>
          <div class="sub mono">${esc(o.domain)}</div>
        </div>
        <div class="actions">
          <span class="badge"><span class="dot${sorted.length ? "" : " off"}" id="dot"></span><span id="count">${sorted.length} online</span></span>
          <button type="button" class="btn" id="refresh">Refresh</button>
          <form method="post" action="/_logout" style="margin:0"><button type="submit" class="btn">Sign out</button></form>
        </div>
      </header>
      <div id="content">${cards}</div>
      <template id="empty">${emptyHtml}</template>
      <footer class="foot"><span>Auto-refreshes every 5s</span><span class="mono" id="updated"></span></footer>
    </main>
    <script>
      const C=${cfg};
      const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!==undefined)e.textContent=txt;return e};
      const ago=s=>{const d=Math.max(0,Math.floor((Date.now()-s)/1000));if(d<60)return"just now";const m=Math.floor(d/60);if(m<60)return m+"m ago";const h=Math.floor(m/60);return h<24?h+"h "+(m%60)+"m ago":Math.floor(h/24)+"d "+(h%24)+"h ago"};
      function render(items){
        items.sort((a,b)=>a.name.localeCompare(b.name));
        document.getElementById("count").textContent=items.length+" online";
        document.getElementById("dot").className="dot"+(items.length?"":" off");
        const box=document.getElementById("content");
        box.textContent="";
        if(!items.length){
          box.append(document.getElementById("empty").content.cloneNode(true));
          return;
        }
        const g=el("div","grid");
        for(const m of items){
          const host=m.name+"."+C.domain+C.port;
          const a=el("a","card");
          a.href=C.proto+"://"+host+"/";
          a.target="_blank";
          a.rel="noopener noreferrer";
          const h=el("div","card-h");
          const n=el("div","name");
          n.append(el("span","dot"),el("span","mono",m.name));
          h.append(n,el("span","arrow","↗"));
          const meta=el("div","meta");
          meta.append(el("span","host mono",host),el("span","",ago(m.since)));
          a.append(h,meta);
          g.append(a);
        }
        box.append(g);
      }
      async function poll(){
        try{
          const r=await fetch("/_machines",{cache:"no-store"});
          if(r.status===401)return location.reload();
          if(!r.ok)return;
          render(await r.json());
          document.getElementById("updated").textContent=new Date().toLocaleTimeString();
        }catch{}
      }
      document.getElementById("refresh").onclick=poll;
      setInterval(poll,5000);
    </script>`,
  )
}
