'use strict';

/**
 * Firebase Integration Module
 * Handles Firebase Authentication (anonymous) and Storage operations
 * for the NomadGen Studio application.
 */

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCm9fMcbhiPwy7xmZCjO8V83uaZNScES64',
  authDomain: 'beatrice-os.firebaseapp.com',
  databaseURL: 'https://beatrice-os-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'beatrice-os',
  storageBucket: 'beatrice-os.firebasestorage.app',
  messagingSenderId: '112636717363',
  appId: '1:112636717363:web:202bf0eb68ed80acb93646',
  measurementId: 'G-Q82BHFCNZT'
};

let firebaseAuthUser = null;
let firebaseApp = null;
let firebaseAuth = null;

/**
 * Initialize Firebase app and authenticate anonymously
 * @returns {Promise<Object|null>} Firebase auth user or null if unavailable
 */
async function initializeFirebase() {
  try {
    if (typeof window === 'undefined') return null;

    const [{ getApps, initializeApp }, { getAuth, signInAnonymously, onAuthStateChanged }] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js')
    ]);

    firebaseApp = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    firebaseAuth = getAuth(firebaseApp);

    await signInAnonymously(firebaseAuth).catch(() => {});
    firebaseAuthUser = firebaseAuth.currentUser;

    onAuthStateChanged(firebaseAuth, (user) => {
      firebaseAuthUser = user;
      const statusEl = document.getElementById('firebaseAuth');
      if (statusEl) {
        statusEl.textContent = user
          ? `Firebase · anonymous session (${user.uid.slice(0, 8)}…)`
          : 'Firebase · anonymous auth unavailable';
      }
    });

    return firebaseAuthUser;
  } catch (error) {
    console.warn('Firebase auth unavailable:', error.message);
    return null;
  }
}

/**
 * Get current Firebase auth user
 * @returns {Object|null} Current auth user
 */
function getFirebaseAuthUser() {
  return firebaseAuthUser;
}

/**
 * Get Firebase config
 * @returns {Object} Firebase web config
 */
function getFirebaseConfig() {
  return FIREBASE_CONFIG;
}

/**
 * Upload media to Firebase Storage via local bridge
 * @param {Object} run - Run object with storageId
 * @param {string} slot - Storage slot name (e.g., 'ref-1', 'clip-1', 'draft', 'final')
 * @param {Blob} blob - Media blob to upload
 * @param {string} label - Human-readable label for logging
 * @returns {Promise<Object|null>} Upload result or null on failure
 */
async function firebasePersist(run, slot, blob, label) {
  if (!run || !blob?.size) return null;
  run.storage = run.storage || {};

  const filename = `${slot}.${mediaExtension(blob)}`;
  const id = runStorageId(run);
  const prior = run.storage[slot];

  if (prior?.url && prior.size === blob.size && prior.name === `runs/${id}/${filename}`) {
    return prior;
  }

  const meta = { run: id, slot, label: label || slot, contentType: blob.type || 'application/octet-stream' };

  try {
    const response = await fetch('/firebase/upload?name=' + encodeURIComponent(`runs/${id}/${filename}`), {
      method: 'POST',
      headers: {
        'X-NomadGen': '1',
        'Content-Type': blob.type || 'application/octet-stream',
        'X-Nomad-Meta': JSON.stringify(meta)
      },
      body: blob,
      cache: 'no-store'
    });

    if (!response.ok) {
      let text = await response.text();
      try { text = JSON.parse(text).error || text } catch {}
      throw new Error(`HTTP ${response.status}: ${String(text).slice(0, 400)}`);
    }

    const saved = await response.json();
    run.storage[slot] = saved;
    console.log(`Firebase · ${label || slot} saved · ${saved.gs}`);
    return saved;
  } catch (error) {
    run.storage[slot] = { error: error.message, size: blob.size, at: Date.now() };
    console.warn(`Firebase save failed for ${label || slot}:`, error.message);
    return null;
  }
}

/**
 * Sync all generated media for a run to Firebase Storage
 * @param {Object} run - Run object
 * @returns {Promise<void>}
 */
async function firebaseSync(run) {
  if (!run || run.storageBusy) return;
  run.storageBusy = true;

  try {
    for (let i = 0; i < (run.refs || []).length; i++) {
      const blob = run.refs?.[i]?.blob;
      if (blob?.size && !run.storage?.['ref-' + (i + 1)]?.url) {
        await firebasePersist(run, 'ref-' + (i + 1), blob, 'reference ' + (i + 1));
      }
    }
    for (let i = 0; i < (run.clips || []).length; i++) {
      const blob = run.clips?.[i]?.blob;
      if (blob?.size && !run.storage?.['clip-' + (i + 1)]?.url) {
        await firebasePersist(run, 'clip-' + (i + 1), blob, 'clip ' + (i + 1));
      }
    }
    if (run.visualBlob?.size && !run.storage?.draft?.url) {
      await firebasePersist(run, 'draft', run.visualBlob, 'visual draft');
    }
    if (run.finalBlob?.size && !run.storage?.final?.url) {
      await firebasePersist(run, 'final', run.finalBlob, 'final commercial');
    }
  } finally {
    run.storageBusy = false;
  }
}

/**
 * Render Firebase link in UI
 * @param {HTMLElement} parent - Parent element to append link
 * @param {Object} entry - Storage entry
 * @param {string} label - Link label
 */
function firebaseLink(parent, entry, label) {
  if (entry?.url) {
    const a = document.createElement('a');
    a.textContent = `Firebase · ${label}`;
    a.href = entry.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.className = 'firebase-link';
    parent.append(a);
  } else if (entry?.error) {
    parent.append(el('small', 'Firebase save failed · ' + String(entry.error).slice(0, 180), 'error'));
  }
}

/**
 * Get file extension from blob MIME type
 * @param {Blob} blob - Media blob
 * @param {string} name - Optional filename
 * @returns {string} File extension
 */
function mediaExtension(blob, name = '') {
  const type = String(blob?.type || '').toLowerCase();
  if (type.includes('png')) return 'png';
  if (type.includes('jpeg') || type.includes('jpg')) return 'jpg';
  if (type.includes('webp')) return 'webp';
  if (type.includes('quicktime')) return 'mov';
  if (type.includes('mp4') || type.includes('video')) return 'mp4';
  if (type.includes('wav')) return 'wav';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  const m = String(name).match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : 'bin';
}

/**
 * Get or create storage ID for a run
 * @param {Object} run - Run object
 * @returns {string} Storage ID
 */
function runStorageId(run) {
  return run.storageId = run.storageId || (run.id || (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)));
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
    initializeFirebase,
    getFirebaseAuthUser,
    getFirebaseConfig,
    firebasePersist,
    firebaseSync,
    firebaseLink,
    mediaExtension,
    runStorageId,
    FIREBASE_CONFIG
  };
}