import crypto from 'node:crypto';
import type { TelephonyProviderId } from './types.ts';
import { hasGeminiApiKey } from './geminiClient.ts';

export interface OutboundCallParams {
  to: string;
  callId: string;
  agentId: string;
  webhookBaseUrl: string;
}

export interface OutboundCallResponse {
  ok: boolean;
  providerCallId?: string;
  status: string;
  error?: string;
}

export interface TelephonyProvider {
  id: TelephonyProviderId;
  displayName: string;
  supportsMediaStreams: boolean;
  supportsHumanTakeover: boolean;
  isConfigured(): boolean;
  missingEnvVars(): string[];
  initiateCall(params: OutboundCallParams): Promise<OutboundCallResponse>;
  endCall(providerCallId: string): Promise<{ ok: boolean; error?: string }>;
  transferCall(providerCallId: string, targetPhone: string): Promise<{ ok: boolean; error?: string }>;
  testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }>;
}

/**
 * Verifies Twilio X-Twilio-Signature HMAC-SHA1 header against URL and sorted POST params.
 */
export function verifyTwilioSignature(
  authToken: string,
  signatureHeader: string,
  requestUrl: string,
  params: Record<string, string>
): boolean {
  if (!authToken || !signatureHeader) return false;
  const sortedKeys = Object.keys(params).sort();
  let data = requestUrl;
  for (const key of sortedKeys) {
    data += key + params[key];
  }
  const digest = crypto.createHmac('sha1', authToken).update(data).digest('base64');
  const sigBuf = Buffer.from(signatureHeader);
  const digestBuf = Buffer.from(digest);
  if (sigBuf.length !== digestBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, digestBuf);
}

export class TwilioTelephonyProvider implements TelephonyProvider {
  id: TelephonyProviderId = 'twilio';
  displayName = 'Twilio Voice & Media Streams';
  supportsMediaStreams = true;
  supportsHumanTakeover = true;

  missingEnvVars(): string[] {
    const missing: string[] = [];
    if (!process.env.TWILIO_ACCOUNT_SID) missing.push('TWILIO_ACCOUNT_SID');
    if (!process.env.TWILIO_AUTH_TOKEN) missing.push('TWILIO_AUTH_TOKEN');
    if (!process.env.TWILIO_PHONE_NUMBER) missing.push('TWILIO_PHONE_NUMBER');
    return missing;
  }

  isConfigured(): boolean {
    return this.missingEnvVars().length === 0;
  }

  private authHeader(): string {
    const sid = process.env.TWILIO_ACCOUNT_SID || '';
    const token = process.env.TWILIO_AUTH_TOKEN || '';
    return `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;
  }

  async initiateCall(params: OutboundCallParams): Promise<OutboundCallResponse> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: 'FAILED',
        error: `Twilio is not configured. Missing: ${this.missingEnvVars().join(', ')}`,
      };
    }

    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const from = process.env.TWILIO_PHONE_NUMBER!;
    const twimlUrl = `${params.webhookBaseUrl}/api/telephony/twilio/twiml?callId=${encodeURIComponent(params.callId)}&agentId=${encodeURIComponent(params.agentId)}`;
    const statusUrl = `${params.webhookBaseUrl}/api/telephony/twilio/status?callId=${encodeURIComponent(params.callId)}`;

    const body = new URLSearchParams({
      To: params.to,
      From: from,
      Url: twimlUrl,
      StatusCallback: statusUrl,
      StatusCallbackEvent: 'initiated ringing answered completed',
      MachineDetection: 'Enable',
    });

    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    const json = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        status: 'FAILED',
        error: String(json.message || `Twilio API returned HTTP ${resp.status}`),
      };
    }

    return {
      ok: true,
      providerCallId: String(json.sid || ''),
      status: 'INITIATING',
    };
  }

  async endCall(providerCallId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.isConfigured()) {
      return { ok: false, error: 'Twilio credentials are not configured.' };
    }
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls/${encodeURIComponent(providerCallId)}.json`,
      {
        method: 'POST',
        headers: {
          Authorization: this.authHeader(),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ Status: 'completed' }).toString(),
      }
    );
    if (!resp.ok) {
      return { ok: false, error: `Twilio hangup returned HTTP ${resp.status}` };
    }
    return { ok: true };
  }

  async transferCall(
    providerCallId: string,
    targetPhone: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.isConfigured()) {
      return { ok: false, error: 'Twilio credentials are not configured.' };
    }
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const safeTarget = targetPhone.replace(/[<>&"']/g, '');
    const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Connecting you to a human specialist now.</Say><Dial>${safeTarget}</Dial></Response>`;
    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls/${encodeURIComponent(providerCallId)}.json`,
      {
        method: 'POST',
        headers: {
          Authorization: this.authHeader(),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ Twiml: twiml }).toString(),
      }
    );
    if (!resp.ok) {
      return { ok: false, error: `Twilio transfer returned HTTP ${resp.status}` };
    }
    return { ok: true };
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    if (!this.isConfigured()) {
      return {
        ok: false,
        message: `Missing server environment variables: ${this.missingEnvVars().join(', ')}`,
        latencyMs: Date.now() - start,
      };
    }
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID!;
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
        headers: { Authorization: this.authHeader() },
      });
      if (!resp.ok) {
        return {
          ok: false,
          message: `Twilio authentication failed (HTTP ${resp.status})`,
          latencyMs: Date.now() - start,
        };
      }
      const data = (await resp.json()) as { friendly_name?: string; status?: string };
      return {
        ok: true,
        message: `Connected to Twilio account "${data.friendly_name || sid}" (${data.status || 'active'})`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Twilio connection error',
        latencyMs: Date.now() - start,
      };
    }
  }
}

