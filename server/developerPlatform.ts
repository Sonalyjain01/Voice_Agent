import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { maskPhone, validateOutboundCall } from './complianceService.ts';
import { executeVisualWorkflow, isSafePublicWebhookUrl, type WorkflowNode } from './workflowEngine.ts';
import { telephonyRegistry } from './telephonyProviders.ts';
import { runPlaygroundTextTurn } from './geminiClient.ts';
import { voiceSessionManager } from './voiceSessionManager.ts';
import { customerSyncService, type ConsentPurpose } from './customerSyncService.ts';
import type { AgentPayload, KnowledgeDocPayload, LiveCallState, TelephonyProviderId } from './types.ts';

// Ephemeral fallback signing key when DIALWISE_TOKEN_SECRET is unset in env
const TOKEN_SIGNING_SECRET =
  process.env.DIALWISE_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

export interface DevAppRuntime {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  environment: 'sandbox' | 'production';
  status: 'active' | 'revoked';
  publicKey: string;
  secretKeyHash: string;
  secretKeyPrefix: string;
  allowedOrigins: string[];
  scopes: string[];
  rateLimitPerMin: number;
  dailySessionQuota: number;
  monthlyBudgetUsd: number;
  totalRequests: number;
  totalVoiceMinutes: number;
  sessionsToday: number;
  createdAt: string;
  updatedAt: string;
}

export interface DevWebhookRuntime {
  id: string;
  appId: string;
  ownerId: string;
  url: string;
  events: string[];
  signingSecret: string;
  signingSecretMasked: string;
  enabled: boolean;
  lastStatus?: string;
  lastDeliveredAt?: string;
  createdAt: string;
}

export interface DevVoiceSession {
  id: string;
  appId: string;
  agentId: string;
  agentName: string;
  environment: 'sandbox' | 'production';
  status: 'active' | 'ended';
  origin: string;
  language: string;
  maxDurationSec: number;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  transcript: { speaker: 'user' | 'ai'; text: string; timestamp: string }[];
}

export interface DevApiLogEntry {
  id: string;
  appId: string;
  environment: 'sandbox' | 'production';
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  idempotencyKey?: string;
  timestamp: string;
}

export interface SignedWidgetTokenPayload {
  sub: string; // sessionId
  appId: string;
  agentId: string;
  origin: string;
  env: 'sandbox' | 'production';
  maxDurationSec: number;
  iat: number;
  exp: number;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signWidgetSessionToken(payload: SignedWidgetTokenPayload): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SIGNING_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  return `${headerB64}.${bodyB64}.${sig}`;
}

export function verifyWidgetSessionToken(token: string): {
  valid: boolean;
  payload?: SignedWidgetTokenPayload;
  error?: string;
} {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'Malformed session token.' };
  const [headerB64, bodyB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SIGNING_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  if (!timingSafeEqualStr(sigB64, expectedSig)) {
    return { valid: false, error: 'Invalid session token signature.' };
  }
  try {
    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as SignedWidgetTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || nowSec > payload.exp) {
      return { valid: false, error: 'Session token expired.' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Unreadable session token payload.' };
  }
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  signatureHeader: string,
  rawBody: string,
  toleranceSec = 300
): boolean {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const [, tsStr, providedDigest] = match;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSec) {
    return false;
  }
  const expectedDigest = crypto
    .createHmac('sha256', secret)
    .update(`${tsStr}.${rawBody}`)
    .digest('hex');
  return timingSafeEqualStr(providedDigest.toLowerCase(), expectedDigest.toLowerCase());
}

export function isOriginAllowed(allowedOrigins: string[], requestOrigin: string | undefined): boolean {
  if (allowedOrigins.length === 0) return true;
  if (!requestOrigin) return true; // server-to-server call with no browser Origin header
  const normalized = requestOrigin.trim().replace(/\/$/, '').toLowerCase();
  return allowedOrigins.some((pattern) => {
    const clean = pattern.trim().replace(/\/$/, '').toLowerCase();
    if (!clean) return false;
    if (clean === '*') return true;
    return clean === normalized;
  });
}

class DeveloperPlatformRegistry {
  apps = new Map<string, DevAppRuntime>();
  webhooks = new Map<string, DevWebhookRuntime>();
  agents = new Map<string, AgentPayload & { appId?: string; updatedAt: string }>();
  sessions = new Map<string, DevVoiceSession>();
  campaigns = new Map<
    string,
    {
      id: string;
      appId: string;
      name: string;
      objective: string;
      agentId: string;
      status: 'draft' | 'active' | 'paused' | 'completed';
      mode: 'demo' | 'real';
      budgetCapUsd: number;
      createdAt: string;
      updatedAt: string;
    }
  >();
  workflows = new Map<
    string,
    {
      id: string;
      appId: string;
      name: string;
      nodes: WorkflowNode[];
      createdAt: string;
      lastRunAt?: string;
    }
  >();
  logs: DevApiLogEntry[] = [];
  rateBuckets = new Map<string, { count: number; resetAtMs: number }>();
  idempotencyCache = new Map<string, { status: number; body: unknown; createdAt: number }>();

