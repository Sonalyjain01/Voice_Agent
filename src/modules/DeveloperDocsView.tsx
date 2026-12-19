import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Package,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { DeveloperAppRecord, VoiceAgent } from '../types/dialwise';

interface DeveloperDocsViewProps {
  ownerId: string;
  developerApps: DeveloperAppRecord[];
  agents: VoiceAgent[];
}

type DocSection = 'quickstart' | 'sdks' | 'explorer' | 'reference' | 'checklist';

interface SdkTargetGuide {
  id: string;
  label: string;
  category: 'Web' | 'Mobile' | 'Backend' | 'API';
  packageName: string;
  localPath: string;
  snippet: string;
}

const SDK_PACKAGES = [
  {
    pkg: '@dialwise/web',
    platform: 'Browser / Vanilla JS / Vue / Angular',
    version: '0.1.0',
    path: '/sdks/web',
    status: 'Local Unpublished Package (Pending npm availability & approval)',
  },
  {
    pkg: '@dialwise/react',
    platform: 'React & Next.js',
    version: '0.1.0',
    path: '/sdks/react',
    status: 'Local Unpublished Package (Pending npm availability & approval)',
  },
  {
    pkg: '@dialwise/node',
    platform: 'Node.js / TypeScript Backend',
    version: '0.1.0',
    path: '/sdks/node',
    status: 'Local Unpublished Package (Pending npm availability & approval)',
  },
  {
    pkg: 'dialwise',
    platform: 'Python Backend (3.9+)',
    version: '0.1.0',
    path: '/sdks/python',
    status: 'Local Unpublished Package (Pending PyPI availability & approval)',
  },
  {
    pkg: '@dialwise/react-native',
    platform: 'React Native (iOS & Android)',
    version: '0.1.0',
    path: '/sdks/mobile/react-native',
    status: 'Local Unpublished Package',
  },
  {
    pkg: 'dialwise_flutter',
    platform: 'Flutter (Dart)',
    version: '0.1.0',
    path: '/sdks/mobile/flutter',
    status: 'Local Unpublished Package',
  },
  {
    pkg: 'DialwiseVoiceSdk (Kotlin)',
    platform: 'Android Native',
    version: '0.1.0',
    path: '/sdks/mobile/android',
    status: 'Local Unpublished Source Module',
  },
  {
    pkg: 'DialwiseVoiceSdk (Swift)',
    platform: 'iOS Native',
    version: '0.1.0',
    path: '/sdks/mobile/ios',
    status: 'Local Unpublished Source Module',
  },
];

const ERROR_CODES = [
  { status: 400, code: 'VALIDATION_ERROR', meaning: 'Request body failed Zod schema validation or unsafe webhook URL.' },
  { status: 401, code: 'INVALID_API_KEY / INVALID_SESSION_TOKEN', meaning: 'Missing, expired, or revoked secret key / short-lived JWT.' },
  { status: 402, code: 'BUDGET_SAFEGUARD_BLOCKED', meaning: 'Real billable call blocked because monthlyBudgetUsd is 0.' },
  { status: 403, code: 'ORIGIN_NOT_ALLOWED / INSUFFICIENT_SCOPE', meaning: 'Browser Origin not in allowedOrigins or key lacks required scope.' },
  { status: 422, code: 'COMPLIANCE_BLOCKED', meaning: 'Call blocked by DNC, consent, calling-hours, or disclosure gate.' },
  { status: 429, code: 'RATE_LIMIT_EXCEEDED / DAILY_QUOTA_EXCEEDED', meaning: 'App exceeded per-minute rate limit or daily session quota.' },
];

