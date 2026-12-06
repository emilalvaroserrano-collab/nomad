'use strict';

/**
 * Orchestration Module
 * Core seven-agent orchestration logic for NomadGen Studio.
 * Handles model selection, session management, agent prompts, and pipeline execution.
 */

const ROLES = [
  { id: 'audience', name: 'Audience Intelligence', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'strategy', name: 'Creative Strategy', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'director', name: 'Creative Director', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'media', name: 'Generative Media Engineer', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'audio', name: 'Audio & SFX Director', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'qa', name: 'Creative QA', preferences: ['deepseek-v4.1-flash-free'] },
  { id: 'manager', name: 'Final Production Manager', preferences: ['deepseek-v4.1-flash-free'] }
];

const ORIGINAL_ROLES = ROLES.slice(0, 5);
const AGENT_CHOICES = {};

const EFFORT_CHOICES = new Map();

/**
 * Get agent model based on preferences and availability
 * @param {string} agentId - Agent ID
 * @returns {Object|null} Selected model
 */
function agentModel(agentId) {
  const choice = AGENT_CHOICES[agentId];
  if (!choice) return null;
  const model = window.S?.models?.find(x =>
    modelKey(x) === choice.key &&
    usable(x) &&
    (freeOC(x) || (isCloudText(x) && x.adapter))
  );
  return model ? { ...model, _effort: choice.effort || '' } : null;
}

/**
 * Check if five core roles use distinct models
 * @returns {boolean}
 */
function distinctOriginal() {
  const list = ORIGINAL_ROLES.map(a => agentModel(a.id));
  return list.every(Boolean) && new Set(list.map(modelKey)).size === ORIGINAL_ROLES.length;
}

/**
 * Get model reference for session
 * @param {Object} model - Model object
 * @returns {Object} Session reference
 */
function sessionRef(model) {
  const ref = modelRef(model);
  if (model._effort) {
    if (!modelEfforts(model).includes(model._effort)) {
      throw new Error('Selected effort is not supported by this model');
    }
    ref.variant = model._effort;
  }
  return ref;
}

/**
 * Get model reference (provider + id)
 * @param {Object} model - Model object
 * @returns {Object} Model reference
 */
function modelRef(model) {
  return { providerID: model.providerID, id: model.id || model.modelID };
}

/**
 * Check if model is usable
 * @param {Object} model - Model object
 * @returns {boolean}
 */
function usable(model) {
  return model.enabled !== false && !['deprecated', 'disabled', 'inactive'].includes(String(model.status || '').toLowerCase());
}

/**
 * Get model effort variants
 * @param {Object} model - Model object
 * @returns {Array<string>} Effort variants
 */
function modelEfforts(model) {
  if (!model) return [];
  const variants = model.variants;
  let ids = Array.isArray(variants)
    ? variants.filter(v => typeof v === 'string' || (v && v.enabled !== false && v.disabled !== true)).map(v => typeof v === 'string' ? v : v.id || v.name)
    : variants && typeof variants === 'object'
      ? Object.entries(variants).filter(([k, v]) => v !== false && v?.disabled !== true && v?.enabled !== false).map(([k]) => k)
      : [];
  ids = ids.filter(x => typeof x === 'string' && x.trim() && x !== 'default');
  if (variants == null && modelKey(model) === 'opencode/deepseek-v4.1-flash-free') ids.push('max');
  const order = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'maximum', 'extra_high'];
  const rank = x => { const n = order.indexOf(x.toLowerCase()); return n < 0 ? order.length : n };
  return [...new Set(ids)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * Render effort selector for a model
 * @param {Object} model - Model object
 * @param {HTMLSelectElement} select - Select element
 */
function renderEffort(model, select) {
  const levels = modelEfforts(model);
  const key = model ? modelKey(model) : '';
  const old = EFFORT_CHOICES.get(key);
  const initial = key === 'opencode/deepseek-v4.1-flash-free' && levels.includes('max') ? 'max' : '';
  const value = old !== undefined && (old === '' || levels.includes(old)) ? old : initial;

  select.replaceChildren(
    new Option('Default (model)', ''),
    ...levels.map(id => new Option(id.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()), id))
  );
  select.value = value;
  if (model) EFFORT_CHOICES.set(key, value);
  select.disabled = !model || !levels.length || !!window.S?.controller;

  const hint = document.getElementById('effortHint');
  if (hint) {
    hint.textContent = !model
      ? 'Choose a model to see supported effort levels.'
      : levels.length
        ? `Effort: ${value || 'model default'} · ${levels.length} supported variant${levels.length === 1 ? '' : 's'}.`
        : 'This model has no listed effort variants; provider default is used.';
  }
}

