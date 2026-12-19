export type DialwiseConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error';

export interface DialwiseTranscriptEvent {
  speaker: 'user' | 'ai';
  text: string;
  timestamp: string;
}

export interface DialwiseWebClientConfig {
  baseUrl: string;
  agentId: string;
  /** Short-lived token minted by YOUR backend via POST /api/v1/voice/sessions (never embed sk_live_ in frontend!). */
  getSessionToken: () => Promise<{ sessionId: string; sessionToken: string; wsUrl?: string }>;
  language?: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
  autoReconnect?: boolean;
  onStatusChange?: (status: DialwiseConnectionStatus) => void;
  onTranscript?: (entry: DialwiseTranscriptEvent) => void;
  onError?: (err: Error) => void;
}

export class DialwiseWebClient {
  private readonly cfg: DialwiseWebClientConfig;
  private status: DialwiseConnectionStatus = 'idle';
  private sessionId: string | null = null;
  private sessionToken: string | null = null;
  private mediaStream: MediaStream | null = null;
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;

  constructor(config: DialwiseWebClientConfig) {
    this.cfg = config;
  }

  private setStatus(next: DialwiseConnectionStatus) {
    this.status = next;
    this.cfg.onStatusChange?.(next);
  }

  getStatus(): DialwiseConnectionStatus {
    return this.status;
  }

  async requestMicrophonePermission(): Promise<MediaStream> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser microphone capture is unavailable in this environment.');
    }
    this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    return this.mediaStream;
  }

  async start(options: { enableMicrophone?: boolean } = {}): Promise<{ sessionId: string }> {
    this.setStatus('connecting');
    try {
      if (options.enableMicrophone) {
        await this.requestMicrophonePermission();
      }
      const auth = await this.cfg.getSessionToken();
      this.sessionId = auth.sessionId;
      this.sessionToken = auth.sessionToken;
      if (auth.wsUrl && typeof WebSocket !== 'undefined') {
        this.connectWebSocket(auth.wsUrl);
      } else {
        this.setStatus('connected');
      }
      return { sessionId: auth.sessionId };
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Failed to start Dialwise voice session');
      this.setStatus('error');
      this.cfg.onError?.(error);
      throw error;
    }
  }

  private connectWebSocket(wsUrl: string) {
    this.ws = new WebSocket(wsUrl);
    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.setStatus('connected');
    };
    this.ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg.type === 'transcript' && msg.text) {
          this.cfg.onTranscript?.({
            speaker: msg.speaker === 'user' ? 'user' : 'ai',
            text: String(msg.text),
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        // ignore non-JSON frames
      }
    };
    this.ws.onclose = () => {
      if (this.status !== 'ended' && this.cfg.autoReconnect !== false && this.reconnectAttempts < 3) {
        this.reconnectAttempts += 1;
        this.setStatus('reconnecting');
        setTimeout(() => this.connectWebSocket(wsUrl), 1000 * this.reconnectAttempts);
      }
    };
  }

  async sendMessage(text: string): Promise<{ reply: string }> {
    if (!this.sessionId || !this.sessionToken) {
      throw new Error('Call start() before sending messages.');
    }
    this.cfg.onTranscript?.({ speaker: 'user', text, timestamp: new Date().toISOString() });
    const res = await fetch(
      `${this.cfg.baseUrl.replace(/\/$/, '')}/api/v1/voice/sessions/${encodeURIComponent(this.sessionId)}/message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.sessionToken}`,
        },
        body: JSON.stringify({ text }),
      }
    );
    const data = (await res.json()) as { reply?: string; error?: { message?: string } };
    if (!res.ok || !data.reply) {
      throw new Error(data.error?.message || 'Failed to receive AI agent reply.');
    }
    this.cfg.onTranscript?.({ speaker: 'ai', text: data.reply, timestamp: new Date().toISOString() });
    return { reply: data.reply };
  }

  stop(): void {
    this.setStatus('ended');
    this.ws?.close();
    this.ws = null;
    this.mediaStream?.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
  }
}