export class ExotelTelephonyProvider implements TelephonyProvider {
  id: TelephonyProviderId = 'exotel';
  displayName = 'Exotel (India PSTN & DLT)';
  supportsMediaStreams = true;
  supportsHumanTakeover = false;

  private cachedCallerId: string | null = null;

  private getSubdomain(): string {
    const raw = (process.env.EXOTEL_SUBDOMAIN || 'api.exotel.com').trim().toLowerCase();
    // Strict allowlist of official Exotel API hosts (defaults to Singapore cluster api.exotel.com)
    if (raw === 'api.in.exotel.com' || raw === 'api.exotel.com') {
      return raw;
    }
    return 'api.exotel.com';
  }

  missingEnvVars(): string[] {
    const missing: string[] = [];
    if (!process.env.EXOTEL_API_KEY) missing.push('EXOTEL_API_KEY');
    if (!process.env.EXOTEL_API_TOKEN) missing.push('EXOTEL_API_TOKEN');
    if (!process.env.EXOTEL_SID) missing.push('EXOTEL_SID');
    return missing;
  }

  isConfigured(): boolean {
    return this.missingEnvVars().length === 0;
  }

  private authHeader(): string {
    const key = process.env.EXOTEL_API_KEY || '';
    const token = process.env.EXOTEL_API_TOKEN || '';
    return `Basic ${Buffer.from(`${key}:${token}`).toString('base64')}`;
  }

  private async resolveCallerId(): Promise<string | null> {
    const explicit = (process.env.EXOTEL_CALLER_ID || '').trim();
    if (explicit) return explicit;
    if (this.cachedCallerId) return this.cachedCallerId;
    const sid = encodeURIComponent(process.env.EXOTEL_SID || '');
    if (!sid) return null;
    try {
      const resp = await fetch(
        `https://${this.getSubdomain()}/v1/Accounts/${sid}/IncomingPhoneNumbers.json`,
        { headers: { Authorization: this.authHeader() } }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        IncomingPhoneNumbers?: { PhoneNumber?: string }[];
      };
      const first = data.IncomingPhoneNumbers?.[0]?.PhoneNumber?.trim() || null;
      if (first) this.cachedCallerId = first;
      return first;
    } catch {
      return null;
    }
  }

