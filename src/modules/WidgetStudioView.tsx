import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  Code2,
  Copy,
  Globe,
  MessageSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DeveloperAppRecord,
  LanguageCode,
  NavModuleId,
  VoiceAgent,
  VoiceWidgetRecord,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

interface WidgetStudioViewProps {
  ownerId: string;
  developerApps: DeveloperAppRecord[];
  agents: VoiceAgent[];
  voiceWidgets: VoiceWidgetRecord[];
  onCreateWidget: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteWidget: (id: string) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onNavigate: (id: NavModuleId) => void;
}

type SnippetTab = 'html' | 'react' | 'nextjs' | 'vue' | 'angular';

export function WidgetStudioView({
  ownerId,
  developerApps,
  agents,
  voiceWidgets,
  onCreateWidget,
  onDeleteWidget,
  onLogAudit,
  onNavigate,
}: WidgetStudioViewProps) {
  const activeApps = developerApps.filter((a) => a.status === 'active');

  const [widgetName, setWidgetName] = useState('Website Voice Concierge');
  const [selectedAppId, setSelectedAppId] = useState(activeApps[0]?.id || '');
  const [selectedAgentId, setSelectedAgentId] = useState(agents[0]?.id || '');
  const [buttonLabel, setButtonLabel] = useState('Talk to AI');
  const [greeting, setGreeting] = useState(
    'Hello! I am an AI voice assistant. Ask me anything about our plans, pricing, or bookings.'
  );
  const [brandColor, setBrandColor] = useState('#0d9488');
  const [position, setPosition] = useState<'bottom-right' | 'bottom-left'>('bottom-right');
  const [avatarInitials, setAvatarInitials] = useState('DW');
  const [languages, setLanguages] = useState<LanguageCode[]>(['en-IN', 'hi-IN']);
  const [allowedOriginsText, setAllowedOriginsText] = useState(
    typeof window !== 'undefined' ? window.location.origin : 'https://yourdomain.com'
  );
  const [maxDurationSec, setMaxDurationSec] = useState(300);
  const [dailySessionLimit, setDailySessionLimit] = useState(500);
  const [saving, setSaving] = useState(false);

  // Code snippet tab
  const [snippetTab, setSnippetTab] = useState<SnippetTab>('html');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  // Live Interactive Preview state
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewSessionId, setPreviewSessionId] = useState<string | null>(null);
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [previewMessages, setPreviewMessages] = useState<{ speaker: 'ai' | 'user'; text: string }[]>([]);
  const [previewInput, setPreviewInput] = useState('');
  const [previewSending, setPreviewSending] = useState(false);
  const [previewStatus, setPreviewStatus] = useState('Ready · Click Send to mint short-lived session token');

  const selectedApp = activeApps.find((a) => a.id === selectedAppId) || activeApps[0] || null;
  const selectedAgent = agents.find((a) => a.id === selectedAgentId) || agents[0] || null;
  const originBase =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-dialwise-host';

  const toggleLanguage = (lang: LanguageCode) => {
    setLanguages((prev) =>
      prev.includes(lang) ? (prev.length > 1 ? prev.filter((l) => l !== lang) : prev) : [...prev, lang]
    );
  };

  const handleSaveWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApp) {
      toast.error('Create an active Developer App in Developer Portal first.');
      return;
    }
    if (!selectedAgent) {
      toast.error('Create at least one AI Voice Agent first.');
      return;
    }
    setSaving(true);
    try {
      const id = makeSafeId('widget');
      const allowedOrigins = allowedOriginsText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onCreateWidget(id, {
        appId: selectedApp.id,
        name: widgetName.trim() || 'Voice Widget',
        agentId: selectedAgent.id,
        agentName: selectedAgent.name,
        buttonLabel: buttonLabel.trim() || 'Talk to AI',
        greeting: greeting.trim(),
        brandColor,
        position,
        avatarInitials: avatarInitials.trim().slice(0, 3).toUpperCase() || 'AI',
        languages,
        allowedOrigins,
        maxSessionDurationSec: maxDurationSec,
        dailySessionLimit,
        enabled: true,
      });
      await onLogAudit(
        'voice_widget_created',
        'voice_widgets',
        `Saved embeddable voice widget "${widgetName}" bound to agent "${selectedAgent.name}".`,
        id
      );
      toast.success('Voice widget saved to Firestore.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save voice widget.');
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewSend = async () => {
    const text = previewInput.trim();
    if (!text) return;
    setPreviewInput('');
    setPreviewSending(true);
    try {
      let sid = previewSessionId;
      let tok = previewToken;

      if (!sid || !tok) {
        setPreviewStatus('Minting short-lived HMAC-SHA256 JWT token…');
        // Ensure a runtime app exists for preview
        let targetAppId = selectedApp?.id;
        if (!targetAppId) {
          const tempRes = await fetch('/api/v1/developer/apps', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ownerId,
              name: 'Widget Studio Preview App',
              environment: 'sandbox',
              allowedOrigins: [originBase],
            }),
          });
          const tempJson = await tempRes.json();
          targetAppId = tempJson.app?.id;
        } else {
          // Ensure persisted app is hydrated in runtime
          const checkRes = await fetch(`/api/v1/developer/apps/${encodeURIComponent(targetAppId)}`);
          if (checkRes.status === 404 && selectedApp) {
            await fetch('/api/v1/developer/apps', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: selectedApp.id,
                ownerId,
                name: selectedApp.name,
                environment: selectedApp.environment,
                allowedOrigins: [originBase, ...(selectedApp.allowedOrigins || [])],
              }),
            });
          }
        }

        const sesRes = await fetch('/api/v1/voice/sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(targetAppId ? { 'X-Dialwise-Portal-App': targetAppId } : {}),
          },
          body: JSON.stringify({
            agentId: selectedAgent?.id || 'demo_widget_agent',
            agentName: selectedAgent?.name || widgetName,
            language: languages[0] || 'en-IN',
            maxDurationSec,
          }),
        });
        const sesJson = await sesRes.json();
        if (!sesRes.ok) {
          throw new Error(sesJson.error?.message || 'Unable to start widget session.');
        }
        sid = sesJson.session.id;
        tok = sesJson.sessionToken;
        setPreviewSessionId(sid);
        setPreviewToken(tok);
        setPreviewStatus(`Connected · Session ${(sid || '').slice(0, 11)} · Short-lived JWT`);
        setPreviewMessages([{ speaker: 'ai', text: greeting }]);
      }

      if (!sid || !tok) {
        throw new Error('Unable to establish a valid widget voice session.');
      }

      setPreviewMessages((prev) => [...prev, { speaker: 'user', text }]);
      const msgRes = await fetch(`/api/v1/voice/sessions/${encodeURIComponent(sid)}/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({ text }),
      });
      const msgJson = await msgRes.json();
      if (!msgRes.ok) {
        throw new Error(msgJson.error?.message || 'AI voice reply failed.');
      }
      setPreviewMessages((prev) => [...prev, { speaker: 'ai', text: msgJson.reply }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Preview error');
      setPreviewStatus('Error · Check Developer App configuration');
    } finally {
      setPreviewSending(false);
    }
  };

  const snippets = useMemo<Record<SnippetTab, string>>(() => {
    const pubKey = selectedApp?.publicKey || 'pk_test_YOUR_PUBLIC_KEY';
    const agentId = selectedAgent?.id || 'YOUR_AGENT_ID';
    const agentName = selectedAgent?.name || widgetName;
    const lang = languages[0] || 'en-IN';
    return {
      html: `<!-- Safe zero-dependency embed: zero secret keys in browser -->
<script src="${originBase}/embed/dialwise-widget.js" defer></script>
<script>
  window.addEventListener('load', function () {
    window.DialwiseWidget.mount({
      publicKey: '${pubKey}',
      agentId: '${agentId}',
      agentName: '${agentName.replace(/'/g, "\\'")}',
      buttonLabel: '${buttonLabel.replace(/'/g, "\\'")}',
      greeting: '${greeting.replace(/'/g, "\\'")}',
      brandColor: '${brandColor}',
      position: '${position}',
      avatarInitials: '${avatarInitials}',
      language: '${lang}',
      // Recommended for production: mint short-lived session token on your backend
      getSessionToken: async () => {
        const res = await fetch('/api/dialwise-session', { method: 'POST' });
        return res.json(); // returns { sessionId, token }
      }
    });
  });
