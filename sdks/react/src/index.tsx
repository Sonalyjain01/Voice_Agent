import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DialwiseWebClient,
  type DialwiseConnectionStatus,
  type DialwiseTranscriptEvent,
  type DialwiseWebClientConfig,
} from '../../web/src/index.ts';

export function useDialwiseVoice(config: Omit<DialwiseWebClientConfig, 'onStatusChange' | 'onTranscript' | 'onError'>) {
  const [status, setStatus] = useState<DialwiseConnectionStatus>('idle');
  const [transcript, setTranscript] = useState<DialwiseTranscriptEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const clientRef = useRef<DialwiseWebClient | null>(null);

  useEffect(() => {
    const client = new DialwiseWebClient({
      ...config,
      onStatusChange: setStatus,
      onTranscript: (entry) => setTranscript((prev) => [...prev, entry]),
      onError: (err) => setError(err.message),
    });
    clientRef.current = client;
    return () => client.stop();
  }, [config.baseUrl, config.agentId, config.language]);

  const start = useCallback(
    async (enableMicrophone = true) => {
      setError(null);
      return clientRef.current?.start({ enableMicrophone });
    },
    []
  );

  const sendMessage = useCallback(async (text: string) => {
    return clientRef.current?.sendMessage(text);
  }, []);

  const stop = useCallback(() => {
    clientRef.current?.stop();
  }, []);

  return { status, transcript, error, start, sendMessage, stop };
}
