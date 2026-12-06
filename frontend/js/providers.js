'use strict';

/**
 * Provider Registry Module
 * Manages AI provider registry, model catalogs, and cloud provider connections.
 */

const PROVIDER_LABELS = { openai: 'OpenAI', claude: 'Claude', gemini: 'Gemini' };
const HOSTED_NAMES = { text: 'HostedModel-AI', image: 'HostedImagen', video: 'HostedVidgen' };

/**
 * Default extensible provider registry
 * 'adapter: true' means a live server-side generation route exists
 */
const DEFAULT_REGISTRY = [
  { id: 'hosted', label: 'HostedModel-AI', kind: 'text', adapter: true },
  { id: 'openai', label: 'OpenAI', kind: 'text', adapter: true },
  { id: 'claude', label: 'Claude', kind: 'text', adapter: true },
  { id: 'gemini', label: 'Google Gemini', kind: 'text', adapter: true },
  { id: 'grok', label: 'xAI Grok / Grok Imagine', kind: 'image', adapter: false },
  { id: 'veo', label: 'Google Veo', kind: 'video', adapter: true },
  { id: 'kling', label: 'Kling AI', kind: 'video', adapter: false },
  { id: 'seedance', label: 'ByteDance Seedance', kind: 'video', adapter: false },
  { id: 'hailuo', label: 'MiniMax Hailuo', kind: 'video', adapter: false },
  { id: 'wan', label: 'Wan Video', kind: 'video', adapter: false },
  { id: 'luma', label: 'Luma Ray', kind: 'video', adapter: false },
  { id: 'cartesia', label: 'Cartesia TTS', kind: 'audio', adapter: false }
];

const EXPECTED_MODELS = {
  image: ['Nano Banana 2.0', 'Nano Banana 2.1', 'Nano Banana 2 Lite', 'Nano Banana Pro', 'Nano Banana'],
  video: ['Gemini Omni 1.2 Flash', 'Gemini Omni 1.1 Flash', 'Gemini Omni Flash Preview', 'Veo 3.1', 'Veo 3.1 Fast', 'Veo 3.0', 'Veo 2.0']
};

let studio = {
  hostedText: [],
  hostedMedia: [],
  catalogs: {},
  example: null,
  examples: [],
  connected: false,
  settingsOpen: false,
  hostedErrors: [],
  draft: null
};

let prefs = { agents: {}, image: '', video: '' };

/**
 * Check if model is cloud-based text model
 * @param {Object} model - Model object
 * @returns {boolean}
 */
function isCloudText(model) {
  return !!model && model.origin !== 'hosted' && cloudProvider(model.providerID);
}

/**
 * Check if model ID is cloud media (Gemini)
 * @param {string} id - Model ID
 * @returns {boolean}
 */
function isCloudMedia(id) {
  return typeof id === 'string' && id.startsWith('gemini/');
}

/**
 * Check if provider is a known cloud provider
 * @param {string} provider - Provider ID
 * @returns {boolean}
 */
function cloudProvider(provider) {
  return Object.hasOwn(PROVIDER_LABELS, provider);
}

/**
 * Get provider display label
 * @param {Object} model - Model object
 * @returns {string} Provider label
 */
function providerLabel(model) {
  return isCloudText(model) ? PROVIDER_LABELS[model.providerID] : HOSTED_NAMES.text;
}

/**
 * Check if model is free (hosted free tier)
 * @param {Object} model - Model object
 * @returns {boolean}
 */
function freeOC(model) {
  return model?.origin === 'hosted' && (model.free === true || model.isFree === true || model.pricing?.free === true);
}

/**
 * Normalize model reference key
 * @param {Object} model - Model object
 * @returns {string} Provider/model key
 */
function modelKey(model) {
  return model.providerID + '/' + (model.id || model.modelID);
}

/**
 * Bridge function for API calls to local server
 * @param {string} path - API path
 * @param {Object} body - Request body
 * @param {string} mode - Response mode
 * @param {AbortSignal} signal - Abort signal
 * @returns {Promise<Object>} Response data
 */
async function bridge(path, body, mode = 'json', signal) {
  const headers = { 'X-NomadGen': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    cache: 'no-store',
    redirect: 'error'
  });

  if (!response.ok) {
    let text = await response.text();
    try { text = JSON.parse(text).error || text } catch {}
    throw new Error(`HTTP ${response.status}: ${String(text).slice(0, 1000)}`);
  }

  return mode === 'blob' ? response.blob() : response.json();
}

/**
 * Load provider registry from server or use defaults
 * @returns {Promise<Array>} Provider registry
 */
async function loadProviderRegistry() {
  const list = [...DEFAULT_REGISTRY];
  try {
    const data = await bridge('/providers/registry');
    if (Array.isArray(data.providers) && data.providers.length) {
      list.splice(0, list.length, ...data.providers);
    }
  } catch (error) {
    console.warn('Provider registry fetch failed, using defaults:', error.message);
  }
  return list;
}

/**
 * Render provider registry in settings UI
 * @returns {Promise<void>}
 */
