import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Volume2,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { KnowledgeDoc, LanguageCode, VoiceAgent } from '../types/dialwise';

interface VoicePlaygroundViewProps {
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  geminiConfigured: boolean;
  initialAgentId?: string;
  onUpdateAgent: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onPersistSideEffect: (sideEffect: { collection: string; record: Record<string, unknown> }) => Promise<void>;
  onLogAudit: (action: string, resourceType: string, detail: string, resourceId?: string) => Promise<void>;
}

interface PlaygroundTurn {
  id: string;
  speaker: 'ai' | 'human' | 'system';
  text: string;
  timestamp: string;
}

interface PlaygroundToolEvent {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: string;
  message: string;
  sideEffect?: { collection: string; record: Record<string, unknown> } | null;
  persisted?: boolean;
}

interface EvalReport {
  overallScore: number;
  passed: boolean;
  dimensions: {
    answerRelevance: number;
    knowledgeAccuracy: number;
    instructionCompliance: number;
    toolExecutionAccuracy: number;
    conversationalNaturalness: number;
    responseLatencyScore: number;
    unknownAnswerHandling: number;
  };
  cases: {
    id: string;
    category: string;
    prompt: string;
    passed: boolean;
    score: number;
    note: string;
  }[];
  evaluatedAt: string;
}

/**
 * Resamples browser microphone Float32 PCM from the device's actual sampleRate (e.g. 48 kHz or 44.1 kHz)
 * down to 16 kHz required by Gemini Live API so speech is never slowed down or distorted.
 */
function resampleFloat32To16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000 || inputSampleRate <= 0) {
    return input;
  }
  const ratio = inputSampleRate / 16000;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      output[i] = input[Math.min(start, input.length - 1)] || 0;
    } else {
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      output[i] = sum / (end - start);
    }
  }
  return output;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const count = Math.floor(bytes.length / 2);
  const floats = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