export function DeveloperDocsView({ ownerId, developerApps, agents }: DeveloperDocsViewProps) {
  const [section, setSection] = useState<DocSection>('quickstart');
  const [activeTarget, setActiveTarget] = useState<string>('website');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live API Explorer state
  const [explorerEndpoint, setExplorerEndpoint] = useState<string>('POST /api/v1/voice/sessions');
  const [explorerAppId, setExplorerAppId] = useState<string>(developerApps[0]?.id || '');
  const [explorerBody, setExplorerBody] = useState<string>(
    JSON.stringify(
      {
        agentId: agents[0]?.id || 'demo_agent_01',
        agentName: agents[0]?.name || 'Dialwise Assistant',
        language: 'en-IN',
        maxDurationSec: 300,
      },
      null,
      2
    )
  );
  const [explorerIdempKey, setExplorerIdempKey] = useState<string>('idem_demo_001');
  const [explorerRunning, setExplorerRunning] = useState(false);
  const [explorerResult, setExplorerResult] = useState<{
    status: number;
    headers: Record<string, string>;
    body: unknown;
  } | null>(null);

  const originBase =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-dialwise-host';

  const guides: SdkTargetGuide[] = [
    {
      id: 'website',
      label: 'Any Website (Script)',
      category: 'Web',
      packageName: '/embed/dialwise-widget.js',
      localPath: 'Served live by Dialwise',
      snippet: `<script src="${originBase}/embed/dialwise-widget.js" defer></script>
<script>
  window.addEventListener('load', () => {
    window.DialwiseWidget.mount({
      publicKey: 'pk_test_YOUR_PUBLIC_KEY',
      agentId: '${agents[0]?.id || 'YOUR_AGENT_ID'}',
      buttonLabel: 'Talk to AI',
      brandColor: '#0d9488'
    });
  });
</script>`,
    },
    {
      id: 'react',
      label: 'React',
      category: 'Web',
      packageName: '@dialwise/react (local v0.1.0)',
      localPath: '/sdks/react/src/index.tsx',
      snippet: `import { DialwiseVoiceButton } from '@dialwise/react';

export function HelpButton() {
  return (
    <DialwiseVoiceButton
      baseUrl="${originBase}"
      agentId="${agents[0]?.id || 'YOUR_AGENT_ID'}"
      getSessionToken={() => fetch('/api/dialwise-session', { method: 'POST' }).then(r => r.json())}
    />
  );
}`,
    },
    {
      id: 'nextjs',
      label: 'Next.js',
      category: 'Web',
      packageName: '@dialwise/node + @dialwise/react',
      localPath: '/sdks/node & /sdks/react',
      snippet: `// app/api/dialwise-session/route.ts
import { DialwiseClient } from '@dialwise/node';

const dialwise = new DialwiseClient({
  apiKey: process.env.DIALWISE_SECRET_KEY!,
  baseUrl: '${originBase}',
});

export async function POST() {
  const session = await dialwise.createVoiceSession({ agentId: '${agents[0]?.id || 'YOUR_AGENT_ID'}' });
  return Response.json(session);
}`,
    },
    {
      id: 'vanilla',
      label: 'Vanilla JS',
      category: 'Web',
      packageName: '@dialwise/web (local v0.1.0)',
      localPath: '/sdks/web/src/index.ts',
      snippet: `import { DialwiseWebVoiceClient } from '@dialwise/web';

const voice = new DialwiseWebVoiceClient({ baseUrl: '${originBase}' });
const { session, sessionToken } = await fetch('/api/dialwise-session', { method: 'POST' }).then(r => r.json());
voice.attachSession(session.id, sessionToken);
const { reply } = await voice.sendMessage('What are your clinic hours?');`,
    },
    {
      id: 'angular',
      label: 'Angular',
      category: 'Web',
      packageName: '@dialwise/web (local v0.1.0)',
      localPath: '/sdks/web/src/index.ts',
      snippet: `import { Injectable } from '@angular/core';
import { DialwiseWebVoiceClient } from '@dialwise/web';

@Injectable({ providedIn: 'root' })
export class VoiceService {
  client = new DialwiseWebVoiceClient({ baseUrl: '${originBase}' });
}`,
    },
    {
      id: 'vue',
      label: 'Vue',
      category: 'Web',
      packageName: '@dialwise/web (local v0.1.0)',
      localPath: '/sdks/web/src/index.ts',
      snippet: `import { DialwiseWebVoiceClient } from '@dialwise/web';

export function useDialwiseVoice() {
  return new DialwiseWebVoiceClient({ baseUrl: '${originBase}' });
}`,
    },
    {
      id: 'react-native',
      label: 'React Native',
      category: 'Mobile',
      packageName: '@dialwise/react-native (local v0.1.0)',
      localPath: '/sdks/mobile/react-native/index.ts',
      snippet: `import { DialwiseReactNativeClient } from './sdks/mobile/react-native';

const rnVoice = new DialwiseReactNativeClient('${originBase}');
await rnVoice.startWithBackendToken(() => fetch('https://api.yourapp.com/dialwise-session', { method: 'POST' }).then(r => r.json()));
const reply = await rnVoice.sendUtterance('Book my appointment for Friday');`,
    },
    {
      id: 'flutter',
      label: 'Flutter',
      category: 'Mobile',
      packageName: 'dialwise_flutter (local v0.1.0)',
      localPath: '/sdks/mobile/flutter/dialwise_voice.dart',
      snippet: `final client = DialwiseVoiceClient(baseUrl: '${originBase}');
client.attachSession(sessionId: tokenResp['session']['id'], sessionToken: tokenResp['sessionToken']);
final reply = await client.sendMessage('Check my order status');`,
    },
    {
      id: 'android',
      label: 'Android (Kotlin)',
      category: 'Mobile',
      packageName: 'DialwiseVoiceSdk.kt',
      localPath: '/sdks/mobile/android/DialwiseVoiceSdk.kt',
      snippet: `val sdk = DialwiseVoiceSdk(baseUrl = "${originBase}")
sdk.attachSession(sessionId = backendSession.id, sessionToken = backendSession.token)
val reply = sdk.sendMessage("Confirm my gym renewal offer")`,
    },
    {
      id: 'ios',
      label: 'iOS (Swift)',
      category: 'Mobile',
      packageName: 'DialwiseVoiceSdk.swift',
      localPath: '/sdks/mobile/ios/DialwiseVoiceSdk.swift',
      snippet: `let sdk = DialwiseVoiceSdk(baseURL: URL(string: "${originBase}")!)
sdk.attachSession(sessionId: backendSession.id, sessionToken: backendSession.token)
let reply = try await sdk.sendMessage("Schedule a callback tomorrow at 10 AM")`,
    },
    {
      id: 'nodejs',
      label: 'Node.js Backend',
      category: 'Backend',
      packageName: '@dialwise/node (local v0.1.0)',
      localPath: '/sdks/node/src/index.ts',
      snippet: `import { Dialwise } from '@dialwise/node';

const dialwise = new Dialwise({
  secretKey: process.env.DIALWISE_SECRET_KEY!, // Server-side only
  baseUrl: '${originBase}',
});

// 1. Sync a customer contact automatically when they sign up
await dialwise.contacts.upsert({
  externalId: 'cust_12345',
  name: 'Rahul Sharma',
  phone: '+919876543210',
  email: 'rahul@example.com',
  consent: {
    purpose: 'service_calls',
    status: 'granted',
    source: 'website_registration',
  },
});

// 2. Publish a real-time event (idempotent on eventId)
await dialwise.events.publish({
  eventId: 'evt_reg_12345',
  type: 'customer.registered',
  customerId: 'cust_12345',
  metadata: { plan: 'annual_membership' },
});`,
    },
    {
      id: 'python',
      label: 'Python Backend',
      category: 'Backend',
      packageName: 'dialwise (local v0.1.0)',
      localPath: '/sdks/python/dialwise/client.py',
      snippet: `import os
from dialwise import DialwiseClient

client = DialwiseClient(
    api_key=os.environ["DIALWISE_SECRET_KEY"],
    base_url="${originBase}",
)
session = client.create_voice_session(agent_id="${agents[0]?.id || 'agt_demo'}")
print(session["sessionToken"])`,
    },
    {
      id: 'rest',
      label: 'REST API (cURL)',
      category: 'API',
      packageName: 'HTTP/JSON v1',
      localPath: '/api/v1/*',
      snippet: `curl -X POST "${originBase}/api/v1/calls" \\
  -H "Authorization: Bearer $DIALWISE_SECRET_KEY" \\
  -H "Idempotency-Key: req_2026_001" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"+919876543210","contactName":"Priya Nair","agentId":"${agents[0]?.id || 'agt_demo'}","mode":"demo"}'`,
    },
    {
      id: 'webhooks',
      label: 'Webhooks (HMAC)',
      category: 'API',
      packageName: 'X-Dialwise-Signature',
      localPath: '/api/v1/webhooks',
      snippet: `import crypto from 'node:crypto';

export function verifyDialwiseWebhook(secret: string, header: string, rawBody: string): boolean {
  const match = /^t=(\\d+),v1=([a-f0-9]{64})$/i.exec(header.trim());
  if (!match) return false;
  const [, ts, sig] = match;
  const expected = crypto.createHmac('sha256', secret).update(\`\${ts}.\${rawBody}\`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}`,
    },
  ];

  const currentGuide = guides.find((g) => g.id === activeTarget) || guides[0];

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  const downloadStarterFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  };

  const applyExplorerPreset = (endpoint: string) => {
    setExplorerEndpoint(endpoint);
    if (endpoint === 'POST /api/v1/voice/sessions') {
      setExplorerBody(
        JSON.stringify(
          {
            agentId: agents[0]?.id || 'demo_agent_01',
            agentName: agents[0]?.name || 'Dialwise Assistant',
            language: 'en-IN',
            maxDurationSec: 300,
          },
          null,
          2
        )
      );
    } else if (endpoint === 'POST /api/v1/calls') {
      setExplorerBody(
        JSON.stringify(
          {
            to: '+919876543210',
            contactName: 'Priya Nair',
            agentId: agents[0]?.id || 'demo_agent_01',
            consentStatus: 'granted',
            mode: 'demo',
            provider: 'demo',
          },
          null,
          2
        )
      );
    } else if (endpoint === 'POST /api/v1/campaigns') {
      setExplorerBody(
        JSON.stringify(
          {
            name: 'Gym 15-Day Membership Renewal',
            objective: 'Offer 20% renewal discount and book callback for interested members.',
            agentId: agents[0]?.id || 'demo_agent_01',
            mode: 'demo',
            budgetCapUsd: 5,
          },
          null,
          2
        )
      );
    } else if (endpoint === 'POST /api/v1/contacts/upsert') {
      setExplorerBody(
        JSON.stringify(
          {
            externalId: 'cust_12345',
            name: 'Rahul Sharma',
            phone: '+919876543210',
            email: 'rahul@example.com',
            segment: 'Members',
            consent: {
              purpose: 'service_calls',
              status: 'granted',
              source: 'website_registration',
            },
          },
          null,
          2
        )
      );
    } else if (endpoint === 'POST /api/v1/events') {
      setExplorerBody(
        JSON.stringify(
          {
            eventId: 'evt_reg_12345',
            type: 'customer.registered',
            customerId: 'cust_12345',
            metadata: { plan: 'annual_membership' },
          },
          null,
          2
        )
      );
    } else if (endpoint === 'POST /api/v1/webhooks') {
      setExplorerBody(
        JSON.stringify(
          {
            url: 'https://example.com/webhooks/dialwise',
            events: ['call.completed', 'call.opt_out'],
          },
          null,
          2
        )
      );
    } else {
      setExplorerBody('');
    }
  };

  const runExplorerRequest = async () => {
    setExplorerRunning(true);
    setExplorerResult(null);
    try {
      const [method, path] = explorerEndpoint.split(' ');
      let appId = explorerAppId || developerApps[0]?.id;
      if (!appId) {
        const regRes = await fetch('/api/v1/developer/apps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerId,
            name: 'API Explorer Sandbox App',
            environment: 'sandbox',
          }),
        });
        const regJson = await regRes.json();
        appId = regJson.app?.id;
        setExplorerAppId(appId || '');
      } else {
        // Hydrate if needed after cold restart
        const check = await fetch(`/api/v1/developer/apps/${encodeURIComponent(appId)}`);
        if (check.status === 404) {
          const found = developerApps.find((a) => a.id === appId);
          await fetch('/api/v1/developer/apps', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: appId,
              ownerId,
              name: found?.name || 'API Explorer Sandbox App',
              environment: found?.environment || 'sandbox',
            }),
          });
        }
      }

      const headers: Record<string, string> = {};
      if (appId) headers['X-Dialwise-Portal-App'] = appId;
      if (method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        if (explorerIdempKey.trim() && path === '/api/v1/calls') {
          headers['Idempotency-Key'] = explorerIdempKey.trim();
        }
      }

      const res = await fetch(path, {
        method,
        headers,
        body: method === 'GET' ? undefined : explorerBody,
      });

      const respHeaders: Record<string, string> = {};
      [
        'x-ratelimit-limit',
        'x-ratelimit-remaining',
        'x-ratelimit-reset',
        'x-dialwise-api-version',
        'idempotency-replayed',
      ].forEach((h) => {
        const val = res.headers.get(h);
        if (val) respHeaders[h] = val;
      });

      const body = await res.json();
      setExplorerResult({ status: res.status, headers: respHeaders, body });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'API Explorer request failed.');
    } finally {
      setExplorerRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Developer Documentation, SDKs & Live API Explorer
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Complete guides for all 14 web, mobile, and backend integration targets plus a live interactive `/api/v1/*` tester.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 bg-[#111827] border border-slate-800 rounded-lg p-1 text-xs">
          {(
            [
              { id: 'quickstart', label: '14 Target Guides' },
              { id: 'sdks', label: 'SDK Packages' },
              { id: 'explorer', label: 'Live API Explorer' },
              { id: 'reference', label: 'Errors & Limits' },
              { id: 'checklist', label: 'Prod Checklist' },
            ] as { id: DocSection; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-3 py-1.5 rounded-md font-medium ${
                section === t.id
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: 14 TARGET QUICK-START GUIDES */}
      {section === 'quickstart' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-300 px-2 pb-1">
              Select Target Platform (14 Supported)
            </div>
            <div className="space-y-1">
              {guides.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveTarget(g.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-left ${
                    activeTarget === g.id
                      ? 'bg-teal-500/15 text-teal-300 font-medium'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                  }`}
                >
                  <span>{g.label}</span>
                  <span className="font-mono text-[10px] text-slate-500">{g.category}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold font-display text-slate-100">
                  {currentGuide.label} Integration Guide
                </h2>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Package: {currentGuide.packageName} · Path: {currentGuide.localPath}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(currentGuide.id, currentGuide.snippet)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
                >
                  {copiedId === currentGuide.id ? (
                    <Check className="w-3.5 h-3.5 text-teal-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Code
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadStarterFile(`dialwise-${currentGuide.id}-starter.txt`, currentGuide.snippet)
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Starter
                </button>
              </div>
            </div>

            <pre className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              {currentGuide.snippet}
            </pre>

            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 text-xs text-slate-300 space-y-1">
              <div className="font-medium text-teal-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Authentication Pattern
              </div>
              <p className="text-slate-400">
                Browser and mobile clients NEVER embed <code className="text-slate-200">sk_live_*</code> secret keys. Mint a short-lived signed JWT via <code className="text-slate-200">POST /api/v1/voice/sessions</code> from your backend (or restrict a <code className="text-slate-200">pk_*</code> public key to your exact browser origins).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: SDK PACKAGES STATUS */}
      {section === 'sdks' && (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Dialwise Multi-Platform SDK Monorepo (`/sdks/`)
              </h2>
            </div>
            <span className="text-[11px] font-mono text-amber-300">
              Honest Status: Local v0.1.0 Packages (Unpublished — Ready for Registry Check & Release Approval)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Package</th>
                  <th className="py-2.5 px-3 font-medium">Platform</th>
                  <th className="py-2.5 px-3 font-medium">Version</th>
                  <th className="py-2.5 px-3 font-medium">Workspace Path</th>
                  <th className="py-2.5 px-3 font-medium">Distribution Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {SDK_PACKAGES.map((row) => (
                  <tr key={row.pkg} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-mono text-teal-300">{row.pkg}</td>
                    <td className="py-2.5 px-3 text-slate-200">{row.platform}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">v{row.version}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">{row.path}</td>
                    <td className="py-2.5 px-3 text-amber-300/90">{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: INTERACTIVE LIVE API EXPLORER */}
      {section === 'explorer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Live `/api/v1/*` Request Builder
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Endpoint</label>
                <select
                  value={explorerEndpoint}
                  onChange={(e) => applyExplorerPreset(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
                >
                  <option value="GET /api/v1/developer/apps">GET /api/v1/developer/apps</option>
                  <option value="POST /api/v1/contacts/upsert">POST /api/v1/contacts/upsert</option>
                  <option value="POST /api/v1/events">POST /api/v1/events</option>
                  <option value="POST /api/v1/voice/sessions">POST /api/v1/voice/sessions</option>
                  <option value="POST /api/v1/calls">POST /api/v1/calls</option>
                  <option value="POST /api/v1/campaigns">POST /api/v1/campaigns</option>
                  <option value="POST /api/v1/webhooks">POST /api/v1/webhooks</option>
                  <option value="GET /api/v1/logs">GET /api/v1/logs</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Sandbox / Dev App</label>
                <select
                  value={explorerAppId}
                  onChange={(e) => setExplorerAppId(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="">Auto-provision Sandbox App</option>
                  {developerApps.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.environment})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {explorerEndpoint === 'POST /api/v1/calls' && (
              <div>
                <label className="block text-slate-400 mb-1">
                  Idempotency-Key Header (send twice to verify safe replay)
                </label>
                <input
                  type="text"
                  value={explorerIdempKey}
                  onChange={(e) => setExplorerIdempKey(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

            {!explorerEndpoint.startsWith('GET ') && (
              <div>
                <label className="block text-slate-400 mb-1">JSON Request Body</label>
                <textarea
                  rows={9}
                  value={explorerBody}
                  onChange={(e) => setExplorerBody(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg p-3 text-slate-100 font-mono text-[11px]"
                />
              </div>
            )}

            <button
              type="button"
              disabled={explorerRunning}
              onClick={runExplorerRequest}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-medium rounded-lg"
            >
              <Play className="w-3.5 h-3.5" />
              {explorerRunning ? 'Executing Live Request…' : `Execute ${explorerEndpoint}`}
            </button>
          </div>

          <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-teal-400" />
                <h2 className="text-sm font-semibold font-display text-slate-100">
                  Live Response & Rate-Limit Headers
                </h2>
              </div>
              {explorerResult && (
                <span
                  className={`font-mono text-xs font-semibold ${
                    explorerResult.status >= 400 ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  HTTP {explorerResult.status}
                </span>
              )}
            </div>

            {!explorerResult ? (
              <div className="py-16 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
                Click Execute to call the live Dialwise REST API v1 and inspect real status codes, rate-limit headers, and payloads.
              </div>
            ) : (
              <div className="space-y-3">
                {Object.keys(explorerResult.headers).length > 0 && (
                  <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-[11px] font-mono space-y-1">
                    {Object.entries(explorerResult.headers).map(([k, v]) => (
                      <div key={k} className="text-slate-400">
                        {k}: <span className="text-teal-300">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
                <pre className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-96">
                  {JSON.stringify(explorerResult.body, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: ERROR CODES, RATE LIMITS & IDEMPOTENCY */}
      {section === 'reference' && (
        <div className="space-y-4">
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Standardized Error Codes & HTTP Semantics
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 px-3 font-medium">HTTP</th>
                    <th className="py-2 px-3 font-medium">Error Code</th>
                    <th className="py-2 px-3 font-medium">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {ERROR_CODES.map((ec) => (
                    <tr key={ec.code}>
                      <td className="py-2.5 px-3 font-mono text-amber-300">{ec.status}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-100">{ec.code}</td>
                      <td className="py-2.5 px-3 text-slate-400">{ec.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-1.5">
              <div className="font-semibold text-slate-100">Rate Limiting Headers</div>
              <p className="text-slate-400">
                Every `/api/v1/*` response includes <code className="text-teal-300">X-RateLimit-Limit</code>, <code className="text-teal-300">X-RateLimit-Remaining</code>, and <code className="text-teal-300">X-RateLimit-Reset</code> per application.
              </p>
            </div>
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-1.5">
              <div className="font-semibold text-slate-100">Idempotency Protection</div>
              <p className="text-slate-400">
                Pass <code className="text-teal-300">Idempotency-Key</code> on <code className="text-slate-200">POST /api/v1/calls</code> so network retries never double-dial a customer. Replays return <code className="text-teal-300">Idempotency-Replayed: true</code>.
              </p>
            </div>
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-1.5">
              <div className="font-semibold text-slate-100">Webhook Security</div>
              <p className="text-slate-400">
                All webhooks enforce public HTTPS destinations (blocking private/loopback networks) and sign every payload with <code className="text-teal-300">X-Dialwise-Signature</code> HMAC-SHA256 + timestamp replay tolerance.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: PRODUCTION LAUNCH CHECKLIST */}
      {section === 'checklist' && (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Production Go-Live Readiness Checklist
          </h2>
          <div className="space-y-2 text-xs">
            {[
              'Store sk_live_* secret keys and webhook whsec_* secrets exclusively in backend Secret Manager or server environment variables.',
              'Configure exact allowedOrigins on every Production app and embeddable voice widget.',
              'Mint short-lived session JWTs from your server via POST /api/v1/voice/sessions instead of exposing private keys to browsers or mobile binaries.',
              'Always send an Idempotency-Key header when initiating automated outbound calls via POST /api/v1/calls.',
              'Verify X-Dialwise-Signature with constant-time comparison and 5-minute timestamp tolerance on your webhook handler.',
              'Set a hard monthlyBudgetUsd cap and dailySessionQuota per application before switching from Sandbox to Production.',
            ].map((item) => (
              <div
                key={item}
                className="flex items-start gap-2.5 bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-slate-300"
              >
                <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