async function renderProviderRegistry() {
  const list = await loadProviderRegistry();
  const box = document.getElementById('providerRegistry');
  if (!box) return;
  box.replaceChildren();
  for (const provider of list) {
    const row = el('div', undefined, 'tile registry-row');
    row.append(
      el('strong', provider.label),
      el('small', `${provider.kind} · ${provider.adapter ? 'generation route implemented' : 'integration-ready · adapter + live validation pending'}`)
    );
    box.append(row);
  }
}

/**
 * Create provider control tiles for API key management
 * @returns {void}
 */
function createProviderControls() {
  const container = document.getElementById('keyPanels');
  if (!container) return;

  for (const provider of Object.keys(PROVIDER_LABELS)) {
    const tile = el('div', undefined, 'tile provider-tile');
    tile.append(el('h3', PROVIDER_LABELS[provider] + ' API'));

    const input = el('input');
    input.id = 'key-' + provider;
    input.type = 'password';
    input.autocomplete = 'new-password';
    input.placeholder = 'Enter ' + PROVIDER_LABELS[provider] + ' API key';

    const bar = el('div', undefined, 'bar');
    const testBtn = el('button', 'Validate & load models');
    const removeBtn = el('button', 'Disconnect', 'secondary');
    const status = el('small', 'API key required');
    status.id = 'providerStatus-' + provider;

    testBtn.onclick = async () => {
      testBtn.disabled = true;
      removeBtn.disabled = true;
      status.textContent = 'Validating account model catalog…';
      try {
        const data = await bridge('/providers/connect', { provider, key: input.value.trim() });
        studio.catalogs[provider] = { connected: true, keyConfigured: true, models: data.models };
        input.value = '';
        rebuildCatalogs();
      } catch (error) {
        status.textContent = 'Validation failed: ' + error.message;
        status.className = 'error';
      } finally {
        testBtn.disabled = false;
        removeBtn.disabled = false;
      }
    };

    removeBtn.onclick = async () => {
      try {
        const data = await bridge('/providers/disconnect', { provider });
        studio.catalogs = data.providers;
        rebuildCatalogs();
        input.value = '';
      } catch (error) {
        status.textContent = error.message;
      }
    };

    bar.append(testBtn, removeBtn, status);
    tile.append(input, bar);
    container.append(tile);
  }
}

/**
 * Refresh settings panel with current provider status
 * @returns {void}
 */
function refreshProviderSettings() {
  const hostedStatus = document.getElementById('hostedStatus');
  if (hostedStatus) {
    hostedStatus.textContent = `${studio.hostedText.length} hosted text models · ${studio.hostedMedia.filter(x => x.type === 'image').length} hosted image models · ${studio.hostedMedia.filter(x => x.type === 'video').length} hosted video models. ` +
      (studio.hostedErrors.length ? 'Some hosted services unavailable. Check credentials or service availability.' : '');
  }

  for (const provider of Object.keys(PROVIDER_LABELS)) {
    const data = studio.catalogs[provider];
    const statusEl = document.getElementById('providerStatus-' + provider);
    if (statusEl) {
      statusEl.textContent = data?.connected
        ? `${data.models.length} account models listed · ${data.models.filter(x => x.adapter).length} compatible with installed adapters`
        : data?.keyConfigured
          ? 'Key configured in server environment · Validate to list models'
          : 'API key required';
    }
  }
}

/**
 * Rebuild model catalogs from hosted and cloud providers
 * @returns {void}
 */
function rebuildCatalogs() {
  const cloud = Object.values(studio.catalogs).filter(p => p.connected).flatMap(p => p.models || []);
  const cloudText = cloud.filter(x => x.type === 'text').map(x => ({ ...x, origin: 'cloud' }));
  const cloudKeys = new Set(cloudText.map(modelKey));

  window.S.models = [
    ...studio.hostedText.filter(x => !cloudKeys.has(modelKey(x))),
    ...cloudText
  ];

  window.S.local = [
    ...studio.hostedMedia,
    ...cloud.filter(x => x.type === 'image' || x.type === 'video').map(x => ({
      ...x,
      origin: 'cloud',
      id: x.providerID + '/' + x.id,
      available: x.adapter !== false
    }))
  ];

  for (const [id, type, preference, fallback] of [
    ['im', 'image', prefs.image, 'flux2-klein-4b-mflux-q8'],
    ['vm', 'video', prefs.video, 'ltx-2.5-q4']
  ]) {
    const hosted = window.S.local.filter(m => m.type === type && !isCloudMedia(m.id) && m.available !== false);
    window.chosen[id] = preference || hosted.find(m => m.id === fallback)?.id || hosted[0]?.id || fallback;
  }

  window.S.connected = !!(window.S.models.length || window.S.local.length);
  renderAgentModels();
  renderModels('im');
  renderModels('vm');
  refreshSettings();
  syncModelButtons();
}

/**
 * Create DOM element helper
 * @param {string} tag - Tag name
 * @param {string|undefined} text - Text content
 * @param {string} cls - CSS class
 * @returns {HTMLElement} Created element
 */
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PROVIDER_LABELS,
    HOSTED_NAMES,
    DEFAULT_REGISTRY,
    EXPECTED_MODELS,
    isCloudText,
    isCloudMedia,
    cloudProvider,
    providerLabel,
    freeOC,
    modelKey,
    bridge,
    loadProviderRegistry,
    renderProviderRegistry,
    createProviderControls,
    refreshProviderSettings,
    rebuildCatalogs
  };
}