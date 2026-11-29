import axios from 'axios';

export function getStoredToken() {
  return localStorage.getItem('sagex3_token') || sessionStorage.getItem('sagex3_token');
}

export function setStoredToken(token, rememberMe = true) {
  if (rememberMe) {
    localStorage.setItem('sagex3_token', token);
    sessionStorage.removeItem('sagex3_token');
  } else {
    sessionStorage.setItem('sagex3_token', token);
    localStorage.removeItem('sagex3_token');
  }
}

export function clearStoredToken() {
  localStorage.removeItem('sagex3_token');
  sessionStorage.removeItem('sagex3_token');
}

// ── Multi-Server Failover Configuration ───────────────────────────────────────
// Support single base URL (e.g. "https://chinmaysloq.tail43ed85.ts.net") or comma-separated list.
// Automatically appends "/api" when needed.
const isLocalHost =
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1'].includes(window.location.hostname);

const configuredUrls = [
  import.meta.env.VITE_BACKEND_URL,
  import.meta.env.VITE_API_URL,
  import.meta.env.VITE_FALLBACK_API_URLS,
]
  .filter(Boolean)
  .flatMap((str) => String(str).split(','))
  .map((u) => {
    const clean = u.trim().replace(/\/+$/, '');
    if (!clean) return '';
    if (clean === '/api' || clean.endsWith('/api')) return clean;
    return `${clean}/api`;
  })
  .filter(Boolean);

// Only include relative '/api' when running locally or when no external nodes are configured.
// On Vercel static hosting, '/api' returns Vite's 200 index.html fallback, which must not mask real node outages.
if (isLocalHost || configuredUrls.length === 0) {
  configuredUrls.push('/api');
}

export const SERVER_ENDPOINTS = [...new Set(configuredUrls)];

