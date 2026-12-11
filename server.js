const crypto = require("node:crypto");
const express = require("express");

const app = express();
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";

const COUNTRIES = [
  { code: "US", name: "United States", flag: "🇺🇸", region: "North America" },
  { code: "DE", name: "Germany", flag: "🇩🇪", region: "Europe" },
  { code: "GB", name: "United Kingdom", flag: "🇬🇧", region: "Europe" },
  { code: "NL", name: "Netherlands", flag: "🇳🇱", region: "Europe" },
  { code: "JP", name: "Japan", flag: "🇯🇵", region: "Asia-Pacific" },
  { code: "SG", name: "Singapore", flag: "🇸🇬", region: "Asia-Pacific" },
  { code: "CA", name: "Canada", flag: "🇨🇦", region: "North America" },
  { code: "FR", name: "France", flag: "🇫🇷", region: "Europe" },
  { code: "CH", name: "Switzerland", flag: "🇨🇭", region: "Europe" },
  { code: "MD", name: "Moldova", flag: "🇲🇩", region: "Europe" }
];

const SUPPORTED_CODES = COUNTRIES.map((c) => c.code);
const COUNTRY_MAP = new Map(COUNTRIES.map((c) => [c.code, c]));

const OCTET_BASE = {
  US: [104, 28],
  DE: [185, 220],
  GB: [178, 62],
  NL: [145, 131],
  JP: [153, 127],
  SG: [128, 199],
  CA: [192, 99],
  FR: [163, 172],
  CH: [193, 134],
  MD: [185, 182]
};

const sessions = new Map();
const ipPools = new Map();

function randomOctet(min, max) {
  return crypto.randomInt(min, max + 1);
}

function generateIps(code, count = 10) {
  const [b0, b1] = OCTET_BASE[code] || [10, 200];
  const existing = ipPools.get(code) || [];
  const pool = [...existing];
  const seen = new Set(pool.map((entry) => entry.ip));

  let attempts = 0;
  while (pool.length < existing.length + count && attempts < count * 25) {
    attempts++;
    const b2 = randomOctet(1, 254);
    const b3 = randomOctet(1, 254);
    const ip = `${b0}.${b1}.${b2}.${b3}`;
    if (!seen.has(ip)) {
      seen.add(ip);
      pool.push({
        ip,
        cidr: `${ip}/32`,
        countryCode: code,
        allocatedAt: new Date().toISOString()
      });
    }
  }

  return pool.slice(-Math.max(count, existing.length));
}

for (const code of SUPPORTED_CODES) {
  sessions.set(code, {
    countryCode: code,
    exists: false,
    state: "none",
    sessionId: null,
    assignedIp: null,
    message: null,
    updatedAt: new Date().toISOString()
  });
  ipPools.set(code, generateIps(code, 10));
}

app.use(express.json());
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

function requireValidCountry(req, res, next) {
  const rawCode = typeof req.query.countryCode === "string" ? req.query.countryCode : "";
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized || !COUNTRY_MAP.has(normalized)) {
    return res.status(400).json({
      error: `countryCode must be one of the supported ISO codes: ${SUPPORTED_CODES.join(", ")}`,
      provided: rawCode || null,
      supportedCodes: SUPPORTED_CODES
    });
  }
  req.countryCode = normalized;
  next();
}

function applySessionAction(action, code, rawCountryQuery) {
  const current = sessions.get(code);
  const pool = ipPools.get(code) || generateIps(code, 10);
  const pickedIp = current.assignedIp || (pool[0] && pool[0].ip) || "10.0.0.1";

  let nextState = current.state;
  let exists = current.exists;
  let sessionId = current.sessionId;
  let message = "";

  if (action === "create") {
    exists = true;
    nextState = "created";
    sessionId = sessionId || `sess_${code.toLowerCase()}_${crypto.randomBytes(3).toString("hex")}`;
    message = "VPN session created";
  } else if (action === "connect") {
    exists = true;
    nextState = "connected";
    sessionId = sessionId || `sess_${code.toLowerCase()}_${crypto.randomBytes(3).toString("hex")}`;
    message = "VPN connected";
  } else if (action === "disconnect") {
    nextState = "disconnected";
    message = "VPN disconnected";
  }

  const updated = {
    countryCode: code,
    country: COUNTRY_MAP.get(code),
    query: { countryCode: rawCountryQuery },
    action,
    exists,
    state: nextState,
    sessionId,
    assignedIp: pickedIp,
    message,
    updatedAt: new Date().toISOString()
  };
  sessions.set(code, updated);
  return updated;
}

function renderDashboardHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>VPN Gateway Manager Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #0b1020;
      --panel: #131b2e;
      --panel-2: #19243d;
      --text: #e6edf7;
      --muted: #93a4c3;
      --accent: #38bdf8;
      --ok: #22c55e;
      --border: #263554;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Inter", system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 24px;
    }
    .wrap { max-width: 1120px; margin: 0 auto; }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
    }
    h1 { margin: 0; font-size: 1.5rem; font-weight: 700; }
    .sub { color: var(--muted); font-size: 0.9rem; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: var(--panel);
      border: 1px solid var(--border);
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 0.85rem;
    }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--ok); }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 16px;
      margin-bottom: 20px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .card h2 { margin: 0 0 12px; font-size: 1.05rem; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; align-items: center; }
    select, input, button {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 12px;
      font-size: 0.9rem;
      font-family: inherit;
    }
    button { cursor: pointer; font-weight: 600; }
    button:hover { background: #223254; }
    button.primary { background: #0284c7; border-color: #0ea5e9; }
    button.primary:hover { background: #0369a1; }
    button.connect { background: #15803d; border-color: #22c55e; }
    button.connect:hover { background: #166534; }
    button.disconnect { background: #991b1b; border-color: #ef4444; }
    button.disconnect:hover { background: #7f1d1d; }
    .countries {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 10px;
    }
    .country-card {
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .country-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: pointer;
    }
    .country-actions { display: flex; gap: 6px; }
    .country-actions button { padding: 5px 9px; font-size: 0.78rem; }
    .flag { font-size: 1.25rem; margin-right: 8px; }
    .state-pill {
      font-size: 0.75rem;
      padding: 2px 7px;
      border-radius: 999px;
      background: #0f172a;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .state-connected { color: #4ade80; border-color: #16a34a; }
    .state-disconnected { color: #fca5a5; border-color: #dc2626; }
    .state-created { color: #7dd3fc; border-color: #0284c7; }
    pre {
      font-family: "JetBrains Mono", ui-monospace, monospace;
      background: #070b16;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px;
      overflow: auto;
      max-height: 360px;
      font-size: 0.85rem;
      line-height: 1.45;
      margin: 0;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>VPN Gateway Manager</h1>
        <div class="sub">Express Gateway API &amp; Session Control Dashboard</div>
      </div>
      <div class="badge"><span class="dot"></span><span id="healthStatus">Checking /api/healthz...</span></div>
    </header>

    <div class="grid">
      <div class="card">
        <h2>Session &amp; Gateway Actions</h2>
        <div class="row">
          <label for="countrySelect">Country:</label>
          <select id="countrySelect"></select>
        </div>
        <div class="row">
          <button class="primary" onclick="runAction('create')">Create Session</button>
          <button class="connect" onclick="runAction('connect')">Connect VPN</button>
          <button class="disconnect" onclick="runAction('disconnect')">Disconnect VPN</button>
          <button onclick="runStatus()">Status</button>
        </div>
      </div>

      <div class="card">
        <h2>IP Pool &amp; Delay Test</h2>
        <div class="row">
          <label for="ipCount">IP Count:</label>
          <input id="ipCount" type="number" min="1" max="100" value="10" style="width: 84px;" />
          <button class="primary" onclick="generateIpPool()">Generate IPs</button>
        </div>
        <div class="row">
          <label for="sleepMs">Sleep (ms):</label>
          <input id="sleepMs" type="number" min="0" max="10000" value="100" style="width: 96px;" />
          <button onclick="testSleep()">Test Delay</button>
          <button onclick="checkHealth()">Healthz</button>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom: 20px;">
      <h2>Supported Countries (10)</h2>
      <div id="countryGrid" class="countries"></div>
    </div>

    <div class="card">
      <h2>API Response</h2>
      <pre id="output">Ready.</pre>
    </div>
  </div>

  <script>
    const outEl = document.getElementById("output");
    const selectEl = document.getElementById("countrySelect");
    const gridEl = document.getElementById("countryGrid");
    const healthEl = document.getElementById("healthStatus");
    const stateMap = new Map();
    let cachedCountries = [];

    function show(data) {
      outEl.textContent = JSON.stringify(data, null, 2);
    }

    async function api(path, method = "GET") {
      const res = await fetch(path, { method, headers: { Accept: "application/json" } });
      const json = await res.json();
      show({ status: res.status, body: json });
      return { status: res.status, body: json };
    }

    async function checkHealth() {
      const r = await api("/api/healthz");
      healthEl.textContent = r.status === 200 ? "API Healthy (/api/healthz)" : "API Degraded";
    }

    function renderCountries(list) {
      gridEl.innerHTML = "";
      for (const c of list) {
        const st = stateMap.get(c.code) || "none";
        const pillClass =
          st === "connected"
            ? "state-pill state-connected"
            : st === "disconnected"
              ? "state-pill state-disconnected"
              : st === "created"
                ? "state-pill state-created"
                : "state-pill";

        const card = document.createElement("div");
        card.className = "country-card";
        card.innerHTML =
          '<div class="country-head" onclick="selectAndStatus(\\'' + c.code + '\\')">' +
            '<span><span class="flag">' + c.flag + '</span><strong>' + c.code + '</strong> ' + c.name + '</span>' +
            '<span class="' + pillClass + '">' + st + '</span>' +
          '</div>' +
          '<div class="country-actions">' +
            '<button class="connect" onclick="quickAction(\\'' + c.code + '\\', \\'connect\\')">Connect VPN</button>' +
            '<button class="disconnect" onclick="quickAction(\\'' + c.code + '\\', \\'disconnect\\')">Disconnect VPN</button>' +
          '</div>';
        gridEl.appendChild(card);
      }
    }

    async function loadCountries() {
      const r = await api("/api/vpn/countries");
      cachedCountries = r.body.countries || [];
      selectEl.innerHTML = "";
      for (const c of cachedCountries) {
        const opt = document.createElement("option");
        opt.value = c.code;
        opt.textContent = c.flag + " " + c.code + " — " + c.name;
        selectEl.appendChild(opt);
      }
      renderCountries(cachedCountries);
    }

    function selectedCountry() {
      return encodeURIComponent(selectEl.value);
    }

    async function runAction(action) {
      const code = selectEl.value;
      const r = await api("/api/vpn/" + action + "?countryCode=" + encodeURIComponent(code), "POST");
      if (r.status === 200 && r.body.state) {
        stateMap.set(code, r.body.state);
        renderCountries(cachedCountries);
      }
      return r;
    }

    async function quickAction(code, action) {
      selectEl.value = code;
      const r = await api("/api/vpn/" + action + "?countryCode=" + encodeURIComponent(code), "POST");
      if (r.status === 200 && r.body.state) {
        stateMap.set(code, r.body.state);
        renderCountries(cachedCountries);
      }
    }

    async function selectAndStatus(code) {
      selectEl.value = code;
      await runStatus();
    }

    async function runStatus() {
      const code = selectEl.value;
      const r = await api("/api/vpn/status?countryCode=" + encodeURIComponent(code), "GET");
      if (r.status === 200 && r.body.state) {
        stateMap.set(code, r.body.state);
        renderCountries(cachedCountries);
      }
      return r;
    }

    function generateIpPool() {
      const count = encodeURIComponent(document.getElementById("ipCount").value || "10");
      return api("/api/vpn/ip?countryCode=" + selectedCountry() + "&count=" + count, "POST");
    }

    function testSleep() {
      const ms = encodeURIComponent(document.getElementById("sleepMs").value || "100");
      return api("/api/vpn/test/sleep?ms=" + ms, "GET");
    }

    checkHealth();
    loadCountries();
  </script>
</body>
</html>`;
}

app.get("/", (req, res) => {
  res.type("html").send(renderDashboardHtml());
});

app.get("/api/healthz", (req, res) => {
  res.json({
    status: "ok",
    service: "vpn-gateway-manager",
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get("/api/vpn/countries", (req, res) => {
  res.json({
    count: COUNTRIES.length,
    countries: COUNTRIES
  });
});

app.post("/api/vpn/create", requireValidCountry, (req, res) => {
  res.json(applySessionAction("create", req.countryCode, req.query.countryCode));
});

app.post("/api/vpn/connect", requireValidCountry, (req, res) => {
  res.json(applySessionAction("connect", req.countryCode, req.query.countryCode));
});

app.post("/api/vpn/disconnect", requireValidCountry, (req, res) => {
  res.json(applySessionAction("disconnect", req.countryCode, req.query.countryCode));
});

app.get("/api/vpn/status", requireValidCountry, (req, res) => {
  const code = req.countryCode;
  const current = sessions.get(code);
  res.json({
    ...current,
    country: COUNTRY_MAP.get(code),
    query: { countryCode: req.query.countryCode },
    poolSize: (ipPools.get(code) || []).length
  });
});

app.get("/api/vpn/test/sleep", async (req, res) => {
  const rawMs = typeof req.query.ms === "string" ? req.query.ms : "100";
  const parsedMs = Number(rawMs);
  const clampedMs = Number.isFinite(parsedMs)
    ? Math.max(0, Math.min(10000, Math.floor(parsedMs)))
    : 100;

  await new Promise((resolve) => setTimeout(resolve, clampedMs));
  res.json({
    ok: true,
    query: { ms: req.query.ms ?? null },
    requestedMs: rawMs,
    sleptMs: clampedMs,
    timestamp: new Date().toISOString()
  });
});

app.post("/api/vpn/ip", requireValidCountry, (req, res) => {
  const code = req.countryCode;
  const rawCount = typeof req.query.count === "string" ? req.query.count : "10";
  const parsedCount = Number(rawCount);
  const count = Number.isFinite(parsedCount)
    ? Math.max(1, Math.min(100, Math.floor(parsedCount)))
    : 10;

  const generated = generateIps(code, count);
  ipPools.set(code, generated);

  res.json({
    countryCode: code,
    country: COUNTRY_MAP.get(code),
    query: {
      countryCode: req.query.countryCode,
      count: req.query.count ?? null
    },
    requestedCount: count,
    count: generated.length,
    ips: generated.map((item) => item.ip),
    pool: generated
  });
});

app.use((req, res) => {
  if (req.accepts("html") && !req.path.startsWith("/api/")) {
    return res.status(404).type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>404 Not Found — VPN Gateway Manager</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet" />
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0b1020;
      color: #e6edf7;
      font-family: "Inter", system-ui, sans-serif;
      padding: 24px;
    }
    .box {
      max-width: 480px;
      background: #131b2e;
      border: 1px solid #263554;
      border-radius: 12px;
      padding: 24px;
      text-align: center;
    }
    h1 { margin: 0 0 8px; font-size: 2rem; font-family: "JetBrains Mono", monospace; color: #38bdf8; }
    p { margin: 0 0 16px; color: #93a4c3; }
    code { font-family: "JetBrains Mono", monospace; color: #e6edf7; }
    a {
      display: inline-block;
      color: #e6edf7;
      background: #0284c7;
      text-decoration: none;
      padding: 8px 14px;
      border-radius: 8px;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="box">
    <h1>404 Not Found</h1>
    <p>No route matched <code>${req.method} ${req.path}</code>.</p>
    <a href="/">Back to Dashboard</a>
  </div>
</body>
</html>`);
  }

  res.status(404).json({
    error: "404 Page Not Found",
    path: req.path,
    method: req.method
  });
});

app.listen(PORT, HOST, () => {
  console.log(`VPN Gateway Manager running at http://${HOST}:${PORT}`);
});