/**
 * Get selected model config with effort
 * @returns {Object|null} Selected model config
 */
function selectedConfig() {
  const model = selectedModel();
  return model ? { ...model, _effort: document.getElementById('effort').value } : null;
}

/**
 * Get currently selected model from UI
 * @returns {Object|null} Selected model
 */
function selectedModel() {
  return window.S?.models?.find(m => modelKey(m) === document.getElementById('llm').value && usable(m));
}

/**
 * Calculate segment durations for ad
 * @param {number} total - Total duration in seconds
 * @returns {Array<number>} Segment durations
 */
function segments(total) {
  const n = Math.ceil(total / 5);
  const q = Math.floor(total / n);
  const rem = total % n;
  return Array.from({ length: n }, (_, i) => q + (i < rem ? 1 : 0));
}

/**
 * Get time range string for segment
 * @param {Object} run - Run object
 * @param {number} index - Segment index
 * @returns {string} Time range
 */
function range(run, index) {
  const start = run.durations.slice(0, index).reduce((x, y) => x + y, 0);
  return `${start}–${start + run.durations[index]}s`;
}

/**
 * Update duration UI elements
 * @returns {void}
 */
function durationUI() {
  const duration = Number(document.getElementById('duration').value);
  const segmentList = segments(duration);
  document.getElementById('durationTag').textContent = duration + ' SEC · 9:16';
  document.getElementById('chunks').textContent = segmentList.join(' + ') + ' seconds';
  document.getElementById('go').textContent = `Generate ${duration}-second ad`;
  if (!window.S?.run) renderScenes({ durations: segmentList });
}

/**
 * Get stage names for pipeline
 * @param {Object} run - Run object
 * @returns {Array<string>} Stage names
 */
function stageNames(run) {
  return [
    'Audience', 'Strategy', 'Direction', 'Media plan', 'Opening image',
    ...run.durations.map((_, i) => 'Clip ' + (i + 1)),
    'Visual compose', 'Audio direction / mix', 'Creative QA', 'Production manager'
  ];
}

/**
 * Update stage list UI
 * @param {Object} run - Run object
 * @param {number} n - Current stage number
 * @param {boolean} failed - Whether stage failed
 * @param {boolean} scroll - Whether to scroll
 * @returns {void}
 */
function stageList(run, n, failed = false, scroll = true) {
  window.S.visibleStage = failed ? -1 : n;
  queueMicrotask(syncActiveLoaders);

  const names = stageNames(run);
  const compose = 5 + run.durations.length;
  const rolesAt = {
    audience: 0, strategy: 1, director: 2, media: 3,
    audio: compose + 1, qa: compose + 2, manager: compose + 3
  };

  const stagesEl = document.getElementById('stages');
  stagesEl.replaceChildren(...names.map((name, i) =>
    el('span', name, 'stage-pill' + (i < n ? ' done' : i === n ? (failed ? ' failed' : ' active') : ''))
  ));

  const progressEl = document.getElementById('progress');
  progressEl.max = names.length;
  progressEl.value = n;
  document.getElementById('stageCount').textContent = n + ' / ' + names.length + ' stages';

  for (const [id, i] of Object.entries(rolesAt)) {
    markCard(id, n > i ? 'complete' : n === i ? (failed ? 'failed' : 'active') : 'pending');
  }

  const renderStage = document.getElementById('renderStage');
  renderStage.classList.toggle('active', n >= 4 && n < compose && !failed);
  renderStage.classList.toggle('complete', n >= compose);
  renderStage.classList.toggle('failed', failed && n >= 4 && n < compose);
  document.getElementById('renderBadge').textContent = n >= compose ? 'Rendered' : n >= 4 ? (failed ? 'Stopped' : 'Rendering') : 'Pending';

  const exportStage = document.getElementById('exportStage');
  exportStage.classList.toggle('active', n === compose && !failed);
  exportStage.classList.toggle('failed', n === compose && failed);
  exportStage.classList.toggle('complete', n > compose);

  if (scroll && !failed && n !== run.lastScroll) {
    run.lastScroll = n;
    const id = n < 4 ? 'agent-' + ROLES[n].id
      : n < compose ? 'renderStage'
      : n === compose ? 'exportStage'
      : n === compose + 1 ? 'agent-audio'
      : n === compose + 2 ? 'agent-qa'
      : n === compose + 3 ? 'agent-manager'
      : 'releaseStage';
    document.getElementById(id)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start'
    });
  }
}

/**
 * Mark agent card with status
 * @param {string} agentId - Agent ID
 * @param {string} status - Status (pending/active/complete/failed)
 * @returns {void}
 */
