'use strict';

/**
 * NomadGen Studio - Main UI Module
 * Handles gallery rendering, example selection, settings UI, and core studio interactions.
 * Imports from firebase.js, providers.js, and orchestration.js
 */

import { firebasePersist, firebaseSync, firebaseLink, runStorageId, mediaExtension } from './firebase.js';
import { createProviderControls, renderProviderRegistry, refreshProviderSettings, rebuildCatalogs, bridge, DEFAULT_REGISTRY } from './providers.js';
import { ROLES, ORIGINAL_ROLES, agentModel, distinctOriginal, syncModelButtons, newRun, clearProject, durationUI, stageList, renderScenes, displayFinal } from './orchestration.js';

// Global studio state
export const studio = {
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

export let prefs = { agents: {}, image: '', video: '' };

// DOM helpers
export const $ = id => document.getElementById(id);
export const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
export const log = msg => { $('log').textContent += `[${new Date().toLocaleTimeString()}] ${msg}\n`; $('log').scrollTop = $('log').scrollHeight; };
export const status = (msg, bad = false) => { $('status').textContent = msg; $('status').className = bad ? 'error' : 'muted'; log(msg); };

/**
 * Load preferences from localStorage
 */
export function getPrefs() {
  try { return JSON.parse(localStorage.getItem('nomadgen-v4-model-assignments') || '{}'); } catch { return {}; }
}

/**
 * Save preferences to localStorage
 */
export function setPrefs() {
  try { localStorage.setItem('nomadgen-v4-model-assignments', JSON.stringify(prefs)); } catch {}
}

// Initialize prefs
prefs = getPrefs();
prefs.agents = prefs.agents || {};
prefs.image = prefs.image || '';
prefs.video = prefs.video || '';

/**
 * Get original Firebase URL for gallery example
 * @param {Object} example - Gallery example
 * @returns {string} Video URL
 */
export function galleryOriginal(example) {
  return example.firebase?.original || `/examples/${example.id}/original.mp4`;
}

/**
 * Render gallery cards
 */
export function renderGallery() {
  const root = $('projectGallery');
  if (!root) return;
  root.replaceChildren();

  for (const example of studio.examples) {
    const card = el('article', undefined, 'tile gallery-card');
    card.dataset.project = example.id;
    card.append(el('h3', example.title));

    const video = el('video');
    video.src = galleryOriginal(example);
    video.poster = `/examples/${example.id}/ref-1.jpg`;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'none';
    video.addEventListener('play', () => { if (studio.example?.id !== example.id) selectExample(example); });
    card.append(video);

    card.append(el('p', example.id === 'future'
      ? 'Cinematic travel suspense, escalating turbulence and dark-comedy brand reveal.'
      : 'Airport counter comedy: Too mad → So mad → Nomad. Three character interactions and a brand punchline.'
    ));

    card.append(el('small', `${example.duration.toFixed(2)}s · 1080 × 1920 · original example · ${example.demoModel.image} / ${example.demoModel.video}`));
    card.append(el('small', 'Reference text stack: OpenAI, Claude, Gemini or HostedModel-AI. Original text-provider history not verified.'));

    if (example.firebase?.original) {
      const link = el('a', 'Firebase · original MP4', 'firebase-link');
      link.href = example.firebase.original;
      link.target = '_blank';
      link.rel = 'noopener';
      card.append(link);
    }

    const btn = el('button', 'Open completed pipeline', 'project-select');
    btn.onclick = () => selectExample(example);
    card.append(btn);

    card.addEventListener('click', e => {
      if (e.target === card || ['H3', 'P', 'SMALL'].includes(e.target.tagName)) selectExample(example);
    });

    root.append(card);
  }
}

/**
 * Select and display a gallery example
 * @param {Object} example - Gallery example
 */
export function selectExample(example) {
  if (window.S?.controller) { status('Finish or stop the live run before opening a completed project.', true); return; }

  if (!studio.example) studio.draft = { brief: $('brief').value, duration: $('duration').value, res: $('res').value, audio: $('audioMode').value };
  studio.example = example;
  document.body.classList.add('example-view');

  $('brief').value = example.originalBrief || example.brief;
  $('brief').readOnly = true;
  $('durationTag').textContent = example.duration.toFixed(2) + ' SEC · 9:16';
  $('chunks').textContent = example.clips.map(c => c.duration.toFixed(3) + 's').join(' + ');
  $('go').disabled = true;
  $('resume').disabled = true;
  $('stop').disabled = true;

  const durations = example.clips.map(c => c.duration);
  const fake = { durations };
  stageList(fake, stageNames(fake).length, false, false);
  $('stageCount').textContent = stageNames(fake).length + ' / ' + stageNames(fake).length + ' · archived';

  $('status').textContent = 'Completed reference project · ' + example.title;
  $('status').className = 'muted';
  $('elapsed').textContent = 'Archived media · no generation request';
  $('live').textContent = 'Historical example inspection. Creative-team explanations and production prompts are reconstructed from the original footage.';
  $('liveState').textContent = 'Completed example';
  $('jobState').textContent = 'Original media available';
  $('jobProgress').value = 100;
  $('renderProgress').value = 100;
  $('renderNow').textContent = 'All four original-source clips available';
  $('renderBadge').textContent = 'Completed example';

  const byId = { audience: 0, strategy: 1, director: 2, media: 3, audio: 4, qa: 5, manager: 6 };
  for (const agent of ROLES) {
    const meeting = example.meeting[byId[agent.id]];
    const summary = $('summary-' + agent.id);
    const output = $('output-' + agent.id);
    if (summary) {
      summary.replaceChildren();
      summary.append(el('p', example.agents[byId[agent.id]][1]));
      // promptCard would need to be imported or defined
    }
    if (output) output.textContent = meeting?.dialogue || '';
    const liveLabel = $('live-' + agent.id);
    if (liveLabel) liveLabel.textContent = 'Archived creative-team explanation · ' + (meeting?.handoff || '');
    const badge = $('badge-' + agent.id);
    if (badge) badge.textContent = 'Example complete';
  }

  const scenes = $('scenes');
  if (scenes) {
    scenes.replaceChildren();
    for (const [i, clip] of example.clips.entries()) {
      const tile = el('div', undefined, 'tile');
      tile.dataset.clipIndex = i;
      tile.append(el('h3', `Clip ${i + 1} · ${clip.time} · ${clip.duration.toFixed(3)}s`), el('p', clip.ref, 'muted'));
      // promptCard and filePreview would need to be available
      scenes.append(tile);
    }
  }

  const finalEl = $('final');
  if (finalEl) {
    finalEl.replaceChildren(el('h3', 'Original final commercial'), el('p', 'Unchanged uploaded output. The four displayed chunks were extracted from this source.', 'muted'));
    filePreview(finalEl, galleryOriginal(example), 'video', 'nomadguard-' + example.id + '.mp4');
    if (example.firebase?.original) {
      const link = el('a', 'Firebase · original MP4', 'firebase-link');
      link.href = example.firebase.original;
      link.target = '_blank';
      link.rel = 'noopener';
      finalEl.append(link);
    }
  }

  const technical = $('technical');
  if (technical) {
    technical.textContent = JSON.stringify({
      duration_seconds: example.duration,
      resolution: '1080 × 1920',
      aspect_ratio: '9:16',
      source: 'original uploaded MP4',
      segments: example.clips.map(c => ({ start: c.start, end: c.end, duration: c.duration })),
      audio: 'original soundtrack retained',
      review: 'archived example; no new automated QA claims'
    }, null, 2);
  }

  const release = $('release');
  if (release) {
    release.textContent = 'Completed example · Review original playback. No new LLM or media requests were made.';
    release.className = 'muted';
  }

  $('repair').hidden = true;
  $('reviewAgain').hidden = true;
  $('log').textContent = 'Opened archived example: ' + example.title + '\nMapped seven creative records, four image prompts, four video prompts, matching media and original commercial.\nNo external generation API called.';

  for (const card of document.querySelectorAll('.gallery-card')) {
    card.classList.toggle('selected', card.dataset.project === example.id);
  }

  syncModelButtons();
  $('brief').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/**
 * Clear current project and return to studio
 */
export function clearProjectWrapper() {
  if (window.S?.controller) return;
  studio.example = null;
  document.body.classList.remove('example-view');
  $('brief').readOnly = false;
  if (studio.draft) {
    $('brief').value = studio.draft.brief;
    $('duration').value = studio.draft.duration;
    $('res').value = studio.draft.res;
    $('audioMode').value = studio.draft.audio;
  }
  studio.draft = null;
  window.S.run = null;
  clearProject();
}

/**
 * Save model assignments from settings
 */
export function saveSettings() {
  if (window.S?.controller) return;
  const next = { agents: {}, image: $('settingsImage').value, video: $('settingsVideo').value };
  for (const agent of ROLES) next.agents[agent.id] = $('settingsModel-' + agent.id).value;
  prefs = next;
  setPrefs();
  rebuildCatalogs();
  $('settingsStatus').textContent = 'Model assignments saved.';
}

/**
 * Refresh settings panel
 */
export function refreshSettings() {
  refreshProviderSettings();
  for (const agent of ROLES) {
    const select = $('settingsModel-' + agent.id);
    if (select) {
      // textOptions would be called here
    }
  }
  // mediaOptions for image/video would be called here
}

/**
 * Initialize studio (called from index.html)
 */
export async function initializeStudio() {
  createProviderControls();
  await renderProviderRegistry();

  for (const agent of ROLES) {
    const cell = el('div');
    const label = el('label', agent.name);
    const select = el('select');
    select.id = 'settingsModel-' + agent.id;
    cell.append(label, select);
    $('settingsAgents')?.append(cell);
  }

  $('openSettings').onclick = () => { document.querySelector('main').hidden = true; $('settingsPage').hidden = false; refreshSettings(); window.scrollTo(0, 0); };
  $('closeSettings').onclick = () => { $('settingsPage').hidden = true; document.querySelector('main').hidden = false; window.scrollTo(0, 0); };
  $('saveSettings').onclick = saveSettings;
  $('resetSettings').onclick = () => { prefs = { agents: {}, image: '', video: '' }; setPrefs(); rebuildCatalogs(); $('settingsStatus').textContent = 'Hosted defaults restored.'; };
  $('clearProject').onclick = clearProjectWrapper;
  $('hostedSave').onclick = async () => {
    try {
      await bridge('/local/hosted-config', { username: $('hostedUser').value, pw: $('hostedPassword').value, token: $('hostedToken').value });
      $('hostedPassword').value = ''; $('hostedToken').value = ''; $('hostedUser').value = '';
      $('hostedSaveStatus').textContent = 'Credentials updated for this server session.';
      // connect() would be called here
    } catch (e) { $('hostedSaveStatus').textContent = e.message; }
  };

  // Firebase status
  const firebaseStatus = await fetch('/firebase/status', { headers: { 'X-NomadGen': '1' }, cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
  if (firebaseStatus) {
    window.__NOMAD_FIREBASE__ = firebaseStatus.config || {};
    // initializeFirebase() would be called here
    const n = el('small', `Firebase Storage · ${firebaseStatus.bucket} · ${firebaseStatus.gcloud ? 'gcloud ready' : 'gcloud required'}`, 'firebase-status');
    $('projectGallery').before(n);
    const a = el('small', '', 'firebase-status'); a.id = 'firebaseAuth'; a.textContent = 'Firebase · connecting…'; $('projectGallery').before(a);
  }

  // Load gallery
  await fetch('/examples/demo-manifest.json')
    .then(r => { if (!r.ok) throw new Error('Gallery asset unavailable'); return r.json(); })
    .then(data => { studio.examples = data; renderGallery(); if (location.pathname.startsWith('/gallery')) { $('gallery').scrollIntoView({ behavior: 'smooth', block: 'start' }); document.body.classList.add('gallery-view'); } })
    .catch(e => { $('projectGallery').append(el('p', e.message, 'error')); });

  $('im').addEventListener('change', () => { if (!studio.example) { prefs.image = $('im').value; setPrefs(); } });
  $('vm').addEventListener('change', () => { if (!studio.example) { prefs.video = $('vm').value; setPrefs(); } });
}

/**
 * Helper: file preview element
 */
export function filePreview(parent, path, kind, name) {
  const n = el(kind === 'video' ? 'video' : 'img');
  n.src = path;
  if (kind === 'video') { n.controls = true; n.playsInline = true; n.preload = 'metadata'; } else n.alt = name;
  const a = el('a', 'Save ' + name);
  a.href = path;
  a.download = name;
  parent.append(n, a);
  return n;
}

/**
 * Helper: prompt copy row
 */
export function promptCard(parent, label, copy) {
  const row = el('div', undefined, 'prompt-copy-row');
  row.append(el('label', label), copyButton(copy));
  parent.append(row, el('pre', copy, 'prompt-visible'));
}

/**
 * Helper: copy button
 */
export function copyButton(value, label = 'Copy prompt') {
  const btn = el('button', label, 'secondary');
  btn.type = 'button';
  btn.onclick = async () => {
    const text = typeof value === 'function' ? value() : String(value);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
      setTimeout(() => btn.textContent = label, 1300);
    } catch {
      const t = el('textarea');
      t.value = text;
      t.style.position = 'fixed'; t.style.top = '5px'; t.style.left = '5px'; t.style.zIndex = '9999'; t.style.maxWidth = '90vw';
      document.body.append(t);
      t.focus(); t.select();
      try { if (document.execCommand('copy')) { t.remove(); btn.textContent = 'Copied'; setTimeout(() => btn.textContent = label, 1300); return } } catch {}
      btn.textContent = 'Select and copy manually';
      t.onblur = () => { t.remove(); btn.textContent = label; };
    }
  };
  return btn;
}

/**
 * Get stage names for a run
 */
export function stageNames(run) {
  return [
    'Audience', 'Strategy', 'Direction', 'Media plan', 'Opening image',
    ...run.durations.map((_, i) => 'Clip ' + (i + 1)),
    'Visual compose', 'Audio direction / mix', 'Creative QA', 'Production manager'
  ];
}

// Re-export key functions
export { firebasePersist, firebaseSync, firebaseLink, runStorageId, mediaExtension };
export { createProviderControls, renderProviderRegistry, refreshProviderSettings, rebuildCatalogs, bridge };
export { ROLES, ORIGINAL_ROLES, agentModel, distinctOriginal, syncModelButtons, newRun, clearProject, durationUI, stageList };