</script>`,
      react: `// Local SDK package: /sdks/react (@dialwise/react v0.1.0 - Unpublished local package)
import { DialwiseVoiceButton } from '@dialwise/react';

export function SupportWidget() {
  return (
    <DialwiseVoiceButton
      baseUrl="${originBase}"
      agentId="${agentId}"
      label="${buttonLabel}"
      language="${lang}"
      // Backend route mints short-lived JWT with your server-side sk_live_* key
      getSessionToken={async () => {
        const res = await fetch('/api/dialwise-session', { method: 'POST' });
        const data = await res.json();
        return { sessionId: data.session.id, sessionToken: data.sessionToken };
      }}
    />
  );
}`,
      nextjs: `// app/api/dialwise-session/route.ts (Server Route - keeps DIALWISE_SECRET_KEY private)
import { NextResponse } from 'next/server';

export async function POST() {
  const res = await fetch('${originBase}/api/v1/voice/sessions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: \`Bearer \${process.env.DIALWISE_SECRET_KEY}\`,
    },
    body: JSON.stringify({
      agentId: '${agentId}',
      language: '${lang}',
      maxDurationSec: ${maxDurationSec},
    }),
  });
  return NextResponse.json(await res.json(), { status: res.status });
}`,
      vue: `<!-- Vue 3 Component using @dialwise/web local SDK -->