// Restore last known healthy node from sessionStorage to avoid waiting on a dead primary node after refresh
function getInitialEndpointIndex() {
  try {
    const saved = sessionStorage.getItem('sagex3_active_endpoint');
    if (saved) {
      const idx = SERVER_ENDPOINTS.indexOf(saved);
      if (idx !== -1) return idx;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

let activeEndpointIndex = getInitialEndpointIndex();
let isOutageActive = false;
let _healthProbePromise = null;
const outageListeners = new Set();
const nodeStatusMap = {}; // endpoint -> 'checking' | 'online' | 'offline'

export function getActiveEndpoint() {
  return SERVER_ENDPOINTS[activeEndpointIndex] || SERVER_ENDPOINTS[0];
}

export function getActiveSocketEndpoint() {
  const apiUrl = getActiveEndpoint();
  if (!apiUrl || apiUrl === '/api') return '/';
  return apiUrl.replace(/\/api\/?$/i, '').replace(/\/+$/, '') || '/';
}

export function getCandidateSocketEndpoints() {
  const ordered = [
    getActiveEndpoint(),
    ...SERVER_ENDPOINTS.filter((_, i) => i !== activeEndpointIndex),
  ];
  return [
    ...new Set(
      ordered.map((u) =>
        u === '/api' ? '/' : u.replace(/\/api\/?$/i, '').replace(/\/+$/, '') || '/'
      )
    ),
  ];
}

export function getNodeStatuses() {
  return { ...nodeStatusMap };
}

export function getMaskedNodeStatuses() {
  return SERVER_ENDPOINTS.map((ep, idx) => ({
    key: `node-${idx + 1}`,
    label: idx === 0 ? 'Primary Server' : `Failover Server ${idx}`,
    status: nodeStatusMap[ep] || 'offline',
  }));
}

export function onServerOutageChange(listener) {
  outageListeners.add(listener);
  listener(isOutageActive);
  return () => outageListeners.delete(listener);
}

function setActiveIndex(idx) {
  activeEndpointIndex = idx;
  const endpoint = SERVER_ENDPOINTS[idx];
  api.defaults.baseURL = endpoint;
  try {
    sessionStorage.setItem('sagex3_active_endpoint', endpoint);
  } catch {
    // ignore
  }
}

function setServerOutageState(state) {
  if (isOutageActive !== state) {
    isOutageActive = state;
    outageListeners.forEach((fn) => {
      try {
        fn(state);
      } catch {}
    });
  }
}

function isValidHealthResponse(res) {
  return (
    res?.status === 200 &&
    res?.data &&
    typeof res.data === 'object' &&
    res.data.success === true
  );
}

/**
 * Races all configured endpoints in parallel so the fastest live server wins in <3s
 * instead of buffering sequentially across dead nodes.
 */
export async function checkServersHealth({ force = false } = {}) {
  if (_healthProbePromise && !force) return _healthProbePromise;

  _healthProbePromise = (async () => {
    SERVER_ENDPOINTS.forEach((ep) => {
      nodeStatusMap[ep] = 'checking';
    });

    const probes = SERVER_ENDPOINTS.map((candidate, index) =>
      axios
        .get(`${candidate}/health`, { timeout: 3500 })
        .then((res) => {
          if (isValidHealthResponse(res)) {
            nodeStatusMap[candidate] = 'online';
            return { index, candidate, data: res.data };
          }
          nodeStatusMap[candidate] = 'offline';
          throw new Error('Invalid health payload');
        })
        .catch((err) => {
          nodeStatusMap[candidate] = 'offline';
          throw err;
        })
    );

    try {
      const winner = await Promise.any(probes);
      setActiveIndex(winner.index);
      setServerOutageState(false);
      return { online: true, endpoint: winner.candidate, data: winner.data };
    } catch {
      setServerOutageState(true);
      return { online: false, error: 'All servers are currently down.' };
    } finally {
      _healthProbePromise = null;
    }
  })();

  return _healthProbePromise;
}

/**
 * Fast pre-flight check used on initial app load when multiple endpoints exist.
 * Avoids 10-15s startup buffer if the first node in .env is offline.
 */
let _startupChecked = false;
export async function ensureHealthyEndpoint() {
  if (_startupChecked) return getActiveEndpoint();
  _startupChecked = true;

  if (SERVER_ENDPOINTS.length <= 1) return getActiveEndpoint();

  // Quick probe on current active node first (1.8s); if slow/dead, race all nodes in parallel
  const current = getActiveEndpoint();
  try {
    const res = await axios.get(`${current}/health`, { timeout: 1800 });
    if (isValidHealthResponse(res)) {
      nodeStatusMap[current] = 'online';
      setServerOutageState(false);
      return current;
    }
  } catch {
    nodeStatusMap[current] = 'offline';
  }

  const race = await checkServersHealth();
  return race.online ? race.endpoint : current;
}

// ── Axios Instance ────────────────────────────────────────────────────────────
const api = axios.create({
  baseURL: getActiveEndpoint(),
  timeout: 10000,
});

api.interceptors.request.use((config) => {
  if (!config._explicitBaseUrl) {
    config.baseURL = getActiveEndpoint();
  }
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    if (isOutageActive) setServerOutageState(false);
    nodeStatusMap[response.config?.baseURL || getActiveEndpoint()] = 'online';
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const code = error.response?.data?.code;

    const hasAppErrorMessage = Boolean(error.response?.data?.message) && code !== 'ALL_SERVERS_DOWN';
    const isNetworkOrDowntime =
      !error.response ||
      (!hasAppErrorMessage && (status === 502 || status === 503 || status === 504)) ||
      code === 'ALL_SERVERS_DOWN' ||
      error.code === 'ECONNABORTED' ||
      error.message?.includes('Network Error');

    // Cycle through ALL untried endpoints before giving up
    if (isNetworkOrDowntime && originalRequest) {
      const failedBase = originalRequest.baseURL || getActiveEndpoint();
      const failedIdx = SERVER_ENDPOINTS.indexOf(failedBase);
      nodeStatusMap[failedBase] = 'offline';

      const tried = originalRequest._triedIndices || new Set();
      if (failedIdx !== -1) tried.add(failedIdx);
      originalRequest._triedIndices = tried;

      const nextIdx = SERVER_ENDPOINTS.findIndex((_, i) => !tried.has(i));
      if (nextIdx !== -1) {
        setActiveIndex(nextIdx);
        originalRequest.baseURL = SERVER_ENDPOINTS[nextIdx];
        originalRequest._explicitBaseUrl = true;
        return api(originalRequest);
      }

      // Every configured endpoint was tried and failed
      setServerOutageState(true);
    }

    const reqUrl = originalRequest?.url || '';
    const isEmailEndpoint = reqUrl.includes('/email/');
    if (status === 401 && !isEmailEndpoint && !reqUrl.includes('/auth/login')) {
      clearStoredToken();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export function getApiError(err, fallback = 'Something went wrong') {
  if (!err?.response && (err?.message?.includes('Network Error') || err?.code === 'ECONNABORTED')) {
    return 'All servers are currently down. Please try again later.';
  }
  if (err?.response?.status === 502 || err?.response?.status === 503 || err?.response?.status === 504) {
    return err?.response?.data?.message || 'Service temporarily unavailable. Please try again.';
  }
  return err?.response?.data?.message || err?.message || fallback;
}

export default api;