export function VoicePlaygroundView({
  agents,
  knowledgeDocs,
  geminiConfigured,
  initialAgentId,
  onUpdateAgent,
  onPersistSideEffect,
  onLogAudit,
}: VoicePlaygroundViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState(initialAgentId || agents[0]?.id || '');
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [mode, setMode] = useState<'live_voice' | 'text_fallback'>('live_voice');
  const [sessionStatus, setSessionStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [micMuted, setMicMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [turns, setTurns] = useState<PlaygroundTurn[]>([]);
  const [toolEvents, setToolEvents] = useState<PlaygroundToolEvent[]>([]);
  const [textInput, setTextInput] = useState('');
  const [sendingText, setSendingText] = useState(false);

  const [evaluating, setEvaluating] = useState(false);
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null);

  useEffect(() => {
    if (initialAgentId && agents.some((a) => a.id === initialAgentId)) {
      setSelectedAgentId(initialAgentId);
    }
  }, [initialAgentId, agents]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) || agents[0] || null,
    [agents, selectedAgentId]
  );

  const agentDocs = useMemo(
    () => knowledgeDocs.filter((d) => d.agentId === selectedAgent?.id),
    [knowledgeDocs, selectedAgent?.id]
  );

  // Refs to prevent stale closures inside audio callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const micMutedRef = useRef(false);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  useEffect(() => {
    if (selectedAgent) {
      setLanguage(selectedAgent.language);
    }
  }, [selectedAgent?.id, selectedAgent?.language]);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  const flushPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    setAiSpeaking(false);
  };

  const playTestSpeakerChime = async () => {
    try {
      const ctx = new AudioContext();
      await ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.34);
      osc.onended = () => ctx.close().catch(() => {});
      toast.success('Speaker test tone played. If you heard a chime, audio playback is ready.');
    } catch {
      toast.error('Could not play audio. Check your browser speaker permissions and volume.');
    }
  };

  const schedulePcm24kPlayback = (base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const floats = base64Pcm24kToFloat32(base64Pcm);
    if (floats.length === 0) return;
    const audioBuffer = ctx.createBuffer(1, floats.length, 24000);
    audioBuffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.025, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    activeSourcesRef.current.push(source);
    setAiSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0) {
        setAiSpeaking(false);
      }
    };
  };

  const stopLiveSession = () => {
    flushPlaybackQueue();
    try {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stop' }));
      }
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    processorRef.current?.disconnect();
    processorRef.current = null;
    silentGainRef.current?.disconnect();
    silentGainRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    inputCtxRef.current?.close().catch(() => {});
    outputCtxRef.current?.close().catch(() => {});
    inputCtxRef.current = null;
    outputCtxRef.current = null;
    setMicLevel(0);
    setSessionStatus('idle');
  };

  useEffect(() => {
    return () => stopLiveSession();
  }, []);

  const appendTurn = (speaker: PlaygroundTurn['speaker'], text: string) => {
    if (!text.trim()) return;
    setTurns((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker && speaker !== 'system') {
        const updated = [...prev];
        updated[updated.length - 1] = { ...last, text: `${last.text} ${text}`.trim() };
        return updated;
      }
      return [
        ...prev,
        {
          id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text: text.trim(),
          timestamp: new Date().toLocaleTimeString(),
        },
      ];
    });
  };

  const startLiveVoiceSession = async () => {
    if (!selectedAgent) {
      toast.error('Select or create an AI agent first.');
      return;
    }
    if (!geminiConfigured) {
      toast.error('GEMINI_API_KEY is missing on the server. Switching to configuration notice.');
      return;
    }

    stopLiveSession();
    setSessionStatus('connecting');
    setTurns([
      {
        id: `sys-${Date.now()}`,
        speaker: 'system',
        text: `Connecting live full-duplex microphone session to gemini-4-live (${selectedAgent.voiceName} · ${language})…`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);

    try {
      // Create and resume AudioContexts immediately on the click gesture so browser autoplay never mutes output
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      await Promise.all([inputCtx.resume().catch(() => {}), outputCtx.resume().catch(() => {})]);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/playground`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            agent: { ...selectedAgent, language },
            knowledgeDocs: agentDocs.map((d) => ({
              id: d.id,
              title: d.title,
              sourceType: d.sourceType,
              content: d.content,
            })),
            contactName: 'Voice Playground Tester',
          })
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'ready') {
          setSessionStatus('connected');
          appendTurn(
            'system',
            `Live voice connected (${msg.language || language} · mic ${inputCtx.sampleRate} Hz -> 16 kHz PCM). Speak naturally or interrupt anytime.`
          );

          // Stream true 16 kHz PCM mic audio routed through a 0-gain node to prevent speaker echo/feedback
          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;
          processorRef.current = processor;
          silentGainRef.current = silentGain;
          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);

          processor.onaudioprocess = (e) => {
            const rawChannel = e.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < rawChannel.length; i++) sum += rawChannel[i] * rawChannel[i];
            const rms = Math.sqrt(sum / rawChannel.length);
            setMicLevel(Math.min(100, Math.round(rms * 360)));

            if (!micMutedRef.current && ws.readyState === WebSocket.OPEN) {
              const pcm16k = resampleFloat32To16k(rawChannel, inputCtx.sampleRate);
              ws.send(
                JSON.stringify({
                  type: 'audio',
                  data: float32ToPcm16Base64(pcm16k),
                })
              );
            }
          };
        } else if (msg.type === 'audio' && msg.data) {
          schedulePcm24kPlayback(msg.data);
        } else if (msg.type === 'interrupted') {
          flushPlaybackQueue();
          appendTurn('system', 'Barge-in detected — AI speech interrupted and audio buffer flushed.');
        } else if (msg.type === 'input_transcript' && msg.text) {
          appendTurn('human', msg.text);
        } else if (msg.type === 'output_transcript' && msg.text) {
          appendTurn('ai', msg.text);
        } else if (msg.type === 'opt_out_triggered') {
          appendTurn('system', msg.message);
          toast.warning('Opt-out phrase detected during playground test.');
        } else if (msg.type === 'tool_executed') {
          setToolEvents((prev) => [
            {
              id: msg.id,
              toolName: msg.toolName,
              args: msg.args || {},
              status: msg.status,
              message: msg.message,
              sideEffect: msg.sideEffect,
              persisted: false,
            },
            ...prev,
          ]);
          appendTurn('system', `Tool [${msg.toolName}] → ${msg.status}: ${msg.message}`);
        } else if (msg.type === 'error') {
          setSessionStatus('error');
          appendTurn('system', `Voice error: ${msg.message}`);
          toast.error(msg.message);
        } else if (msg.type === 'closed') {
          setSessionStatus('idle');
        }
      };

      ws.onerror = () => {
        setSessionStatus('error');
        toast.error('WebSocket error connecting to Gemini Live voice server.');
      };
    } catch (err) {
      setSessionStatus('error');
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone access denied. Switch to Text Fallback Simulation below.';
      toast.error(msg);
      appendTurn('system', `${msg} — You can switch to Text Fallback Simulation mode.`);
    }
  };

  const handleLanguageChange = (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'update_language', language: nextLang }));
      appendTurn('system', `Switched live voice context language to ${nextLang}.`);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !textInput.trim()) return;
    const message = textInput.trim();
    setTextInput('');

    // If Live Voice session is active, send text directly into Live session
    if (mode === 'live_voice' && wsRef.current?.readyState === WebSocket.OPEN) {
      appendTurn('human', message);
      wsRef.current.send(JSON.stringify({ type: 'text', text: message }));
      return;
    }

    // Explicitly labeled Text Fallback Mode
    setSendingText(true);
    appendTurn('human', message);
    try {
      const history = turns
        .filter((t) => t.speaker !== 'system')
        .map((t) => ({ role: t.speaker === 'human' ? 'user' : 'assistant', text: t.text }));
      const res = await fetch('/api/playground/text-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent: { ...selectedAgent, language },
          knowledgeDocs: agentDocs.map((d) => ({
            id: d.id,
            title: d.title,
            sourceType: d.sourceType,
            content: d.content,
          })),
          history,
          userMessage: message,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Text fallback failed');

      appendTurn('ai', data.reply);
      if (data.toolOutcome) {
        setToolEvents((prev) => [
          {
            id: `tool-${Date.now()}`,
            toolName: data.toolOutcome.toolName,
            args: data.toolOutcome.args || {},
            status: data.toolOutcome.status,
            message: data.toolOutcome.message,
            sideEffect: data.toolOutcome.sideEffect,
          },
          ...prev,
        ]);
      }
      if (data.optOutDetected) {
        appendTurn('system', 'Opt-out detected — suppression rule triggered.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Text turn failed.');
    } finally {
      setSendingText(false);
    }
  };

  const handleRunEvaluation = async () => {
    if (!selectedAgent) return;
    setEvaluating(true);
    try {
      const res = await fetch('/api/playground/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent: selectedAgent,
          knowledgeDocs: agentDocs.map((d) => ({
            id: d.id,
            title: d.title,
            sourceType: d.sourceType,
            content: d.content,
          })),
        }),
      });
      const report: EvalReport & { error?: string } = await res.json();
      if (!res.ok) throw new Error(report.error || 'Evaluation failed');
      setEvalReport(report);
      await onUpdateAgent(selectedAgent.id, {
        validated: report.passed,
        lastEvalScore: report.overallScore,
      });
      await onLogAudit(
        'agent_evaluated',
        'agents',
        `15-case evaluation for ${selectedAgent.name}: ${report.overallScore}/100 (${report.passed ? 'PASSED' : 'FAILED'})`,
        selectedAgent.id
      );
      toast.success(
        report.passed
          ? `Agent validated (${report.overallScore}/100) and unlocked for campaigns.`
          : `Evaluation scored ${report.overallScore}/100 — review failed cases before launching campaigns.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">AI Voice Playground</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-microphone full-duplex testing on gemini-4-live with barge-in, tool inspection, and 15-case evaluation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedAgent?.id || ''}
            onChange={(e) => {
              stopLiveSession();
              setSelectedAgentId(e.target.value);
              setTurns([]);
              setToolEvents([]);
              setEvalReport(null);
            }}
            className="px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
          >
            {agents.length === 0 ? (
              <option value="">No agents available</option>
            ) : (
              agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.voiceName})
                </option>
              ))
            )}
          </select>

          <select
            value={language}
            onChange={(e) => handleLanguageChange(e.target.value as LanguageCode)}
            className="px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi (हिन्दी)</option>
            <option value="hinglish">Hinglish (Hindi + English)</option>
            <option value="en-US">English (US)</option>
          </select>

          <div className="inline-flex p-1 bg-[#111827] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMode('live_voice')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                mode === 'live_voice' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Live Mic Voice
            </button>
            <button
              type="button"
              onClick={() => {
                stopLiveSession();
                setMode('text_fallback');
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                mode === 'text_fallback' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Text Simulation Fallback
            </button>
          </div>
        </div>
      </div>

      {mode === 'text_fallback' && (
        <div className="bg-[#111827] border border-indigo-500/30 rounded-lg px-4 py-2.5 text-xs text-indigo-200">
          <strong>Text Simulation Fallback Active</strong> — Uses real Gemini Flash + RAG knowledge + Tool Policy Gateway without microphone audio. Switch to <strong>Live Mic Voice</strong> for full-duplex speech-to-speech on gemini-4-live.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Conversation & Voice Controls */}
        <div className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col min-h-[520px]">
          <div className="px-5 py-3.5 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {mode === 'live_voice' ? (
                sessionStatus === 'connected' ? (
                  <button
                    type="button"
                    onClick={stopLiveSession}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg whitespace-nowrap"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    End Voice Session
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!selectedAgent || sessionStatus === 'connecting'}
                    onClick={startLiveVoiceSession}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-lg whitespace-nowrap"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {sessionStatus === 'connecting' ? 'Connecting…' : 'Start Live Voice Test'}
                  </button>
                )
              ) : (
                <span className="text-xs font-medium text-indigo-300">
                  Text Fallback Simulation Ready
                </span>
              )}

              {sessionStatus === 'connected' && (
                <>
                  <button
                    type="button"
                    onClick={() => setMicMuted((m) => !m)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg whitespace-nowrap"
                  >
                    {micMuted ? <MicOff className="w-3.5 h-3.5 text-red-400" /> : <Mic className="w-3.5 h-3.5 text-teal-400" />}
                    {micMuted ? 'Unmute Mic' : 'Mute Mic'}
                  </button>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Mic className="w-3.5 h-3.5 text-teal-400" />
                    <div className="w-20 h-1.5 bg-slate-800 rounded-full overflow-hidden" title="Microphone input level">
                      <div
                        className="h-full bg-teal-400 transition-all duration-75"
                        style={{ width: `${micMuted ? 0 : micLevel}%` }}
                      />
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                      aiSpeaking ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    <Volume2 className={`w-3.5 h-3.5 ${aiSpeaking ? 'animate-pulse text-emerald-400' : 'text-slate-500'}`} />
                    {aiSpeaking ? 'AI Speaking' : 'Listening'}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={playTestSpeakerChime}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 rounded-md whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5 text-teal-400" />
                Test Speaker
              </button>
              <button
                type="button"
                onClick={() => {
                  setTurns([]);
                  setToolEvents([]);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-100 rounded-md"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          </div>

          {/* Live Transcript Stream */}
          <div className="flex-1 p-5 overflow-y-auto space-y-3 max-h-[380px]">
            {turns.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-2">
                <Mic className="w-7 h-7 text-slate-600" />
                <div className="text-sm font-medium text-slate-300">
                  Speak naturally or send a test utterance
                </div>
                <p className="text-xs text-slate-500 max-w-md">
                  Try interrupting mid-sentence, asking about verified pricing, asking an unknown question, requesting a site visit/order, or testing opt-out phrases like &ldquo;stop calling me&rdquo;.
                </p>
              </div>
            ) : (
              turns.map((t) => (
                <div
                  key={t.id}
                  className={`flex flex-col ${
                    t.speaker === 'human'
                      ? 'items-end'
                      : t.speaker === 'system'
                        ? 'items-center'
                        : 'items-start'
                  }`}
                >
                  {t.speaker === 'system' ? (
                    <div className="text-[11px] font-mono text-slate-400 bg-[#0B1120] border border-slate-800 px-3 py-1 rounded">
                      {t.text}
                    </div>
                  ) : (
                    <div
                      className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                        t.speaker === 'human'
                          ? 'bg-teal-600/20 border border-teal-500/30 text-slate-100'
                          : 'bg-[#0B1120] border border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="text-[10px] font-mono text-slate-400 mb-1">
                        {t.speaker === 'human' ? 'CALLER' : selectedAgent?.name || 'AI AGENT'} · {t.timestamp}
                      </div>
                      {t.text}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Text input (works in both Live Voice mid-session & Text Fallback) */}
          <form
            onSubmit={handleSendText}
            className="p-3.5 border-t border-slate-800/90 flex items-center gap-2"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                mode === 'live_voice'
                  ? 'Optional: type a caller turn or interruption into the live session…'
                  : 'Type a simulated caller message (English, Hindi, or Hinglish)…'
              }
              className="flex-1 px-3.5 py-2 text-xs bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
            />
            <button
              type="submit"
              disabled={!selectedAgent || sendingText || !textInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-lg whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingText ? 'Sending…' : 'Send'}
            </button>
          </form>
        </div>

        {/* Right Column: Tool Inspector & 15-Case Evaluation Gate */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Wrench className="w-4 h-4 text-teal-400" />
                Live Tool Execution Inspector
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {toolEvents.length} calls
              </span>
            </div>

            {toolEvents.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Validated tool calls and approval triggers appear here in real time.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {toolEvents.map((ev) => (
                  <div key={ev.id} className="p-3 bg-[#0B1120] border border-slate-800 rounded-lg space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-medium text-teal-300">{ev.toolName}</span>
                      <span
                        className={`text-[11px] font-mono ${
                          ev.status === 'executed'
                            ? 'text-emerald-400'
                            : ev.status === 'requires_approval'
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{ev.message}</p>
                    <pre className="text-[10px] font-mono text-slate-500 overflow-x-auto">
                      {JSON.stringify(ev.args)}
                    </pre>
                    {ev.sideEffect && !ev.persisted && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onPersistSideEffect(ev.sideEffect!);
                          setToolEvents((prev) =>
                            prev.map((item) =>
                              item.id === ev.id ? { ...item, persisted: true } : item
                            )
                          );
                          toast.success(`Saved validated record to ${ev.sideEffect!.collection}.`);
                        }}
                        className="text-[11px] font-medium text-teal-400 hover:text-teal-300"
                      >
                        Save Record to Firestore ({ev.sideEffect.collection}) →
                      </button>
                    )}
                    {ev.persisted && (
                      <div className="text-[11px] text-emerald-400">Saved to Firestore</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Automated 15-Case Evaluation Gate */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <ClipboardCheck className="w-4 h-4 text-indigo-400" />
                15-Case Agent Evaluation
              </div>
              {selectedAgent && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  Last: {selectedAgent.lastEvalScore || 0}/100
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Audits 7 quality dimensions across 15 cases including prompt-injection attacks, Hinglish adaptation, unknown-answer refusal, and opt-out compliance. Passing unlocks campaign launch.
            </p>
            <button
              type="button"
              disabled={!selectedAgent || evaluating}
              onClick={handleRunEvaluation}
              className="w-full py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
            >
              {evaluating ? 'Running 15-Case Audit…' : 'Run Evaluation Suite'}
            </button>

            {evalReport && (
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    {evalReport.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-400" />
                    )}
                    {evalReport.passed ? 'Validated for Campaigns' : 'Remediation Required'}
                  </span>
                  <span className="text-base font-bold font-mono tabular-nums text-teal-400">
                    {evalReport.overallScore}/100
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {Object.entries(evalReport.dimensions).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between bg-[#0B1120] px-2.5 py-1.5 rounded border border-slate-800/80"
                    >
                      <span className="text-slate-400 truncate">
                        {k.replace(/([A-Z])/g, ' $1').trim()}
                      </span>
                      <span className="font-mono tabular-nums text-slate-200">{v}</span>
                    </div>
                  ))}
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1.5">
                  {evalReport.cases.map((c) => (
                    <div
                      key={c.id}
                      className="p-2 bg-[#0B1120] border border-slate-800/80 rounded text-[11px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-slate-300">
                          {c.id} · {c.category}
                        </span>
                        <span className={c.passed ? 'text-emerald-400 font-mono' : 'text-red-400 font-mono'}>
                          {c.passed ? 'PASS' : 'FAIL'} ({c.score})
                        </span>
                      </div>
                      <p className="text-slate-400 mt-0.5">{c.note}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
