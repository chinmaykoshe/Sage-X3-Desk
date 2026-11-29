// Vercel Serverless same-origin reverse proxy.
// Keeps internal backend/Tailscale hostnames strictly on the server so browser DevTools,
// Console, Network, and Vite JS bundles never expose upstream URLs or trigger CORS errors.

export const config = {
  api: {
    bodyParser: false,
  },
};

let activeNodeIndex = 0;

function getConfiguredNodes() {
  const raw = [
    process.env.BACKEND_NODES,
    process.env.BACKEND_URL,
    process.env.VITE_BACKEND_URL,
    process.env.VITE_API_URL,
    process.env.VITE_FALLBACK_API_URLS,
  ]
    .filter(Boolean)
    .flatMap((val) => String(val).split(','))
    .map((u) =>
      u
        .trim()
        .replace(/\/+$/, '')
        .replace(/\/api$/i, '')
    )
    .filter((u) => /^https?:\/\//i.test(u));

  return [...new Set(raw)];
}

function buildMaskedNodes(nodes, statuses) {
  return nodes.map((_, idx) => ({
    key: `node-${idx + 1}`,
    label: idx === 0 ? 'Primary Server' : `Failover Server ${idx}`,
    status: statuses[idx] || 'offline',
  }));
}

async function readRawBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  if (req.readableEnded && req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

function buildForwardHeaders(reqHeaders) {
  const blocked = new Set([
    'host',
    'connection',
    'keep-alive',
    'transfer-encoding',
    'te',
    'trailer',
    'upgrade',
    'content-length',
    'accept-encoding',
  ]);
  const out = {};
  for (const [k, v] of Object.entries(reqHeaders || {})) {
    const key = k.toLowerCase();
    if (blocked.has(key) || v === undefined) continue;
    out[key] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

function copySafeResponseHeaders(upstreamHeaders, res) {
  const blocked = new Set([
    'transfer-encoding',
    'connection',
    'keep-alive',
    'content-encoding',
    'content-length',
    'access-control-allow-origin',
    'access-control-allow-credentials',
    'access-control-allow-methods',
    'access-control-allow-headers',
    'access-control-allow-private-network',
    'server',
    'x-powered-by',
  ]);

  upstreamHeaders.forEach((value, key) => {
    if (!blocked.has(key.toLowerCase())) {
      res.setHeader(key, value);
    }
  });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleHealthProbe(nodes, res) {
  const statuses = nodes.map(() => 'offline');
  let winner = null;

  await Promise.all(
    nodes.map(async (node, idx) => {
      try {
        const upstream = await fetchWithTimeout(
          `${node}/api/health`,
          { method: 'GET', headers: { accept: 'application/json' } },
          4000
        );
        const text = await upstream.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
        if (upstream.status === 200 && data?.success === true) {
          statuses[idx] = 'online';
          if (!winner || idx === activeNodeIndex) {
            winner = { idx, data };
          }
        }
      } catch {
        statuses[idx] = 'offline';
      }
    })
  );

  const maskedNodes = buildMaskedNodes(nodes, statuses);

  if (winner) {
    activeNodeIndex = winner.idx;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ...winner.data,
      nodes: maskedNodes,
    });
  }

  return res.status(503).json({
    success: false,
    code: 'ALL_SERVERS_DOWN',
    message: 'All servers are currently down. Please try again later.',
    nodes: maskedNodes,
  });
}

export default async function handler(req, res) {
  const nodes = getConfiguredNodes();
  if (nodes.length === 0) {
    return res.status(503).json({
      success: false,
      code: 'ALL_SERVERS_DOWN',
      message: 'All servers are currently down. Please try again later.',
      nodes: [{ key: 'node-1', label: 'Primary Server', status: 'offline' }],
    });
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const rawPrefix = parsedUrl.searchParams.get('__proxy_prefix');
  const rawPath = parsedUrl.searchParams.get('__proxy_path');

  const prefix = rawPrefix === 'uploads' ? 'uploads' : 'api';
  const cleanPath = (rawPath ?? parsedUrl.pathname.replace(/^\/(api|uploads)\/?/, '')).replace(/^\/+/, '');

  parsedUrl.searchParams.delete('__proxy_prefix');
  parsedUrl.searchParams.delete('__proxy_path');
  const qs = parsedUrl.searchParams.toString();
  const targetSuffix = `/${prefix}${cleanPath ? `/${cleanPath}` : ''}${qs ? `?${qs}` : ''}`;

  if (req.method === 'GET' && prefix === 'api' && cleanPath === 'health') {
    return handleHealthProbe(nodes, res);
  }

  const body = await readRawBody(req);
  const headers = buildForwardHeaders(req.headers);
  const isLongRunning = cleanPath.startsWith('ai') || cleanPath.startsWith('email');
  const timeoutMs = isLongRunning ? 120000 : 25000;

  const startIdx = activeNodeIndex < nodes.length ? activeNodeIndex : 0;
  const order = [startIdx, ...nodes.map((_, i) => i).filter((i) => i !== startIdx)];
  const statuses = nodes.map(() => 'offline');

  for (const idx of order) {
    const base = nodes[idx];
    try {
      const upstream = await fetchWithTimeout(
        `${base}${targetSuffix}`,
        {
          method: req.method,
          headers,
          body,
        },
        timeoutMs
      );

      if (upstream.status === 502 || upstream.status === 504) {
        continue;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get('content-type') || '';

      if (upstream.status === 503 && contentType.includes('application/json')) {
        try {
          const parsed = JSON.parse(buf.toString('utf8'));
          if (parsed?.code === 'ALL_SERVERS_DOWN' || !parsed?.message) {
            continue;
          }
        } catch {
          continue;
        }
      } else if (upstream.status === 503) {
        continue;
      }

      activeNodeIndex = idx;
      statuses[idx] = 'online';
      copySafeResponseHeaders(upstream.headers, res);
      return res.status(upstream.status).send(buf);
    } catch {
      statuses[idx] = 'offline';
    }
  }

  return res.status(503).json({
    success: false,
    code: 'ALL_SERVERS_DOWN',
    message: 'All servers are currently down. Please try again later.',
    nodes: buildMaskedNodes(nodes, statuses),
  });
}