<script setup lang="ts">
import { ref } from 'vue';
import { DialwiseWebVoiceClient } from '@dialwise/web';

const client = new DialwiseWebVoiceClient({ baseUrl: '${originBase}' });
const reply = ref('');

async function talk(message: string) {
  const tokenResp = await fetch('/api/dialwise-session', { method: 'POST' }).then((r) => r.json());
  client.attachSession(tokenResp.session.id, tokenResp.sessionToken);
  const turn = await client.sendMessage(message);
  reply.value = turn.reply;
}
</script>`,
      angular: `// Angular Service using short-lived session token from your backend
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class DialwiseVoiceService {
  constructor(private http: HttpClient) {}

  async createSession() {
    return firstValueFrom(
      this.http.post<{ session: { id: string }; sessionToken: string }>('/api/dialwise-session', {})
    );
  }
}`,
    };
  }, [
    selectedApp,
    selectedAgent,
    widgetName,
    languages,
    originBase,
    buttonLabel,
    greeting,
    brandColor,
    position,
    avatarInitials,
    maxDurationSec,
  ]);

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippets[snippetTab]);
      setCopiedSnippet(true);
      toast.success('Integration snippet copied');
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Embeddable AI Voice Widget Studio
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure, test live, and embed the zero-dependency <code className="text-teal-300">/embed/dialwise-widget.js</code> assistant on any website with origin restrictions and short-lived session tokens.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('developer-portal')}
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg"
        >
          Manage API Keys
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Widget Configurator */}
        <form
          onSubmit={handleSaveWidget}
          className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Widget Appearance & Guardrails
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Widget Name</label>
              <input
                type="text"
                value={widgetName}
                onChange={(e) => setWidgetName(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Developer Application</label>
              <select
                value={selectedApp?.id || ''}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                {activeApps.length === 0 ? (
                  <option value="">No active app (create in Developer Portal)</option>
                ) : (
                  activeApps.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.environment})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">AI Voice Agent</label>
              <select
                value={selectedAgent?.id || ''}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                {agents.length === 0 ? (
                  <option value="">No agent configured yet</option>
                ) : (
                  agents.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.name} ({ag.voiceName})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Launcher Button Text</label>
              <input
                type="text"
                value={buttonLabel}
                onChange={(e) => setButtonLabel(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Opening Greeting & AI Disclosure</label>
            <textarea
              rows={2}
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Brand Color</label>
              <div className="flex items-center gap-2 bg-[#0B1120] border border-slate-700 rounded-lg px-2 py-1.5">
                <input
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
                <span className="font-mono text-[11px] text-slate-200">{brandColor}</span>
              </div>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Position</label>
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value as 'bottom-right' | 'bottom-left')}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
              >
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Avatar Initials</label>
              <input
                type="text"
                maxLength={3}
                value={avatarInitials}
                onChange={(e) => setAvatarInitials(e.target.value.toUpperCase())}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Max Session Duration (sec)</label>
              <input
                type="number"
                min={30}
                max={1800}
                value={maxDurationSec}
                onChange={(e) => setMaxDurationSec(Number(e.target.value))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Daily Session Quota</label>
              <input
                type="number"
                min={10}
                max={100000}
                value={dailySessionLimit}
                onChange={(e) => setDailySessionLimit(Number(e.target.value))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Supported Languages</label>
            <div className="flex flex-wrap gap-2">
              {(['en-IN', 'hi-IN', 'hinglish', 'en-US'] as LanguageCode[]).map((lang) => (
                <label
                  key={lang}
                  className="inline-flex items-center gap-1.5 bg-[#0B1120] border border-slate-800 rounded px-2.5 py-1 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={languages.includes(lang)}
                    onChange={() => toggleLanguage(lang)}
                    className="accent-teal-500"
                  />
                  <span className="font-mono text-[11px] text-slate-200">{lang}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Allowed Website Origins</label>
            <input
              type="text"
              value={allowedOriginsText}
              onChange={(e) => setAllowedOriginsText(e.target.value)}
              placeholder="https://www.mybusiness.com"
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-medium rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving Widget…' : 'Save Embeddable Voice Widget'}
          </button>
        </form>

        {/* Live Interactive Widget Preview */}
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Live Interactive Widget Preview
              </h2>
            </div>
            <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Live /api/v1/voice/sessions
            </span>
          </div>

          <div className="relative flex-1 min-h-[360px] bg-[#0B1120] border border-slate-800 rounded-xl p-4 flex flex-col justify-end">
            <div className="absolute top-3 left-3 text-[11px] text-slate-500 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              <span>Simulated Host Website ({position})</span>
            </div>

            <div className={`flex flex-col ${position === 'bottom-left' ? 'items-start' : 'items-end'} gap-3`}>
              {previewOpen && (
                <div className="w-full max-w-[340px] bg-[#0F172A] border border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
                  <div className="px-3.5 py-3 bg-[#111827] border-b border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                        style={{ backgroundColor: brandColor }}
                      >
                        {avatarInitials || 'AI'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {selectedAgent?.name || widgetName}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{previewStatus}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(false)}
                      className="text-slate-400 hover:text-slate-100 text-sm px-1.5"
                    >
                      ×
                    </button>
                  </div>

                  <div className="h-48 overflow-y-auto p-3 space-y-2 text-xs">
                    {previewMessages.length === 0 ? (
                      <div className="bg-slate-800/80 text-slate-200 rounded-lg px-3 py-2 max-w-[90%]">
                        {greeting}
                      </div>
                    ) : (
                      previewMessages.map((m, idx) => (
                        <div
                          key={idx}
                          className={`flex ${m.speaker === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className="rounded-lg px-3 py-2 max-w-[88%] text-slate-100"
                            style={{
                              backgroundColor: m.speaker === 'user' ? brandColor : '#1e293b',
                            }}
                          >
                            {m.text}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-2.5 bg-[#111827] border-t border-slate-800 flex gap-2">
                    <input
                      type="text"
                      value={previewInput}
                      onChange={(e) => setPreviewInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handlePreviewSend();
                      }}
                      placeholder="Test a visitor question…"
                      className="flex-1 bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={previewSending}
                      onClick={handlePreviewSend}
                      style={{ backgroundColor: brandColor }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-white text-xs font-medium rounded-lg disabled:opacity-60"
                    >
                      <Send className="w-3 h-3" />
                      {previewSending ? '…' : 'Send'}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setPreviewOpen((o) => !o)}
                style={{ backgroundColor: brandColor }}
                className="px-4 py-2.5 rounded-full text-white text-xs font-semibold shadow-lg"
              >
                {buttonLabel || 'Talk to AI'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Framework Embed Snippets */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Drop-in Integration Snippets (Zero Client Secrets)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['html', 'react', 'nextjs', 'vue', 'angular'] as SnippetTab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSnippetTab(t)}
                className={`px-2.5 py-1 rounded text-xs font-medium uppercase ${
                  snippetTab === t
                    ? 'bg-teal-600 text-white'
                    : 'bg-[#0B1120] text-slate-400 hover:text-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
            <button
              type="button"
              onClick={copySnippet}
              className="inline-flex items-center gap-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs rounded"
            >
              {copiedSnippet ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
              Copy
            </button>
          </div>
        </div>

        <pre className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
          {snippets[snippetTab]}
        </pre>
      </div>

      {/* Saved Widgets Table */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          Saved Voice Widgets ({voiceWidgets.length})
        </h2>
        {voiceWidgets.length === 0 ? (
          <div className="text-xs text-slate-500 py-4">
            Save a configured widget above to manage its origin allowlist and session quotas.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 text-xs">
            {voiceWidgets.map((w) => (
              <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[11px] font-bold"
                    style={{ backgroundColor: w.brandColor || '#0d9488' }}
                  >
                    {w.avatarInitials}
                  </div>
                  <div>
                    <div className="font-medium text-slate-100">
                      {w.name}{' '}
                      <span className="text-slate-500 font-mono">· {w.agentName}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {w.position} · max {w.maxSessionDurationSec}s · {w.dailySessionLimit}/day ·{' '}
                      {w.languages?.join(', ')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteWidget(w.id)}
                  className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                  title="Delete widget"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
