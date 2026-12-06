/**
 * NomadGen Studio Service Worker
 * Implements caching strategy for static assets while excluding
 * API credentials, private user data, and sensitive API responses.
 */

const CACHE_NAME = 'nomadgen-studio-v1';
const STATIC_CACHE_NAME = 'nomadgen-static-v1';
const DYNAMIC_CACHE_NAME = 'nomadgen-dynamic-v1';

// Assets to cache on install (static resources only)
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/gallery/',
  '/gallery/index.html',
  '/css/styles.css',
  '/js/studio.js',
  '/js/firebase.js',
  '/js/providers.js',
  '/js/orchestration.js',
  '/manifest.json',
  '/examples/demo-manifest.json',
  '/examples/future/ref-1.jpg',
  '/examples/future/ref-2.jpg',
  '/examples/future/ref-3.jpg',
  '/examples/future/ref-4.jpg',
  '/examples/nomad/ref-1.jpg',
  '/examples/nomad/ref-2.jpg',
  '/examples/nomad/ref-3.jpg',
  '/examples/nomad/ref-4.jpg'
];

// Never cache these patterns (API credentials, private data, sensitive responses)
const NEVER_CACHE_PATTERNS = [
  '/oc/',           // OpenCode proxy routes (contain credentials)
  '/providers/',    // Provider API routes (contain API keys)
  '/local/',        // Local media processing routes
  '/firebase/',     // Firebase upload/status routes
  '/api/',          // Any API routes
  '?key=',          // URLs with API keys
  '?token=',        // URLs with tokens
  'Authorization',  // Headers with auth
  'X-NomadGen'      // Internal header
];

/**
 * Check if a request should never be cached
 * @param {Request} request - Fetch request
 * @returns {boolean} True if request should not be cached
 */
function shouldNeverCache(request) {
  const url = request.url;
  return NEVER_CACHE_PATTERNS.some(pattern => url.includes(pattern));
}

/**
 * Check if response is safe to cache
 * @param {Response} response - Fetch response
 * @returns {boolean} True if response can be cached
 */
function isResponseCacheable(response) {
  if (!response.ok) return false;
  if (response.type === 'opaque') return false;

  // Check for sensitive headers
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    // Don't cache JSON API responses that might contain sensitive data
    return false;
  }

  return true;
}

/**
 * Install event - cache static assets
 */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE_NAME)
      .then(cache => {
        console.log('[SW] Caching static assets');
        return cache.addAll(STATIC_ASSETS.map(url => new Request(url, { credentials: 'same-origin' })));
      })
      .then(() => self.skipWaiting())
  );
});

/**
 * Activate event - clean up old caches
 */
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(cacheNames => {
        return Promise.all(
          cacheNames
            .filter(name => name !== STATIC_CACHE_NAME && name !== DYNAMIC_CACHE_NAME)
            .map(name => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

/**
 * Fetch event - implement caching strategy
 * - Static assets: Cache First
 * - HTML pages: Network First (with cache fallback)
 * - API routes: Never cache (Network Only)
 * - Media files: Stale While Revalidate
 */
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Skip cross-origin requests
  if (url.origin !== location.origin) {
    return;
  }

  // Never cache sensitive routes
  if (shouldNeverCache(request)) {
    event.respondWith(networkOnly(request));
    return;
  }

  // Static assets (CSS, JS, images, manifest) - Cache First
  if (request.destination === 'style' ||
      request.destination === 'script' ||
      request.destination === 'image' ||
      request.destination === 'manifest' ||
      url.pathname.endsWith('.css') ||
      url.pathname.endsWith('.js') ||
      url.pathname.endsWith('.json') ||
      url.pathname.endsWith('.jpg') ||
      url.pathname.endsWith('.jpeg') ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.webp') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.ico')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // HTML pages - Network First with cache fallback
  if (request.destination === 'document' ||
      request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Video/audio - Stale While Revalidate
  if (request.destination === 'video' || request.destination === 'audio') {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Default: Network First
  event.respondWith(networkFirst(request));
});

/**
 * Cache First strategy - for static assets
 */
async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response.ok && isResponseCacheable(response)) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    console.warn('[SW] Cache first failed:', error);
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
  }
}

/**
 * Network First strategy - for HTML pages
 */
async function networkFirst(request) {
  const cache = await caches.open(DYNAMIC_CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response.ok && isResponseCacheable(response)) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    // Return offline page for navigation requests
    if (request.mode === 'navigate') {
      const offlineResponse = await cache.match('/index.html');
      if (offlineResponse) return offlineResponse;
    }
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
  }
}

/**
 * Stale While Revalidate strategy - for media files
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(DYNAMIC_CACHE_NAME);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request).then(response => {
    if (response.ok && isResponseCacheable(response)) {
      cache.put(request, response.clone());
    }
    return response;
  }).catch(() => cached);

  return cached || fetchPromise;
}

/**
 * Network Only strategy - for API routes
 */
async function networkOnly(request) {
  try {
    return await fetch(request);
  } catch (error) {
    return new Response('Network required', { status: 503, statusText: 'Service Unavailable' });
  }
}

/**
 * Handle messages from clients
 */
self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
  if (event.data === 'clearCache') {
    caches.keys().then(names => {
      names.forEach(name => caches.delete(name));
    });
  }
});

console.log('[SW] Service Worker loaded');