  async initiateCall(params: OutboundCallParams): Promise<OutboundCallResponse> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: 'FAILED',
        error: `Exotel is not configured. Missing: ${this.missingEnvVars().join(', ')}`,
      };
    }
    const callerId = await this.resolveCallerId();
    if (!callerId) {
      return {
        ok: false,
        status: 'FAILED',
        error:
          'No active ExoPhone Caller ID found on your Exotel account. Purchase/assign an ExoPhone in Exotel or set optional EXOTEL_CALLER_ID.',
      };
    }
    const sid = encodeURIComponent(process.env.EXOTEL_SID!);
    const subdomain = this.getSubdomain();
    const form: Record<string, string> = {
      From: params.to,
      CallerId: callerId,
      StatusCallback: `${params.webhookBaseUrl}/api/telephony/exotel/status?callId=${encodeURIComponent(params.callId)}`,
    };
    const appId = (process.env.EXOTEL_APP_ID || '').trim();
    if (appId) {
      form.Url = `http://my.exotel.com/${sid}/exoml/start_voice/${encodeURIComponent(appId)}`;
    }

    const resp = await fetch(`https://${subdomain}/v1/Accounts/${sid}/Calls/connect.json`, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
    });
    if (!resp.ok) {
      let detail = `Exotel API returned HTTP ${resp.status}`;
      try {
        const errJson = (await resp.json()) as { RestException?: { Message?: string } };
        if (errJson.RestException?.Message) {
          detail = `Exotel API error (${resp.status}): ${errJson.RestException.Message}`;
        }
      } catch {
        // Keep HTTP status message
      }
      return { ok: false, status: 'FAILED', error: detail };
    }
    const data = (await resp.json()) as { Call?: { Sid?: string } };
    return { ok: true, providerCallId: data.Call?.Sid || '', status: 'INITIATING' };
  }

  async endCall(): Promise<{ ok: boolean; error?: string }> {
    return {
      ok: false,
      error: 'Exotel requires Voicebot Applet hangup flow; mid-call REST termination is not enabled.',
    };
  }

  async transferCall(): Promise<{ ok: boolean; error?: string }> {
    return {
      ok: false,
      error: 'Exotel live mid-stream human takeover requires configured Passthru/Connect applet.',
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    if (!this.isConfigured()) {
      return {
        ok: false,
        message: `Missing server environment variables: ${this.missingEnvVars().join(', ')}`,
        latencyMs: Date.now() - start,
      };
    }
    try {
      const sid = encodeURIComponent(process.env.EXOTEL_SID!);
      const subdomain = this.getSubdomain();
      const resp = await fetch(`https://${subdomain}/v1/Accounts/${sid}.json`, {
        headers: { Authorization: this.authHeader() },
      });
      if (!resp.ok) {
        return {
          ok: false,
          message: `Exotel authentication failed on ${subdomain} (HTTP ${resp.status}). Verify EXOTEL_API_KEY, EXOTEL_API_TOKEN, and EXOTEL_SID.`,
          latencyMs: Date.now() - start,
        };
      }
      const callerId = await this.resolveCallerId();
      return {
        ok: true,
        message: callerId
          ? `Connected to Exotel (${subdomain}) for ${process.env.EXOTEL_SID} · Caller ID ready`
          : `Connected to Exotel (${subdomain}) for ${process.env.EXOTEL_SID} (no ExoPhone auto-detected yet)`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Exotel connection check failed.',
        latencyMs: Date.now() - start,
      };
    }
  }
}

export class SipTelephonyProvider implements TelephonyProvider {
  id: TelephonyProviderId = 'sip';
  displayName = 'SIP Trunk Gateway';
  supportsMediaStreams = true;
  supportsHumanTakeover = false;

  missingEnvVars(): string[] {
    const missing: string[] = [];
    if (!process.env.SIP_TRUNK_HOST) missing.push('SIP_TRUNK_HOST');
    if (!process.env.SIP_TRUNK_USERNAME) missing.push('SIP_TRUNK_USERNAME');
    if (!process.env.SIP_TRUNK_PASSWORD) missing.push('SIP_TRUNK_PASSWORD');
    return missing;
  }

  isConfigured(): boolean {
    return this.missingEnvVars().length === 0;
  }

