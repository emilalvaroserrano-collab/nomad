/**
 * NomadGen Studio - Backend API Server
 * Node.js + TypeScript Express server for API endpoints.
 * Serves provider registry, Firebase status, and handles media generation proxies.
 */

import express, { type Request, type Response, type NextFunction } from 'express';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';
import { createServer } from 'http';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// CORS for local development
app.use((req: Request, res: Response, next: NextFunction) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-NomadGen, X-Nomad-Meta');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// Request logging
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next(next);
});

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), service: 'nomadgen-backend' });
});

// Provider registry endpoint
app.get('/api/providers/registry', (_req: Request, res: Response) => {
  const registry = [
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
  res.json({ providers: registry });
});

// Provider state endpoint
app.get('/api/providers/state', (_req: Request, res: Response) => {
  res.json({
    providers: {
      openai: { connected: false, keyConfigured: false, models: [] },
      claude: { connected: false, keyConfigured: false, models: [] },
      gemini: { connected: false, keyConfigured: false, models: [] }
    }
  });
});

// Firebase status endpoint
app.get('/api/firebase/status', (_req: Request, res: Response) => {
  const config = {
    apiKey: 'AIzaSyCm9fMcbhiPwy7xmZCjO8V83uaZNScES64',
    authDomain: 'beatrice-os.firebaseapp.com',
    databaseURL: 'https://beatrice-os-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'beatrice-os',
    storageBucket: 'beatrice-os.firebasestorage.app',
    messagingSenderId: '112636717363',
    appId: '1:112636717363:web:202bf0eb68ed80acb93646',
    measurementId: 'G-Q82BHFCNZT'
  };
  res.json({
    projectId: config.projectId,
    bucket: config.storageBucket,
    prefix: 'studio',
    gcloud: false,
    config
  });
});

// Firebase upload endpoint (proxied to Python bridge in production)
app.post('/api/firebase/upload', (req: Request, res: Response) => {
  // In production, this would proxy to the Python bridge
  // For now, return a mock response
  res.status(501).json({ error: 'Firebase upload requires Python bridge. Use local development server.' });
});

// Model catalog endpoints (proxied to Python bridge)
app.get('/api/model', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Model catalog requires Python bridge. Use local development server.' });
});

app.get('/api/event', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Event stream requires Python bridge. Use local development server.' });
});

// Media model endpoints
app.get('/api/v1/models', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Media models require Python bridge. Use local development server.' });
});

app.get('/api/v1/openapi.json', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'OpenAPI spec requires Python bridge. Use local development server.' });
});

// Local media processing endpoints (proxied)
app.post('/api/local/preflight', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Preflight requires Python bridge. Use local development server.' });
});

app.post('/api/local/compose', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Composition requires Python bridge. Use local development server.' });
});

app.post('/api/local/qa-frames', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'QA frames requires Python bridge. Use local development server.' });
});

app.post('/api/local/normalize', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Normalization requires Python bridge. Use local development server.' });
});

app.post('/api/local/hosted-config', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Hosted config requires Python bridge. Use local development server.' });
});

app.post('/api/local/knowledge', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Knowledge requires Python bridge. Use local development server.' });
});

// Provider connect/disconnect endpoints
app.post('/api/providers/connect', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Provider connect requires Python bridge. Use local development server.' });
});

app.post('/api/providers/disconnect', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Provider disconnect requires Python bridge. Use local development server.' });
});

app.post('/api/providers/text', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Text generation requires Python bridge. Use local development server.' });
});

app.post('/api/providers/images/generations', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Image generation requires Python bridge. Use local development server.' });
});

app.post('/api/providers/videos/generations', (_req: Request, res: Response) => {
  res.status(501).json({ error: 'Video generation requires Python bridge. Use local development server.' });
});

// Error handling
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

// 404 handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found' });
});

// Start server
const server = createServer(app);
server.listen(PORT, () => {
  console.log(`NomadGen Backend API running on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
});

export { app, server };