function markCard(agentId, status) {
  const badge = document.getElementById('badge-' + agentId);
  const card = document.getElementById('agent-' + agentId);
  if (badge) badge.textContent = status.charAt(0).toUpperCase() + status.slice(1);
  if (card) {
    card.classList.remove('active', 'complete', 'failed');
    if (status !== 'pending') card.classList.add(status);
  }
}

/**
 * Show live output in UI
 * @param {string} text - Output text
 * @param {string} caption - Status caption
 * @returns {void}
 */
function showLive(text, caption) {
  if (window.S?.controller) updateActiveLabels(caption);
  if (window.S?.activeRole) {
    const output = document.getElementById('output-' + window.S.activeRole);
    const label = document.getElementById('live-' + window.S.activeRole);
    if (label) label.textContent = caption;
    if (output && text !== undefined) {
      output.textContent = text;
      output.scrollTop = output.scrollHeight;
    }
  }
  const liveState = document.getElementById('liveState');
  if (liveState) liveState.textContent = caption;
  const liveEl = document.getElementById('live');
  if (liveEl && text !== undefined && liveEl.textContent !== text) {
    liveEl.textContent = text;
    liveEl.scrollTop = liveEl.scrollHeight;
  }
}

/**
 * Update active labels during processing
 * @param {string} caption - Status caption
 * @returns {void}
 */
function updateActiveLabels(caption) {
  // Implementation in studio.js
}

/**
 * Sync model buttons state
 * @returns {void}
 */
function syncModelButtons() {
  const allowed = window.S?.connected && !window.S?.controller &&
    ROLES.every(a => !!agentModel(a.id)) && distinctOriginal();

  document.getElementById('go').disabled = !allowed || !document.getElementById('im').value || !document.getElementById('vm').value;
  document.getElementById('probe').disabled = true;

  for (const id of ['llm', 'im', 'vm']) {
    document.getElementById(id).disabled = !!window.S?.controller;
    document.getElementById(id + 'Search').disabled = !!window.S?.controller;
  }

  for (const id of ['res', 'duration', 'brief', 'narr', 'knowledge', 'audioMode', 'audioFile']) {
    document.getElementById(id).disabled = !!window.S?.controller;
  }

  for (const agent of ROLES) {
    document.getElementById('model-' + agent.id).disabled = !!window.S?.controller;
    document.getElementById('effort-' + agent.id).disabled = !!window.S?.controller || !modelEfforts(agentModel(agent.id)).length;
    document.getElementById('test-' + agent.id).disabled = !!window.S?.controller || !window.S?.connected || !agentModel(agent.id);
  }

  document.getElementById('resume').disabled = !window.S?.connected || !window.S?.run || !!window.S?.run?.done || !!window.S?.controller;
  document.getElementById('repair').disabled = !!window.S?.controller;
  document.getElementById('reviewAgain').disabled = !!window.S?.controller;
}

/**
 * Create new run object
 * @returns {Object} New run
 */
function newRun() {
  const duration = Number(document.getElementById('duration').value);
  const run = {
    id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    storageId: '',
    storage: {},
    brief: document.getElementById('brief').value,
    duration,
    durations: segments(duration),
    width: Number(document.getElementById('res').value.split('x')[0]),
    height: Number(document.getElementById('res').value.split('x')[1]),
    fps: 30,
    native: isCloudMedia(window.chosen?.vm),
    narr: false,
    audioMode: document.getElementById('audioMode').value,
    knowledgeRef: document.getElementById('knowledge').value,
    results: {},
    calls: {},
    stage: 0,
    done: false,
    lastScroll: -1,
    configs: {},
    repairPrompt: '',
    repairResponseId: null
  };

  run.storageId = run.id;
  run.storage = {};
  run.native = isCloudMedia(window.chosen?.vm);
  if (run.native) {
    run.narr = true;
    run.audioMode = 'native';
    run.fps = 30;
  }

  return run;
}

/**
 * Validate role output against schema
 * @param {string} roleId - Role ID
 * @param {Object} data - Output data
 * @param {Object} run - Run object
 * @returns {Object} Validated data
 */
function validateRole(roleId, data, run) {
  // Schema validation happens per-role in the main orchestration
  return data;
}

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ROLES,
    ORIGINAL_ROLES,
    AGENT_CHOICES,
    EFFORT_CHOICES,
    agentModel,
    distinctOriginal,
    sessionRef,
    modelRef,
    usable,
    modelEfforts,
    renderEffort,
    selectedConfig,
    selectedModel,
    segments,
    range,
    durationUI,
    stageNames,
    stageList,
    markCard,
    showLive,
    updateActiveLabels,
    syncModelButtons,
    newRun,
    validateRole
  };
}