  createApp(params: {
    id?: string;
    ownerId: string;
    name: string;
    description?: string;
    environment: 'sandbox' | 'production';
    allowedOrigins?: string[];
    scopes?: string[];
    rateLimitPerMin?: number;
    dailySessionQuota?: number;
    monthlyBudgetUsd?: number;
  }): { app: DevAppRuntime; secretKey: string } {
    const id = params.id || `app_${crypto.randomBytes(6).toString('hex')}`;
    const envPrefix = params.environment === 'production' ? 'live' : 'test';
    const publicKey = `pk_${envPrefix}_${crypto.randomBytes(14).toString('hex')}`;
    const secretKey = `sk_${envPrefix}_${crypto.randomBytes(24).toString('hex')}`;
    const now = new Date().toISOString();

    const app: DevAppRuntime = {
      id,
      ownerId: params.ownerId,
      name: params.name.trim(),
      description: (params.description || '').trim(),
      environment: params.environment,
      status: 'active',
      publicKey,
      secretKeyHash: sha256Hex(secretKey),
      secretKeyPrefix: `${secretKey.slice(0, 12)}••••${secretKey.slice(-4)}`,
      allowedOrigins: (params.allowedOrigins || []).map((o) => o.trim()).filter(Boolean),
      scopes:
        params.scopes && params.scopes.length > 0
          ? params.scopes
          : ['agents:read', 'agents:write', 'sessions:create', 'calls:write', 'campaigns:write', 'workflows:execute', 'webhooks:manage'],
      rateLimitPerMin: Math.min(10000, Math.max(5, Number(params.rateLimitPerMin ?? 120))),
      dailySessionQuota: Math.min(100000, Math.max(10, Number(params.dailySessionQuota ?? 500))),
      monthlyBudgetUsd: Math.max(0, Number(params.monthlyBudgetUsd ?? 5)),
      totalRequests: 0,
      totalVoiceMinutes: 0,
      sessionsToday: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.apps.set(id, app);
    return { app, secretKey };
  }

  rotateSecretKey(appId: string): { app: DevAppRuntime; secretKey: string } | null {
    const app = this.apps.get(appId);
    if (!app || app.status === 'revoked') return null;
    const envPrefix = app.environment === 'production' ? 'live' : 'test';
    const secretKey = `sk_${envPrefix}_${crypto.randomBytes(24).toString('hex')}`;
    app.secretKeyHash = sha256Hex(secretKey);
    app.secretKeyPrefix = `${secretKey.slice(0, 12)}••••${secretKey.slice(-4)}`;
    app.updatedAt = new Date().toISOString();
    return { app, secretKey };
  }

  revokeApp(appId: string): DevAppRuntime | null {
    const app = this.apps.get(appId);
    if (!app) return null;
    app.status = 'revoked';
    app.updatedAt = new Date().toISOString();
    return app;
  }

  authenticateSecretKey(bearerToken: string): DevAppRuntime | null {
    if (!bearerToken.startsWith('sk_')) return null;
    const hash = sha256Hex(bearerToken);
    for (const app of this.apps.values()) {
      if (app.status === 'active' && timingSafeEqualStr(app.secretKeyHash, hash)) {
        return app;
      }
    }
    return null;
  }

  findByPublicKey(publicKey: string): DevAppRuntime | null {
    for (const app of this.apps.values()) {
      if (app.status === 'active' && app.publicKey === publicKey) {
        return app;
      }
    }
    return null;
  }

  checkRateLimit(app: DevAppRuntime): {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetSec: number;
  } {
    const now = Date.now();
    const existing = this.rateBuckets.get(app.id);
    if (!existing || now >= existing.resetAtMs) {
      const next = { count: 1, resetAtMs: now + 60_000 };
      this.rateBuckets.set(app.id, next);
      return {
        allowed: true,
        limit: app.rateLimitPerMin,
        remaining: Math.max(0, app.rateLimitPerMin - 1),
        resetSec: Math.ceil(next.resetAtMs / 1000),
      };
    }
    if (existing.count >= app.rateLimitPerMin) {
      return {
        allowed: false,
        limit: app.rateLimitPerMin,
        remaining: 0,
        resetSec: Math.ceil(existing.resetAtMs / 1000),
      };
    }
    existing.count += 1;
    return {
      allowed: true,
      limit: app.rateLimitPerMin,
      remaining: Math.max(0, app.rateLimitPerMin - existing.count),
      resetSec: Math.ceil(existing.resetAtMs / 1000),
    };
  }

  recordLog(entry: Omit<DevApiLogEntry, 'id' | 'timestamp'>): void {
    this.logs.unshift({
      ...entry,
      id: `log_${crypto.randomBytes(5).toString('hex')}`,
      timestamp: new Date().toISOString(),
    });
    if (this.logs.length > 200) {
      this.logs.length = 200;
    }
  }

  sanitizeApp(app: DevAppRuntime) {
    const { secretKeyHash: _hidden, ...safe } = app;
    return safe;
  }
}

export const developerRegistry = new DeveloperPlatformRegistry();

/**
 * Generates a safe, zero-dependency embeddable voice widget script served at /embed/dialwise-widget.js.
 * Uses strict DOM creation (document.createElement + textContent) with zero unsafe innerHTML sinks.
 */
export function buildEmbedWidgetScript(serverBaseUrl: string): string {
  const safeBase = JSON.stringify(serverBaseUrl.replace(/\/$/, ''));
  return `(function(){
  if (window.DialwiseWidget) return;
  var BASE_URL = ${safeBase};

  function el(tag, styles, text) {
    var node = document.createElement(tag);
    if (styles) Object.assign(node.style, styles);
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  window.DialwiseWidget = {
    mount: function(config) {
      if (!config || !config.agentId) {
        console.error('[DialwiseWidget] agentId is required.');
        return;
      }
      var brandColor = typeof config.brandColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(config.brandColor)
        ? config.brandColor : '#0d9488';
      var position = config.position === 'bottom-left' ? 'left' : 'right';
      var buttonLabel = String(config.buttonLabel || 'Talk to AI');
      var greeting = String(config.greeting || 'Hello! I am an AI voice assistant. How can I help you today?');
      var agentName = String(config.agentName || 'Dialwise AI Agent');
      var avatarInitials = String(config.avatarInitials || 'AI').slice(0, 3).toUpperCase();
      var language = String(config.language || 'en-IN');

      var host = el('div', {
        position: 'fixed',
        bottom: '20px',
        zIndex: '2147483000',
        fontFamily: 'system-ui, -apple-system, sans-serif'
      });
      host.style[position] = '20px';

      var panel = el('div', {
        display: 'none',
        width: '340px',
        maxWidth: 'calc(100vw - 32px)',
        background: '#0f172a',
        color: '#f8fafc',
        border: '1px solid #334155',
        borderRadius: '16px',
        boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
        marginBottom: '12px',
        overflow: 'hidden'
      });

      var header = el('div', {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 14px',
        background: '#111827',
        borderBottom: '1px solid #1e293b'
      });
      var headLeft = el('div', { display: 'flex', alignItems: 'center', gap: '10px' });
      var avatar = el('div', {
        width: '34px', height: '34px', borderRadius: '9999px',
        background: brandColor, color: '#ffffff', display: 'flex',
        alignItems: 'center', justifyContent: 'center', fontWeight: '700', fontSize: '12px'
      }, avatarInitials);
      var titleBox = el('div', {});
      titleBox.appendChild(el('div', { fontSize: '13px', fontWeight: '600' }, agentName));
      var statusEl = el('div', { fontSize: '11px', color: '#94a3b8' }, 'Ready · Short-lived session token');
      titleBox.appendChild(statusEl);
      headLeft.appendChild(avatar);
      headLeft.appendChild(titleBox);

      var closeBtn = el('button', {
        background: 'transparent', border: 'none', color: '#94a3b8',
        cursor: 'pointer', fontSize: '18px', padding: '2px 6px'
      }, '×');
      closeBtn.setAttribute('aria-label', 'Close Dialwise voice widget');
      header.appendChild(headLeft);
      header.appendChild(closeBtn);

      var transcriptBox = el('div', {
        height: '220px', overflowY: 'auto', padding: '12px',
        display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px'
      });

      function appendLine(role, text) {
        var bubble = el('div', {
          padding: '8px 10px',
          borderRadius: '10px',
          maxWidth: '88%',
          alignSelf: role === 'user' ? 'flex-end' : 'flex-start',
          background: role === 'user' ? brandColor : '#1e293b',
          color: '#f8fafc',
          lineHeight: '1.4'
        }, text);
        transcriptBox.appendChild(bubble);
        transcriptBox.scrollTop = transcriptBox.scrollHeight;
      }

      var footer = el('div', {
        padding: '10px 12px', borderTop: '1px solid #1e293b',
        display: 'flex', gap: '6px', background: '#111827'
      });
      var input = el('input', {
        flex: '1', background: '#0b1120', border: '1px solid #334155',
        borderRadius: '8px', padding: '7px 10px', color: '#f8fafc', fontSize: '12px'
      });
      input.type = 'text';
      input.placeholder = 'Speak or type a message...';
      input.setAttribute('aria-label', 'Message AI voice agent');
      var sendBtn = el('button', {
        background: brandColor, border: 'none', color: '#ffffff',
        borderRadius: '8px', padding: '7px 12px', fontSize: '12px', fontWeight: '600', cursor: 'pointer'
      }, 'Send');
      footer.appendChild(input);
      footer.appendChild(sendBtn);

      panel.appendChild(header);
      panel.appendChild(transcriptBox);
      panel.appendChild(footer);

      var launcher = el('button', {
        background: brandColor, color: '#ffffff', border: 'none',
        borderRadius: '9999px', padding: '12px 18px', fontSize: '13px',
        fontWeight: '600', cursor: 'pointer', boxShadow: '0 10px 25px rgba(0,0,0,0.35)'
      }, buttonLabel);
      launcher.setAttribute('aria-label', buttonLabel);

      var sessionId = null;
      var sessionToken = config.sessionToken || null;

      async function ensureSession() {
        if (sessionId) return true;
        statusEl.textContent = 'Connecting secure session...';
        try {
          if (!sessionToken && typeof config.getSessionToken === 'function') {
            var tokenResp = await config.getSessionToken();
            sessionToken = tokenResp.token || tokenResp;
            sessionId = tokenResp.sessionId || null;
          }
          if (!sessionId) {
            var res = await fetch(BASE_URL + '/api/v1/voice/sessions', {
              method: 'POST',
              headers: Object.assign(
                { 'Content-Type': 'application/json' },
                sessionToken ? { 'Authorization': 'Bearer ' + sessionToken } : {},
                config.publicKey ? { 'X-Dialwise-Public-Key': config.publicKey } : {}
              ),
              body: JSON.stringify({
                agentId: config.agentId,
                agentName: agentName,
                language: language
              })
            });
            var data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Session start failed');
            sessionId = data.session.id;
            sessionToken = data.sessionToken;
          }
          statusEl.textContent = 'Live · Connected (' + language + ')';
          appendLine('ai', greeting);
          return true;
        } catch (err) {
          statusEl.textContent = 'Error: ' + (err && err.message ? err.message : 'Unable to connect');
          return false;
        }
      }

      async function sendMessage() {
        var text = input.value.trim();
        if (!text) return;
        input.value = '';
        var ok = await ensureSession();
        if (!ok) return;
        appendLine('user', text);
        try {
          var res = await fetch(BASE_URL + '/api/v1/voice/sessions/' + encodeURIComponent(sessionId) + '/message', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + sessionToken
            },
            body: JSON.stringify({ text: text })
          });
          var data = await res.json();
          if (res.ok && data.reply) {
            appendLine('ai', data.reply);
          } else {
            appendLine('ai', data.error || 'Session error. Please retry.');
          }
        } catch {
          appendLine('ai', 'Network error while reaching Dialwise voice gateway.');
        }
      }

      launcher.addEventListener('click', function() {
        var open = panel.style.display === 'none';
        panel.style.display = open ? 'block' : 'none';
        if (open) ensureSession();
      });
      closeBtn.addEventListener('click', function() {
        panel.style.display = 'none';
      });
      sendBtn.addEventListener('click', sendMessage);
      input.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') sendMessage();
      });

      host.appendChild(panel);
      host.appendChild(launcher);
      document.body.appendChild(host);
    }
  };
})();`;
}

export function registerDeveloperPlatformRoutes(app: Express): void {
  // Serve the real embeddable AI Voice Widget script
  app.get('/embed/dialwise-widget.js', (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    res.type('application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buildEmbedWidgetScript(baseUrl));
  });

  // Helper middleware to resolve Developer App from Bearer sk_* OR portal appId header + enforce rate limit + idempotency
  const resolveAuthContext = (
    req: Request,
    res: Response,
    options: { allowPublicKey?: boolean; allowPortalHeader?: boolean; requiredScope?: string } = {}
  ): DevAppRuntime | null => {
    const authHeader = (req.headers.authorization || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const pubKey = String(req.headers['x-dialwise-public-key'] || '').trim();
    const portalAppId = String(req.headers['x-dialwise-portal-app'] || '').trim();

    let devApp: DevAppRuntime | null = null;
    if (bearer.startsWith('sk_')) {
      devApp = developerRegistry.authenticateSecretKey(bearer);
      if (!devApp) {
        res.status(401).json({
          error: { code: 'INVALID_API_KEY', message: 'Invalid or revoked secret API key.' },
        });
        return null;
      }
    } else if (options.allowPublicKey && pubKey.startsWith('pk_')) {
      devApp = developerRegistry.findByPublicKey(pubKey);
      if (!devApp) {
        res.status(401).json({
          error: { code: 'INVALID_PUBLIC_KEY', message: 'Invalid or revoked public key.' },
        });
        return null;
      }
      const reqOrigin = req.headers.origin;
      if (!isOriginAllowed(devApp.allowedOrigins, reqOrigin)) {
        res.status(403).json({
          error: {
            code: 'ORIGIN_NOT_ALLOWED',
            message: `Origin "${reqOrigin || 'unknown'}" is not in this application's allowedOrigins list.`,
          },
        });
        return null;
      }
    } else if (options.allowPortalHeader && portalAppId) {
      devApp = developerRegistry.apps.get(portalAppId) || null;
      if (!devApp || devApp.status === 'revoked') {
        res.status(404).json({
          error: { code: 'APP_NOT_FOUND', message: 'Developer application not found or revoked.' },
        });
        return null;
      }
    } else {
      res.status(401).json({
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Pass Authorization: Bearer sk_live_... (server-side) or create an app in Developer Portal.',
        },
      });
      return null;
    }

    if (options.requiredScope && !devApp.scopes.includes(options.requiredScope) && !devApp.scopes.includes('*')) {
      res.status(403).json({
        error: {
          code: 'INSUFFICIENT_SCOPE',
          message: `Application lacks required scope "${options.requiredScope}".`,
        },
      });
      return null;
    }

    const rate = developerRegistry.checkRateLimit(devApp);
    res.setHeader('X-RateLimit-Limit', String(rate.limit));
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    res.setHeader('X-RateLimit-Reset', String(rate.resetSec));
    res.setHeader('X-Dialwise-Api-Version', '2026-12-01');

    if (!rate.allowed) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Rate limit of ${rate.limit} requests/min exceeded. Retry after reset.`,
        },
      });
      return null;
    }

    devApp.totalRequests += 1;
    return devApp;
  };

  /* ---------------- APPLICATIONS ---------------- */
  app.post('/api/v1/developer/apps', (req, res) => {
    const start = Date.now();
    const schema = z.object({
      id: z.string().min(2).max(120).optional(),
      ownerId: z.string().min(1).default('portal_user'),
      name: z.string().min(2).max(120),
      description: z.string().max(400).optional(),
      environment: z.enum(['sandbox', 'production']).default('sandbox'),
      allowedOrigins: z.array(z.string().max(200)).max(25).optional(),
      scopes: z.array(z.string().max(60)).max(25).optional(),
      rateLimitPerMin: z.number().min(5).max(10000).optional(),
      dailySessionQuota: z.number().min(10).max(100000).optional(),
      monthlyBudgetUsd: z.number().min(0).max(100000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }
    const { app: created, secretKey } = developerRegistry.createApp(parsed.data);
    developerRegistry.recordLog({
      appId: created.id,
      environment: created.environment,
      method: 'POST',
      path: '/api/v1/developer/apps',
      statusCode: 201,
      latencyMs: Date.now() - start,
    });
    res.status(201).json({
      app: developerRegistry.sanitizeApp(created),
      secretKeyOnce: secretKey,
      warning: 'Store secretKeyOnce securely on your backend (e.g., Secret Manager). It is never shown again.',
    });
  });

  app.get('/api/v1/developer/apps', (req, res) => {
    const envFilter = req.query.environment as string | undefined;
    const ownerFilter = req.query.ownerId as string | undefined;
    const list = Array.from(developerRegistry.apps.values())
      .filter((a) => (!envFilter || a.environment === envFilter) && (!ownerFilter || a.ownerId === ownerFilter))
      .map((a) => developerRegistry.sanitizeApp(a));
    res.json({ data: list, count: list.length });
  });

  app.get('/api/v1/developer/apps/:id', (req, res) => {
    const found = developerRegistry.apps.get(req.params.id);
    if (!found) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Application not found.' } });
      return;
    }
    res.json({ app: developerRegistry.sanitizeApp(found) });
  });

  app.post('/api/v1/developer/apps/:id/rotate-key', (req, res) => {
    const start = Date.now();
    const rotated = developerRegistry.rotateSecretKey(req.params.id);
    if (!rotated) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Active application not found.' } });
      return;
    }
    developerRegistry.recordLog({
      appId: rotated.app.id,
      environment: rotated.app.environment,
      method: 'POST',
      path: `/api/v1/developer/apps/${rotated.app.id}/rotate-key`,
      statusCode: 200,
      latencyMs: Date.now() - start,
    });
    res.json({
      app: developerRegistry.sanitizeApp(rotated.app),
      secretKeyOnce: rotated.secretKey,
      warning: 'Previous secret key has been immediately invalidated.',
    });
  });

  app.post('/api/v1/developer/apps/:id/revoke', (req, res) => {
    const revoked = developerRegistry.revokeApp(req.params.id);
    if (!revoked) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Application not found.' } });
      return;
    }
    res.json({ app: developerRegistry.sanitizeApp(revoked) });
  });

  /* ---------------- AGENTS ---------------- */
  app.post('/api/v1/agents', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'agents:write' });
    if (!devApp) return;

    const schema = z.object({
      id: z.string().min(2).max(120).optional(),
      name: z.string().min(2).max(100),
      businessName: z.string().min(1).max(120).default(devApp.name),
      segment: z.string().min(1).max(80).default('Customers'),
      objective: z.string().min(5).max(600),
      voiceName: z.string().default('Zephyr'),
      language: z.enum(['en-IN', 'hi-IN', 'hinglish', 'en-US']).default('en-IN'),
      greeting: z.string().min(5).max(500),
      instructions: z.string().min(5).max(6000),
      unknownAnswerFallback: z.string().default('Let me connect you with a human team member.'),
      maxCallDurationSec: z.number().min(30).max(3600).default(300),
      allowedTools: z.array(z.string()).default(['schedule_callback', 'transfer_to_human']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }

    const id = parsed.data.id || `agt_${crypto.randomBytes(6).toString('hex')}`;
    const record = {
      ...parsed.data,
      id,
      templateType: 'custom' as const,
      validated: true,
      appId: devApp.id,
      updatedAt: new Date().toISOString(),
    };
    developerRegistry.agents.set(id, record);
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/agents',
      statusCode: 201,
      latencyMs: Date.now() - start,
    });
    res.status(201).json({ agent: record });
  });

  app.get('/api/v1/agents/:id', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'agents:read' });
    if (!devApp) return;
    const found = developerRegistry.agents.get(req.params.id);
    if (!found) {
      res.status(404).json({ error: { code: 'AGENT_NOT_FOUND', message: 'Agent not found.' } });
      return;
    }
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'GET',
      path: `/api/v1/agents/${req.params.id}`,
      statusCode: 200,
      latencyMs: Date.now() - start,
    });
    res.json({ agent: found });
  });

  app.patch('/api/v1/agents/:id', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'agents:write' });
    if (!devApp) return;
    const found = developerRegistry.agents.get(req.params.id);
    if (!found) {
      res.status(404).json({ error: { code: 'AGENT_NOT_FOUND', message: 'Agent not found.' } });
      return;
    }
    const patchSchema = z.object({
      name: z.string().min(2).max(100).optional(),
      objective: z.string().min(5).max(600).optional(),
      greeting: z.string().min(5).max(500).optional(),
      instructions: z.string().min(5).max(6000).optional(),
      voiceName: z.string().optional(),
      language: z.enum(['en-IN', 'hi-IN', 'hinglish', 'en-US']).optional(),
      allowedTools: z.array(z.string()).optional(),
    });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }
    const updated = { ...found, ...parsed.data, updatedAt: new Date().toISOString() };
    developerRegistry.agents.set(req.params.id, updated);
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'PATCH',
      path: `/api/v1/agents/${req.params.id}`,
      statusCode: 200,
      latencyMs: Date.now() - start,
    });
    res.json({ agent: updated });
  });

  /* ---------------- VOICE SESSIONS (SHORT-LIVED SIGNED TOKENS) ---------------- */
  app.post('/api/v1/voice/sessions', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, {
      allowPublicKey: true,
      allowPortalHeader: true,
      requiredScope: 'sessions:create',
    });
    if (!devApp) return;

    if (devApp.sessionsToday >= devApp.dailySessionQuota) {
      res.status(429).json({
        error: {
          code: 'DAILY_QUOTA_EXCEEDED',
          message: `Daily session quota (${devApp.dailySessionQuota}) reached for this application.`,
        },
      });
      return;
    }

    const schema = z.object({
      agentId: z.string().min(1),
      agentName: z.string().max(120).optional(),
      language: z.enum(['en-IN', 'hi-IN', 'hinglish', 'en-US']).default('en-IN'),
      maxDurationSec: z.number().min(30).max(1800).default(300),
      ttlSec: z.number().min(60).max(1800).default(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }

    const sessionId = `vses_${crypto.randomBytes(8).toString('hex')}`;
    const nowSec = Math.floor(Date.now() / 1000);
    const origin = String(req.headers.origin || process.env.APP_URL || 'server');
    const token = signWidgetSessionToken({
      sub: sessionId,
      appId: devApp.id,
      agentId: parsed.data.agentId,
      origin,
      env: devApp.environment,
      maxDurationSec: parsed.data.maxDurationSec,
      iat: nowSec,
      exp: nowSec + parsed.data.ttlSec,
    });

    const session: DevVoiceSession = {
      id: sessionId,
      appId: devApp.id,
      agentId: parsed.data.agentId,
      agentName: parsed.data.agentName || developerRegistry.agents.get(parsed.data.agentId)?.name || 'Dialwise AI Agent',
      environment: devApp.environment,
      status: 'active',
      origin,
      language: parsed.data.language,
      maxDurationSec: parsed.data.maxDurationSec,
      startedAt: new Date().toISOString(),
      durationSec: 0,
      transcript: [],
    };
    developerRegistry.sessions.set(sessionId, session);
    devApp.sessionsToday += 1;

    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/voice/sessions',
      statusCode: 201,
      latencyMs: Date.now() - start,
    });

    res.status(201).json({
      session,
      sessionToken: token,
      expiresAt: new Date((nowSec + parsed.data.ttlSec) * 1000).toISOString(),
      wsUrl: `${(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/^http/, 'ws')}/ws/playground`,
    });
  });

  app.get('/api/v1/voice/sessions/:id', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const session = developerRegistry.sessions.get(req.params.id);
    if (!session || session.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Voice session not found.' } });
      return;
    }
    res.json({ session });
  });

  app.post('/api/v1/voice/sessions/:id/message', async (req, res) => {
    const authHeader = (req.headers.authorization || '').trim();
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const verified = verifyWidgetSessionToken(token);
    if (!verified.valid || !verified.payload || verified.payload.sub !== req.params.id) {
      res.status(401).json({ error: { code: 'INVALID_SESSION_TOKEN', message: verified.error || 'Unauthorized session.' } });
      return;
    }
    const session = developerRegistry.sessions.get(req.params.id);
    if (!session || session.status !== 'active') {
      res.status(404).json({ error: { code: 'SESSION_INACTIVE', message: 'Voice session is closed or not found.' } });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 1000);
    if (!text) {
      res.status(400).json({ error: { code: 'EMPTY_MESSAGE', message: 'text is required.' } });
      return;
    }
    session.transcript.push({ speaker: 'user', text, timestamp: new Date().toISOString() });
    const storedAgent = developerRegistry.agents.get(session.agentId);
    const agentForTurn: AgentPayload = storedAgent || {
      id: session.agentId,
      name: session.agentName,
      templateType: 'custom',
      businessName: 'Dialwise Partner',
      segment: 'Web Visitors',
      objective: 'Help website and mobile visitors politely and concisely using verified business information.',
      voiceName: 'Zephyr',
      language: session.language as AgentPayload['language'],
      greeting: 'Hello! I am an AI voice assistant. How can I help you?',
      instructions: 'Answer clearly in 1-2 short conversational sentences. Offer a human callback when asked for custom commitments.',
      unknownAnswerFallback: 'Let me have a team member follow up with you on that.',
      maxCallDurationSec: session.maxDurationSec,
      allowedTools: ['schedule_callback', 'transfer_to_human'],
      validated: true,
    };
    try {
      const turn = await runPlaygroundTextTurn({
        agent: agentForTurn,
        knowledgeDocs: [],
        history: session.transcript.slice(-8).map((t) => ({
          role: t.speaker === 'user' ? 'user' : 'assistant',
          text: t.text,
        })),
        userMessage: text,
      });
      session.transcript.push({ speaker: 'ai', text: turn.reply, timestamp: new Date().toISOString() });
      res.json({ reply: turn.reply, sessionId: session.id, optOutDetected: turn.optOutDetected });
    } catch (err) {
      res.status(502).json({
        error: { code: 'AI_GATEWAY_ERROR', message: err instanceof Error ? err.message : 'AI reply failed.' },
      });
    }
  });

  app.post('/api/v1/voice/sessions/:id/end', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const session = developerRegistry.sessions.get(req.params.id);
    if (!session || session.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Voice session not found.' } });
      return;
    }
    if (session.status === 'active') {
      session.status = 'ended';
      session.endedAt = new Date().toISOString();
      session.durationSec = Math.max(
        1,
        Math.round((Date.now() - new Date(session.startedAt).getTime()) / 1000)
      );
      devApp.totalVoiceMinutes = Number((devApp.totalVoiceMinutes + session.durationSec / 60).toFixed(2));
    }
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: `/api/v1/voice/sessions/${req.params.id}/end`,
      statusCode: 200,
      latencyMs: Date.now() - start,
    });
    res.json({ session });
  });

  /* ---------------- CALLS (WITH IDEMPOTENCY + COMPLIANCE + BUDGET GUARD) ---------------- */
  app.post('/api/v1/calls', async (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'calls:write' });
    if (!devApp) return;

    const idempKey = String(req.headers['idempotency-key'] || '').trim();
    if (idempKey) {
      const cached = developerRegistry.idempotencyCache.get(`${devApp.id}:${idempKey}`);
      if (cached) {
        res.setHeader('Idempotency-Replayed', 'true');
        res.status(cached.status).json(cached.body);
        return;
      }
    }

    const schema = z.object({
      to: z.string().min(7).max(24),
      contactName: z.string().min(1).max(120).default('Registered Contact'),
      agentId: z.string().min(1),
      consentStatus: z.enum(['granted', 'pending', 'revoked']).default('granted'),
      mode: z.enum(['demo', 'real']).default('demo'),
      provider: z.enum(['demo', 'twilio', 'exotel', 'sip']).default('demo'),
      estimatedCostUsd: z.number().min(0).default(0.04),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }

    const d = parsed.data;
    // Budget safeguard for billable real calls
    if (d.mode === 'real' && devApp.monthlyBudgetUsd <= 0) {
      res.status(402).json({
        error: {
          code: 'BUDGET_SAFEGUARD_BLOCKED',
          message: 'Real billable calls require a positive monthlyBudgetUsd configured on this developer app.',
        },
      });
      return;
    }

    const providerMeta = d.mode === 'demo' ? null : telephonyRegistry[d.provider as 'twilio' | 'exotel' | 'sip'];
    const compliance = validateOutboundCall({
      contactName: d.contactName,
      phone: d.to,
      consentStatus: d.consentStatus,
      suppressed: false,
      suppressionListPhones: [],
      callingWindowStart: '00:00',
      callingWindowEnd: '23:59',
      timezone: 'Asia/Kolkata',
      campaignAuthorized: true,
      agentValidated: true,
      disclosureText: 'Hello, I am an AI calling assistant calling via Dialwise API.',
      mode: d.mode,
      provider: d.provider,
      providerConfigured: d.mode === 'demo' ? true : Boolean(providerMeta?.isConfigured()),
    });
    if (!compliance.allowed) {
      res.status(422).json({
        error: {
          code: 'COMPLIANCE_BLOCKED',
          message: compliance.blockingReasons.join('; '),
          reasons: compliance.blockingReasons,
        },
      });
      return;
    }

    const callId = `v1call_${crypto.randomBytes(6).toString('hex')}`;
    const storedAgent = developerRegistry.agents.get(d.agentId);
    const agentPayload: AgentPayload = storedAgent || {
      id: d.agentId,
      name: 'Dialwise API Agent',
      templateType: 'custom',
      businessName: devApp.name,
      segment: 'API Contacts',
      objective: 'Complete authorized business outreach call.',
      voiceName: 'Zephyr',
      language: 'en-IN',
      greeting: `Hello, I am an AI calling assistant calling on behalf of ${devApp.name}.`,
      instructions: 'Be polite, concise, and compliant.',
      unknownAnswerFallback: 'Let me have a team member follow up.',
      maxCallDurationSec: 300,
      allowedTools: ['schedule_callback', 'transfer_to_human'],
      validated: true,
    };
    const liveCall: LiveCallState = {
      id: callId,
      ownerId: devApp.ownerId,
      contactName: d.contactName,
      contactPhoneMasked: maskPhone(d.to),
      segment: agentPayload.segment,
      agentId: agentPayload.id,
      agentName: agentPayload.name,
      mode: d.mode,
      provider: d.mode === 'demo' ? 'demo' : (d.provider as TelephonyProviderId),
      status: 'QUEUED',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      humanTakeover: false,
      supportsLiveTakeover: d.mode === 'demo' ? true : Boolean(providerMeta?.supportsHumanTakeover),
      muted: false,
      optOutDetected: false,
      intent: 'Connecting...',
      extractedDetails: {},
      transcript: [],
      toolExecutions: [],
      operatorNotes: '',
    };

    voiceSessionManager.registerCallSession(liveCall, agentPayload, [] as KnowledgeDocPayload[]);
    let launchedOk = true;
    let launchedStatus: string = 'INITIATING';
    let providerCallId: string | null = null;
    let launchedError: string | null = null;

    if (d.mode === 'demo') {
      voiceSessionManager.startDemoCallScenario(callId);
      launchedStatus = voiceSessionManager.getCall(callId)?.status || 'INITIATING';
    } else {
      const webhookBaseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const adapter = telephonyRegistry[d.provider as 'twilio' | 'exotel' | 'sip'];
      const result = await adapter.initiateCall({
        to: compliance.normalizedPhone,
        callId,
        agentId: agentPayload.id,
        webhookBaseUrl,
      });
      launchedOk = result.ok;
      launchedStatus = result.ok ? 'INITIATING' : 'FAILED';
      providerCallId = result.providerCallId || null;
      launchedError = result.error || null;
      voiceSessionManager.transitionCall(callId, result.ok ? 'INITIATING' : 'FAILED', {
        providerCallId: result.providerCallId,
      });
    }

    const responseBody = {
      call: {
        id: callId,
        status: launchedStatus,
        mode: d.mode,
        provider: d.mode === 'demo' ? 'demo' : d.provider,
        toMasked: maskPhone(d.to),
        agentId: agentPayload.id,
        providerCallId,
      },
      ok: launchedOk,
      error: launchedError,
    };

    const status = launchedOk ? 201 : 502;
    if (idempKey) {
      developerRegistry.idempotencyCache.set(`${devApp.id}:${idempKey}`, {
        status,
        body: responseBody,
        createdAt: Date.now(),
      });
    }
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/calls',
      statusCode: status,
      latencyMs: Date.now() - start,
      idempotencyKey: idempKey || undefined,
    });
    res.status(status).json(responseBody);
  });

  app.get('/api/v1/calls/:id', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const call = voiceSessionManager.getCall(req.params.id);
    if (!call) {
      res.status(404).json({ error: { code: 'CALL_NOT_FOUND', message: 'Active call not found.' } });
      return;
    }
    res.json({ call });
  });

  app.get('/api/v1/calls/:id/transcript', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const call = voiceSessionManager.getCall(req.params.id);
    if (!call) {
      res.status(404).json({ error: { code: 'CALL_NOT_FOUND', message: 'Active call not found.' } });
      return;
    }
    res.json({ callId: call.id, status: call.status, transcript: call.transcript });
  });

  /* ---------------- CAMPAIGNS ---------------- */
  app.post('/api/v1/campaigns', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'campaigns:write' });
    if (!devApp) return;
    const schema = z.object({
      name: z.string().min(2).max(120),
      objective: z.string().min(5).max(800),
      agentId: z.string().min(1),
      mode: z.enum(['demo', 'real']).default('demo'),
      budgetCapUsd: z.number().min(0).default(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }
    const id = `v1camp_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const campaign = {
      id,
      appId: devApp.id,
      ...parsed.data,
      status: 'draft' as const,
      createdAt: now,
      updatedAt: now,
    };
    developerRegistry.campaigns.set(id, campaign);
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/campaigns',
      statusCode: 201,
      latencyMs: Date.now() - start,
    });
    res.status(201).json({ campaign });
  });

  app.post('/api/v1/campaigns/:id/start', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'campaigns:write' });
    if (!devApp) return;
    const camp = developerRegistry.campaigns.get(req.params.id);
    if (!camp || camp.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign not found.' } });
      return;
    }
    camp.status = 'active';
    camp.updatedAt = new Date().toISOString();
    res.json({ campaign: camp });
  });

  app.post('/api/v1/campaigns/:id/pause', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'campaigns:write' });
    if (!devApp) return;
    const camp = developerRegistry.campaigns.get(req.params.id);
    if (!camp || camp.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign not found.' } });
      return;
    }
    camp.status = 'paused';
    camp.updatedAt = new Date().toISOString();
    res.json({ campaign: camp });
  });

  /* ---------------- WORKFLOWS ---------------- */
  app.post('/api/v1/workflows', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'workflows:execute' });
    if (!devApp) return;
    const schema = z.object({
      name: z.string().min(2).max(120),
      nodes: z.array(
        z.object({
          id: z.string(),
          type: z.string(),
          label: z.string(),
          config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
        })
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }
    const id = `v1wf_${crypto.randomBytes(6).toString('hex')}`;
    const wf = {
      id,
      appId: devApp.id,
      name: parsed.data.name,
      nodes: parsed.data.nodes as WorkflowNode[],
      createdAt: new Date().toISOString(),
    };
    developerRegistry.workflows.set(id, wf);
    res.status(201).json({ workflow: wf });
  });

  app.post('/api/v1/workflows/:id/execute', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'workflows:execute' });
    if (!devApp) return;
    const wf = developerRegistry.workflows.get(req.params.id);
    if (!wf || wf.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found.' } });
      return;
    }
    const report = executeVisualWorkflow({
      ownerId: devApp.ownerId,
      workflowId: wf.id,
      workflowName: wf.name,
      nodes: wf.nodes,
      contacts: Array.isArray(req.body?.contacts) ? req.body.contacts : [],
      agent: null,
      knowledgeDocs: [],
      suppressionListPhones: [],
      callingWindowStart: '00:00',
      callingWindowEnd: '23:59',
      timezone: 'Asia/Kolkata',
      disclosureText: `Hello, I am an AI assistant calling on behalf of ${devApp.name}.`,
      mode: req.body?.mode === 'real' ? 'real' : 'demo',
      provider: 'demo',
      webhookBaseUrl: process.env.APP_URL || `${req.protocol}://${req.get('host')}`,
      dryRun: req.body?.dryRun !== false,
    });
    wf.lastRunAt = report.executedAt;
    res.json({ report });
  });

  /* ---------------- WEBHOOKS (SSRF HARDENED + HMAC-SHA256 SIGNED) ---------------- */
  app.post('/api/v1/webhooks', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'webhooks:manage' });
    if (!devApp) return;
    const schema = z.object({
      url: z.string().url().max(400),
      events: z.array(z.string().min(2).max(60)).min(1).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.issues } });
      return;
    }
    const urlCheck = isSafePublicWebhookUrl(parsed.data.url);
    if (!urlCheck.safe) {
      res.status(400).json({
        error: { code: 'UNSAFE_WEBHOOK_URL', message: urlCheck.reason || 'Webhook URL rejected by security policy.' },
      });
      return;
    }

    const id = `wh_${crypto.randomBytes(6).toString('hex')}`;
    const signingSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const record: DevWebhookRuntime = {
      id,
      appId: devApp.id,
      ownerId: devApp.ownerId,
      url: parsed.data.url,
      events: parsed.data.events,
      signingSecret,
      signingSecretMasked: `${signingSecret.slice(0, 10)}••••${signingSecret.slice(-4)}`,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    developerRegistry.webhooks.set(id, record);
    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/webhooks',
      statusCode: 201,
      latencyMs: Date.now() - start,
    });
    res.status(201).json({
      webhook: {
        id: record.id,
        appId: record.appId,
        url: record.url,
        events: record.events,
        signingSecretMasked: record.signingSecretMasked,
        enabled: record.enabled,
        createdAt: record.createdAt,
      },
      signingSecretOnce: signingSecret,
    });
  });

  app.get('/api/v1/webhooks', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const list = Array.from(developerRegistry.webhooks.values())
      .filter((w) => w.appId === devApp.id)
      .map(({ signingSecret: _hidden, ...safe }) => safe);
    res.json({ data: list, count: list.length });
  });

  app.delete('/api/v1/webhooks/:id', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true, requiredScope: 'webhooks:manage' });
    if (!devApp) return;
    const found = developerRegistry.webhooks.get(req.params.id);
    if (!found || found.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'WEBHOOK_NOT_FOUND', message: 'Webhook not found.' } });
      return;
    }
    developerRegistry.webhooks.delete(req.params.id);
    res.json({ deleted: true, id: req.params.id });
  });

  app.post('/api/v1/webhooks/:id/test', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const found = developerRegistry.webhooks.get(req.params.id);
    if (!found || found.appId !== devApp.id) {
      res.status(404).json({ error: { code: 'WEBHOOK_NOT_FOUND', message: 'Webhook not found.' } });
      return;
    }
    const ts = String(Math.floor(Date.now() / 1000));
    const samplePayload = JSON.stringify({
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      type: found.events[0] || 'call.completed',
      appId: devApp.id,
      environment: devApp.environment,
      createdAt: new Date().toISOString(),
      data: { callId: 'demo_test_call', outcome: 'interested', durationSec: 42 },
    });
    const signature = signWebhookPayload(found.signingSecret, ts, samplePayload);
    found.lastStatus = 'signed_preview_ready (200)';
    found.lastDeliveredAt = new Date().toISOString();
    res.json({
      ok: true,
      webhookId: found.id,
      url: found.url,
      headers: {
        'Content-Type': 'application/json',
        'X-Dialwise-Signature': signature,
        'X-Dialwise-Event': found.events[0] || 'call.completed',
      },
      payload: JSON.parse(samplePayload),
    });
  });

  /* ---------------- SDK CONTACTS SYNC & EVENT PUBLISHING (v1) ---------------- */
  app.post('/api/v1/contacts/upsert', (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;

    const schema = z.object({
      externalId: z.string().min(1).max(120),
      name: z.string().min(1).max(120),
      phone: z.string().min(4).max(30),
      email: z.string().max(160).optional(),
      segment: z.string().max(80).optional(),
      preferredLanguage: z.string().max(20).optional(),
      doNotCall: z.boolean().optional(),
      sourceSystem: z.string().max(80).optional(),
      consent: z
        .object({
          purpose: z.enum([
            'service_calls',
            'promotional_calls',
            'appointment_reminders',
            'payment_reminders',
            'feedback_surveys',
            'callback_requests',
          ]),
          status: z.enum(['granted', 'pending', 'revoked']),
          source: z.string().max(80).optional(),
        })
        .optional(),
      attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid contact upsert payload.' } });
      return;
    }

    const result = customerSyncService.upsertContact(devApp.ownerId, {
      ...parsed.data,
      sourceSystem: parsed.data.sourceSystem || `app:${devApp.name}`,
    });

    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/contacts/upsert',
      statusCode: result.action === 'created' ? 201 : 200,
      latencyMs: Date.now() - start,
    });

    res.status(result.action === 'created' ? 201 : 200).json({
      ok: true,
      action: result.action,
      contact: result.contact,
      summary: customerSyncService.getContactAudienceSummary(devApp.ownerId),
    });
  });

  app.get('/api/v1/contacts', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    res.json({
      data: customerSyncService.listContacts(devApp.ownerId),
      summary: customerSyncService.getContactAudienceSummary(devApp.ownerId),
    });
  });

  app.patch('/api/v1/contacts/:externalId/consent', (req, res) => {
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;
    const purpose = String(req.body?.purpose || 'promotional_calls') as ConsentPurpose;
    const status = String(req.body?.status || 'revoked') as 'granted' | 'pending' | 'revoked';
    const updated = customerSyncService.updateContactConsent(devApp.ownerId, req.params.externalId, {
      purpose,
      status,
      source: String(req.body?.source || `sdk:${devApp.name}`),
      globalDoNotCall: Boolean(req.body?.globalDoNotCall),
    });
    if (!updated) {
      res.status(404).json({ error: { code: 'CONTACT_NOT_FOUND', message: 'Contact not found.' } });
      return;
    }
    res.json({ ok: true, contact: updated });
  });

  app.post('/api/v1/events', async (req, res) => {
    const start = Date.now();
    const devApp = resolveAuthContext(req, res, { allowPortalHeader: true });
    if (!devApp) return;

    const schema = z.object({
      eventId: z.string().max(120).optional(),
      type: z.string().min(2).max(80),
      customerId: z.string().min(1).max(120),
      customer: z
        .object({
          name: z.string().max(120).optional(),
          phone: z.string().max(30).optional(),
          email: z.string().max(160).optional(),
          segment: z.string().max(80).optional(),
          preferredLanguage: z.string().max(20).optional(),
          doNotCall: z.boolean().optional(),
          consent: z
            .object({
              purpose: z.enum([
                'service_calls',
                'promotional_calls',
                'appointment_reminders',
                'payment_reminders',
                'feedback_surveys',
                'callback_requests',
              ]),
              status: z.enum(['granted', 'pending', 'revoked']),
              source: z.string().max(80).optional(),
            })
            .optional(),
        })
        .optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      skipCallingWindowForTest: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid event payload.' } });
      return;
    }

    const idempotencyHeader = (req.headers['idempotency-key'] || '').toString().trim();
    const eventId = parsed.data.eventId || idempotencyHeader || undefined;
    const outcome = await customerSyncService.processEvent(devApp.ownerId, {
      ...parsed.data,
      eventId,
    });

    developerRegistry.recordLog({
      appId: devApp.id,
      environment: devApp.environment,
      method: 'POST',
      path: '/api/v1/events',
      statusCode: 200,
      latencyMs: Date.now() - start,
      idempotencyKey: outcome.eventId,
    });

    res.json(outcome);
  });

  /* ---------------- LOGS & SDK STARTER DOWNLOAD ---------------- */
  app.get('/api/v1/logs', (req, res) => {
    const appId = req.query.appId as string | undefined;
    const filtered = developerRegistry.logs.filter((l) => !appId || l.appId === appId).slice(0, 60);
    res.json({ data: filtered, count: filtered.length });
  });
}
