const DEFAULT_CONFIG = {
  apiBaseUrl: '',
  wsBaseUrl: '',
};

let cachedConfig = { ...DEFAULT_CONFIG };

function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

/**
 * Load runtime backend URLs from ./config.json (relative to the deployed subpath).
 * Falls back to same-origin relative URLs when fields are empty or missing.
 */
export async function loadRuntimeConfig() {
  try {
    const res = await fetch('./config.json', { cache: 'no-store' });
    if (res.ok) {
      const parsed = await res.json();
      cachedConfig = {
        apiBaseUrl: normalizeBaseUrl(parsed?.apiBaseUrl),
        wsBaseUrl: normalizeBaseUrl(parsed?.wsBaseUrl),
      };
    }
  } catch {
    cachedConfig = { ...DEFAULT_CONFIG };
  }

  if (typeof window !== 'undefined') {
    window.__POC_CONFIG__ = cachedConfig;
  }
  return cachedConfig;
}

export function getApiBaseUrl() {
  if (typeof window !== 'undefined' && window.__POC_CONFIG__?.apiBaseUrl !== undefined) {
    return normalizeBaseUrl(window.__POC_CONFIG__.apiBaseUrl);
  }
  return cachedConfig.apiBaseUrl;
}

export function getWsBaseUrl() {
  if (typeof window !== 'undefined' && window.__POC_CONFIG__?.wsBaseUrl !== undefined) {
    return normalizeBaseUrl(window.__POC_CONFIG__.wsBaseUrl);
  }
  return cachedConfig.wsBaseUrl;
}

/**
 * Build an API URL against the configured backend or same-origin /api.
 */
export function buildApiUrl(path) {
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const base = getApiBaseUrl();
  return base ? `${base}/api/${cleanPath}` : `/api/${cleanPath}`;
}