  async initiateCall(): Promise<OutboundCallResponse> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: 'FAILED',
        error: `SIP trunk is not configured. Missing: ${this.missingEnvVars().join(', ')}`,
      };
    }
    return {
      ok: false,
      status: 'FAILED',
      error: 'SIP INVITE requires a connected SIP-to-WebSocket media bridge (e.g. LiveKit SIP or Drachtio) at SIP_TRUNK_HOST.',
    };
  }

  async endCall(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'No active SIP bridge session.' };
  }

  async transferCall(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'SIP REFER transfer requires an active SIP bridge.' };
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    if (!this.isConfigured()) {
      return {
        ok: false,
        message: `Missing server environment variables: ${this.missingEnvVars().join(', ')}`,
        latencyMs: Date.now() - start,
      };
    }
    return {
      ok: true,
      message: `SIP trunk configured for host ${process.env.SIP_TRUNK_HOST}`,
      latencyMs: Date.now() - start,
    };
  }
}

export const telephonyRegistry: Record<'twilio' | 'exotel' | 'sip', TelephonyProvider> = {
  twilio: new TwilioTelephonyProvider(),
  exotel: new ExotelTelephonyProvider(),
  sip: new SipTelephonyProvider(),
};

export function getProviderDiagnostics() {
  const twilio = telephonyRegistry.twilio;
  const exotel = telephonyRegistry.exotel;
  const sip = telephonyRegistry.sip;
  const geminiReady = hasGeminiApiKey();

  return {
    appUrl: process.env.APP_URL || '',
    gcpProjectId: process.env.GCP_PROJECT_ID || 'geminisprint26del-4611',
    gcpRegion: process.env.GCP_REGION || 'asia-south1',
    geminiLiveRegion: process.env.GEMINI_LIVE_REGION || 'us-central1',
    providers: {
      geminiLive: {
        name: 'Gemini Live API (gemini-4-live)',
        configured: geminiReady,
        missingEnvVars: geminiReady ? [] : ['GEMINI_API_KEY'],
        mode: geminiReady ? 'live' : 'unconfigured',
        notes: geminiReady
          ? 'Real-time full-duplex audio + barge-in ready in Voice Playground & Media Streams bridge.'
          : 'Configure GEMINI_API_KEY in Settings > Secrets.',
      },
      geminiFlash: {
        name: 'Gemini Flash Interactions (gemini-4-hydrogen)',
        configured: geminiReady,
        missingEnvVars: geminiReady ? [] : ['GEMINI_API_KEY'],
        mode: geminiReady ? 'live' : 'unconfigured',
        notes: 'Handles post-call structured summaries, RAG text fallback, and 15-case agent evals.',
      },
      twilio: {
        name: twilio.displayName,
        configured: twilio.isConfigured(),
        missingEnvVars: twilio.missingEnvVars(),
        supportsMediaStreams: twilio.supportsMediaStreams,
        supportsHumanTakeover: twilio.supportsHumanTakeover,
        callerIdMasked: process.env.TWILIO_PHONE_NUMBER
          ? `${process.env.TWILIO_PHONE_NUMBER.slice(0, 4)}•••${process.env.TWILIO_PHONE_NUMBER.slice(-3)}`
          : null,
        notes: twilio.isConfigured()
          ? 'Real outbound PSTN calling enabled via Twilio Media Streams.'
          : 'Add Twilio credentials to server secrets to enable Real Calling Mode. Demo Mode remains active.',
      },
      exotel: {
        name: exotel.displayName,
        configured: exotel.isConfigured(),
        missingEnvVars: exotel.missingEnvVars(),
        supportsMediaStreams: exotel.supportsMediaStreams,
        supportsHumanTakeover: exotel.supportsHumanTakeover,
        notes: exotel.isConfigured()
          ? 'Exotel India PSTN adapter credentials detected.'
          : 'Configure Exotel credentials for Indian DLT/ExoPhone PSTN routing.',
      },
      sip: {
        name: sip.displayName,
        configured: sip.isConfigured(),
        missingEnvVars: sip.missingEnvVars(),
        supportsMediaStreams: sip.supportsMediaStreams,
        supportsHumanTakeover: sip.supportsHumanTakeover,
        notes: 'Provider-independent SIP trunk adapter interface.',
      },
    },
  };
}
