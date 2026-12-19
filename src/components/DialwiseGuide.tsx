import React, { useState } from 'react';
import { ArrowRight, HelpCircle, Send, Sparkles, X } from 'lucide-react';
import { CallRecord, Campaign, Contact, NavModuleId, VoiceAgent } from '../types/dialwise';

interface DialwiseGuideProps {
  open: boolean;
  onToggle: () => void;
  campaigns: Campaign[];
  agents: VoiceAgent[];
  contacts: Contact[];
  calls: CallRecord[];
  onCreateCampaign: () => void;
  onNavigate: (mod: NavModuleId) => void;
}

interface GuideMessage {
  id: string;
  sender: 'guide' | 'user';
  text: string;
  ctaLabel?: string;
  ctaAction?: () => void;
}

const SUGGESTED_QUESTIONS = [
  'How do I create a campaign?',
  'How do I upload my customer list?',
  'How many customers were interested?',
  'Why is my campaign paused or draft?',
  'How can I test my AI assistant first?',
];

export function DialwiseGuide({
  open,
  onToggle,
  campaigns,
  agents,
  contacts,
  calls,
  onCreateCampaign,
  onNavigate,
}: DialwiseGuideProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<GuideMessage[]>([
    {
      id: 'welcome',
      sender: 'guide',
      text: 'Hi! I’m your Dialwise Guide. Ask me how to create a campaign, import customers, check results, or test your AI assistant.',
    },
  ]);

  const buildReply = (question: string): Omit<GuideMessage, 'id' | 'sender'> => {
    const q = question.toLowerCase();

    // Strict security boundary: never expose technical secrets or credentials
    if (
      q.includes('api key') ||
      q.includes('secret') ||
      q.includes('token') ||
      q.includes('password') ||
      q.includes('sid') ||
      q.includes('credential') ||
      q.includes('env')
    ) {
      return {
        text: 'For your security, technical keys and account credentials are never shown in the business app. Authorized administrators can manage developer settings securely in the Developer Portal.',
      };
    }

    if (q.includes('create') && q.includes('campaign')) {
      return {
        text: 'Click "Create Campaign" to launch our 5-step guided setup: pick a goal, choose your customers, customize what your AI assistant says, pick calling hours, and review before starting.',
        ctaLabel: 'Create Campaign Now',
        ctaAction: () => {
          onToggle();
          onCreateCampaign();
        },
      };
    }

    if (q.includes('upload') || q.includes('csv') || q.includes('excel') || q.includes('contact')) {
      return {
        text: `You currently have ${contacts.length} customer${contacts.length === 1 ? '' : 's'} saved. Open Contacts and click "Import CSV / Excel" to upload a spreadsheet and match your Name and Phone columns in seconds.`,
        ctaLabel: 'Open Contacts',
        ctaAction: () => {
          onToggle();
          onNavigate('contacts');
        },
      };
    }

    if (q.includes('interest') || q.includes('result') || q.includes('how many')) {
      const interested = calls.filter((c) => {
        const txt = `${c.outcome || ''} ${c.intent || ''}`.toLowerCase();
        return (
          txt.includes('interest') ||
          txt.includes('book') ||
          txt.includes('visit') ||
          txt.includes('callback') ||
          c.sentiment === 'positive'
        );
      }).length;
      return {
        text: `Across ${calls.length} completed call${calls.length === 1 ? '' : 's'}, ${interested} customer${interested === 1 ? '' : 's'} showed interest or requested a booking/callback.`,
        ctaLabel: 'View Business Insights',
        ctaAction: () => {
          onToggle();
          onNavigate('analytics');
        },
      };
    }

    if (q.includes('pause') || q.includes('draft') || q.includes('not calling') || q.includes('why')) {
      const paused = campaigns.filter((c) => c.status === 'paused');
      const drafts = campaigns.filter((c) => c.status === 'draft');
      if (paused.length > 0) {
        return {
          text: `"${paused[0].name}" is currently paused. Open My Campaigns and click "Resume" whenever you want calling to continue during your calling hours.`,
          ctaLabel: 'Open My Campaigns',
          ctaAction: () => {
            onToggle();
            onNavigate('campaigns');
          },
        };
      }
      if (drafts.length > 0) {
        return {
          text: `"${drafts[0].name}" is saved as a draft so no calls go out before you approve. Open My Campaigns and click "Start Calling" when you’re ready.`,
          ctaLabel: 'Review Drafts',
          ctaAction: () => {
            onToggle();
            onNavigate('campaigns');
          },
        };
      }
      return {
        text: `You have ${campaigns.length} campaign${campaigns.length === 1 ? '' : 's'} in your workspace and none are paused. Check Contacts to make sure customers have calling permission enabled.`,
        ctaLabel: 'Open My Campaigns',
        ctaAction: () => {
          onToggle();
          onNavigate('campaigns');
        },
      };
    }

    if (q.includes('test') || q.includes('practice') || q.includes('assistant') || q.includes('voice')) {
      return {
        text: `You have ${agents.length} AI assistant${agents.length === 1 ? '' : 's'} ready. Go to AI Assistants and open the "Test Conversation" tab to speak directly with your assistant before calling customers.`,
        ctaLabel: 'Test My Assistant',
        ctaAction: () => {
          onToggle();
          onNavigate('playground');
        },
      };
    }

    return {
      text: `You have ${campaigns.length} campaign${campaigns.length === 1 ? '' : 's'}, ${agents.length} AI assistant${agents.length === 1 ? '' : 's'}, and ${contacts.length} customer${contacts.length === 1 ? '' : 's'}. You can launch a new campaign anytime or ask me about contacts, insights, or testing.`,
      ctaLabel: 'Create Campaign',
      ctaAction: () => {
        onToggle();
        onCreateCampaign();
      },
    };
  };

  const askQuestion = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const reply = buildReply(clean);
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, sender: 'user', text: clean },
      { id: `g_${Date.now() + 1}`, sender: 'guide', ...reply },
    ]);
    setInput('');
  };

  return (
    <>
      {/* Subtle Floating Trigger */}
      {!open && (
        <button
          type="button"
          onClick={onToggle}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-full shadow-lg transition-colors"
        >
          <HelpCircle className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          Dialwise Guide
        </button>
      )}

      {/* Non-intrusive Assistant Panel */}
      {open && (
        <div className="fixed bottom-5 right-5 z-50 w-[350px] max-w-[calc(100vw-2rem)] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span className="text-sm font-bold font-display text-slate-900 dark:text-slate-50">
                Dialwise Guide
              </span>
            </div>
            <button
              type="button"
              onClick={onToggle}
              aria-label="Close Dialwise Guide"
              className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 max-h-80 overflow-y-auto space-y-3 text-xs">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 leading-relaxed ${
                    m.sender === 'user'
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div>{m.text}</div>
                  {m.ctaLabel && m.ctaAction && (
                    <button
                      type="button"
                      onClick={m.ctaAction}
                      className="mt-2 inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 font-semibold hover:underline"
                    >
                      {m.ctaLabel}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {/* Quick Suggested Prompts */}
            <div className="pt-1 flex flex-wrap gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => askQuestion(q)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-500 text-left"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(input);
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask how to do anything in Dialwise…"
              className="flex-1 bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              aria-label="Send question"
              className="p-2 bg-teal-600 hover:bg-teal-500 text-white rounded-lg"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
