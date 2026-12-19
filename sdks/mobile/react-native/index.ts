/**
 * @dialwise/react-native (v0.1.0 - Local Unpublished Package)
 * Integrates Dialwise AI Voice Sessions into existing React Native apps via backend-issued short-lived tokens.
 */
export interface DialwiseMobileSessionConfig {
  baseUrl: string;
  agentId: string;
  fetchSessionToken: () => Promise<{ sessionId: string; sessionToken: string; wsUrl: string }>;
  onStateChange?: (state: 'idle' | 'connecting' | 'active' | 'backgrounded' | 'reconnecting' | 'ended') => void;
  onTranscript?: (event: { speaker: 'user' | 'ai'; text: string; timestamp: string }) => void;
}

export class DialwiseReactNativeClient {
  private sessionId: string | null = null;
  private token: string | null = null;
  private ws: WebSocket | null = null;

  constructor(private readonly config: DialwiseMobileSessionConfig) {}

  async startSession(): Promise<{ sessionId: string }> {
    this.config.onStateChange?.('connecting');
    const auth = await this.config.fetchSessionToken();
    this.sessionId = auth.sessionId;
    this.token = auth.sessionToken;
    this.ws = new WebSocket(auth.wsUrl);
    this.ws.onopen = () => this.config.onStateChange?.('active');
    this.ws.onclose = () => this.config.onStateChange?.('ended');
    return { sessionId: auth.sessionId };
  }

  handleAppStateChange(nextAppState: 'active' | 'background' | 'inactive'): void {
    if (nextAppState === 'background') {
      this.config.onStateChange?.('backgrounded');
    } else if (nextAppState === 'active' && this.sessionId) {
      this.config.onStateChange?.('active');
    }
  }

  async sendMessage(text: string): Promise<string> {
    if (!this.sessionId || !this.token) throw new Error('Start a session first.');
    const res = await fetch(
      `${this.config.baseUrl.replace(/\/$/, '')}/api/v1/voice/sessions/${encodeURIComponent(this.sessionId)}/message`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ text }),
      }
    );
    const data = (await res.json()) as { reply?: string };
    return data.reply || '';
  }

  endSession(): void {
    this.ws?.close();
    this.ws = null;
    this.sessionId = null;
    this.token = null;
    this.config.onStateChange?.('ended');
  }
}
