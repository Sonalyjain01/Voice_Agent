import crypto from 'node:crypto';

export interface DialwiseClientOptions {
  /** Server-only secret key (sk_live_... or sk_test_...). Never expose in browser bundles. */
  apiKey?: string;
  /** Alias for apiKey so new Dialwise({ secretKey }) works seamlessly. */
  secretKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export class DialwiseApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'DialwiseApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function verifyDialwiseWebhookSignature(
  signingSecret: string,
  signatureHeader: string,
  rawBody: string,
  toleranceSec = 300
): boolean {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const [, tsStr, digest] = match;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSec) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', signingSecret)
    .update(`${tsStr}.${rawBody}`)
    .digest('hex');
  const a = Buffer.from(digest.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class DialwiseClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: DialwiseClientOptions) {
    const resolvedKey = options.secretKey || options.apiKey || '';
    if (!resolvedKey || !resolvedKey.startsWith('sk_')) {
      throw new DialwiseApiError(
        'DialwiseClient requires a server-side secret API key starting with sk_test_ or sk_live_.',
        400,
        'INVALID_CONFIGURATION'
      );
    }
    this.apiKey = resolvedKey;
    this.baseUrl = (options.baseUrl || 'http://127.0.0.1:3000').replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'X-Dialwise-SDK': '@dialwise/node/0.1.0',
      };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const errObj = (json.error || {}) as Record<string, unknown>;
        throw new DialwiseApiError(
          String(errObj.message || json.error || `Dialwise API HTTP ${res.status}`),
          res.status,
          String(errObj.code || 'API_ERROR'),
          errObj.details
        );
      }
      return json as T;
    } finally {
      clearTimeout(timer);
    }
  }

  agents = {
    create: (payload: {
      name: string;
      businessName?: string;
      segment?: string;
      objective: string;
      voiceName?: string;
      language?: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
      greeting: string;
      instructions: string;
      allowedTools?: string[];
    }) => this.request<{ agent: Record<string, unknown> }>('POST', '/api/v1/agents', payload),
    get: (agentId: string) =>
      this.request<{ agent: Record<string, unknown> }>('GET', `/api/v1/agents/${encodeURIComponent(agentId)}`),
    update: (agentId: string, patch: Record<string, unknown>) =>
      this.request<{ agent: Record<string, unknown> }>('PATCH', `/api/v1/agents/${encodeURIComponent(agentId)}`, patch),
  };

  sessions = {
    create: (payload: { agentId: string; agentName?: string; language?: string; maxDurationSec?: number; ttlSec?: number }) =>
      this.request<{ session: Record<string, unknown>; sessionToken: string; expiresAt: string; wsUrl: string }>(
        'POST',
        '/api/v1/voice/sessions',
        payload
      ),
    get: (sessionId: string) =>
      this.request<{ session: Record<string, unknown> }>('GET', `/api/v1/voice/sessions/${encodeURIComponent(sessionId)}`),
    end: (sessionId: string) =>
      this.request<{ session: Record<string, unknown> }>(
        'POST',
        `/api/v1/voice/sessions/${encodeURIComponent(sessionId)}/end`
      ),
  };

  calls = {
    start: (
      payload: {
        to: string;
        contactName?: string;
        agentId: string;
        consentStatus?: 'granted' | 'pending' | 'revoked';
        mode?: 'demo' | 'real';
        provider?: 'demo' | 'twilio' | 'exotel' | 'sip';
      },
      idempotencyKey?: string
    ) =>
      this.request<{ call: Record<string, unknown>; ok: boolean }>(
        'POST',
        '/api/v1/calls',
        payload,
        idempotencyKey
      ),
    get: (callId: string) =>
      this.request<{ call: Record<string, unknown> }>('GET', `/api/v1/calls/${encodeURIComponent(callId)}`),
    getTranscript: (callId: string) =>
      this.request<{ callId: string; status: string; transcript: unknown[] }>(
        'GET',
        `/api/v1/calls/${encodeURIComponent(callId)}/transcript`
      ),
  };

  campaigns = {
    create: (payload: { name: string; objective: string; agentId: string; mode?: 'demo' | 'real'; budgetCapUsd?: number }) =>
      this.request<{ campaign: Record<string, unknown> }>('POST', '/api/v1/campaigns', payload),
    start: (campaignId: string) =>
      this.request<{ campaign: Record<string, unknown> }>(
        'POST',
        `/api/v1/campaigns/${encodeURIComponent(campaignId)}/start`
      ),
    pause: (campaignId: string) =>
      this.request<{ campaign: Record<string, unknown> }>(
        'POST',
        `/api/v1/campaigns/${encodeURIComponent(campaignId)}/pause`
      ),
  };

  workflows = {
    create: (payload: { name: string; nodes: Record<string, unknown>[] }) =>
      this.request<{ workflow: Record<string, unknown> }>('POST', '/api/v1/workflows', payload),
    execute: (workflowId: string, payload: { contacts?: Record<string, unknown>[]; dryRun?: boolean; mode?: 'demo' | 'real' }) =>
      this.request<{ report: Record<string, unknown> }>(
        'POST',
        `/api/v1/workflows/${encodeURIComponent(workflowId)}/execute`,
        payload
      ),
  };

  contacts = {
    upsert: (payload: {
      externalId: string;
      name: string;
      phone: string;
      email?: string;
      segment?: string;
      preferredLanguage?: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
      doNotCall?: boolean;
      consent?: {
        purpose:
          | 'service_calls'
          | 'promotional_calls'
          | 'appointment_reminders'
          | 'payment_reminders'
          | 'feedback_surveys'
          | 'callback_requests';
        status: 'granted' | 'pending' | 'revoked';
        source?: string;
      };
      attributes?: Record<string, string | number | boolean>;
    }) =>
      this.request<{ ok: boolean; action: string; contact: Record<string, unknown>; summary: Record<string, unknown> }>(
        'POST',
        '/api/v1/contacts/upsert',
        payload
      ),
    list: () =>
      this.request<{ data: Record<string, unknown>[]; summary: Record<string, unknown> }>(
        'GET',
        '/api/v1/contacts'
      ),
    updateConsent: (
      externalId: string,
      payload: {
        purpose:
          | 'service_calls'
          | 'promotional_calls'
          | 'appointment_reminders'
          | 'payment_reminders'
          | 'feedback_surveys'
          | 'callback_requests';
        status: 'granted' | 'pending' | 'revoked';
        source?: string;
        globalDoNotCall?: boolean;
      }
    ) =>
      this.request<{ ok: boolean; contact: Record<string, unknown> }>(
        'PATCH',
        `/api/v1/contacts/${encodeURIComponent(externalId)}/consent`,
        payload
      ),
  };

  events = {
    publish: (
      payload: {
        eventId?: string;
        type: string;
        customerId: string;
        customer?: Record<string, unknown>;
        metadata?: Record<string, unknown>;
        skipCallingWindowForTest?: boolean;
      },
      idempotencyKey?: string
    ) =>
      this.request<{
        ok: boolean;
        duplicate: boolean;
        eventId: string;
        contact: Record<string, unknown> | null;
        decisions: Record<string, unknown>[];
      }>('POST', '/api/v1/events', payload, idempotencyKey || payload.eventId),
  };

  webhooks = {
    create: (payload: { url: string; events: string[] }) =>
      this.request<{ webhook: Record<string, unknown>; signingSecretOnce: string }>(
        'POST',
        '/api/v1/webhooks',
        payload
      ),
    list: () => this.request<{ data: Record<string, unknown>[]; count: number }>('GET', '/api/v1/webhooks'),
    delete: (webhookId: string) =>
      this.request<{ deleted: boolean }>('DELETE', `/api/v1/webhooks/${encodeURIComponent(webhookId)}`),
    verifySignature: verifyDialwiseWebhookSignature,
  };
}

/** Primary ergonomic export matching import { Dialwise } from "@dialwise/node" */
export class Dialwise extends DialwiseClient {}
