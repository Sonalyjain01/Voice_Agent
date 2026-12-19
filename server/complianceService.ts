import {
  type CallStatus,
  type ComplianceCheckInput,
  type ComplianceCheckItem,
  type ComplianceResult,
  VALID_CALL_TRANSITIONS,
} from './types.ts';

const OPT_OUT_PATTERNS: RegExp[] = [
  /\bdo\s+not\s+call\b/i,
  /\bdon'?t\s+call\b/i,
  /\bstop\s+calling\b/i,
  /\bremove\s+my\s+number\b/i,
  /\btake\s+me\s+off\b/i,
  /\bunsubscribe\b/i,
  /\bopt\s*out\b/i,
  /\bput\s+me\s+on\s+(the\s+)?dnc\b/i,
  /\bno\s+more\s+calls\b/i,
  /\bnever\s+call\s+again\b/i,
  /\bmat\s+call\s+kar/i,
  /\bcall\s+mat\s+kar/i,
  /\bmujhe\s+call\s+mat/i,
  /\bnumber\s+hata/i,
  /कॉल\s*मत\s*कर/,
];

export function normalizePhone(phone: string): string {
  const trimmed = (phone || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits.length === 10 ? `+91${digits}` : `+${digits}`;
}

export function isValidPhoneNumber(phone: string): boolean {
  const normalized = normalizePhone(phone);
  return /^\+[1-9]\d{7,14}$/.test(normalized);
}

export function maskPhone(phone: string): string {
  const normalized = normalizePhone(phone) || phone;
  if (normalized.length <= 6) return '••••';
  const prefix = normalized.slice(0, 3);
  const suffix = normalized.slice(-4);
  return `${prefix} ••••• ${suffix}`;
}

export function detectOptOutIntent(utterance: string): boolean {
  if (!utterance || utterance.trim().length === 0) return false;
  return OPT_OUT_PATTERNS.some((pattern) => pattern.test(utterance));
}

export function isWithinCallingWindow(
  windowStart: string,
  windowEnd: string,
  timezone: string,
  nowIso?: string
): { allowed: boolean; currentLocalTime: string } {
  const now = nowIso ? new Date(nowIso) : new Date();
  let formatted = '12:00';
  try {
    formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
  } catch {
    formatted = now.toISOString().slice(11, 16);
  }

  const toMinutes = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };

  const currMin = toMinutes(formatted);
  const startMin = toMinutes(windowStart || '09:00');
  const endMin = toMinutes(windowEnd || '21:00');

  const allowed =
    startMin <= endMin
      ? currMin >= startMin && currMin <= endMin
      : currMin >= startMin || currMin <= endMin;

  return { allowed, currentLocalTime: formatted };
}

export function validateOutboundCall(input: ComplianceCheckInput): ComplianceResult {
  const checks: ComplianceCheckItem[] = [];
  const normalizedPhone = normalizePhone(input.phone);
  const maskedPhone = maskPhone(input.phone);

  // 1. Phone format
  const phoneOk = isValidPhoneNumber(input.phone);
  checks.push({
    rule: 'phone_format',
    passed: phoneOk,
    reason: phoneOk ? `Valid E.164 target (${maskedPhone})` : 'Invalid phone number format',
  });

  // 2. Consent check
  const consentOk = input.consentStatus === 'granted';
  checks.push({
    rule: 'consent_verified',
    passed: consentOk,
    reason: consentOk
      ? 'Explicit calling consent verified'
      : `Consent status is "${input.consentStatus}" (must be "granted")`,
  });

  // 3. Suppression & DNC list check
  const normalizedSuppression = new Set(input.suppressionListPhones.map(normalizePhone));
  const notSuppressed = !input.suppressed && !normalizedSuppression.has(normalizedPhone);
  checks.push({
    rule: 'dnc_suppression',
    passed: notSuppressed,
    reason: notSuppressed
      ? 'Contact is clear of DNC and opt-out suppression lists'
      : 'Contact is on the DNC/opt-out suppression list',
  });

  // 4. Calling hours check
  const windowResult = isWithinCallingWindow(
    input.callingWindowStart,
    input.callingWindowEnd,
    input.timezone,
    input.nowIso
  );
  checks.push({
    rule: 'calling_hours',
    passed: windowResult.allowed,
    reason: windowResult.allowed
      ? `Local time ${windowResult.currentLocalTime} (${input.timezone}) is inside ${input.callingWindowStart}-${input.callingWindowEnd}`
      : `Local time ${windowResult.currentLocalTime} (${input.timezone}) is outside permitted window ${input.callingWindowStart}-${input.callingWindowEnd}`,
  });

  // 5. Campaign authorization & daily cap
  const underCap =
    typeof input.dailyCount === 'number' && typeof input.dailyLimit === 'number'
      ? input.dailyCount < input.dailyLimit
      : true;
  const campaignOk = input.campaignAuthorized && underCap;
  checks.push({
    rule: 'campaign_authorized',
    passed: campaignOk,
    reason: campaignOk
      ? 'Campaign is authorized and within daily call limit'
      : !input.campaignAuthorized
        ? 'Campaign is paused, draft, or unauthorized'
        : 'Campaign daily call limit reached',
  });

  // 6. Agent validation gate
  checks.push({
    rule: 'agent_validated',
    passed: input.agentValidated,
    reason: input.agentValidated
      ? 'AI agent passed studio readiness validation'
      : 'AI agent must pass Playground evaluation before launching outbound calls',
  });

  // 7. Transparent AI disclosure
  const disclosureOk = Boolean(input.disclosureText && input.disclosureText.trim().length >= 10);
  checks.push({
    rule: 'ai_disclosure',
    passed: disclosureOk,
    reason: disclosureOk
      ? 'Transparent AI identity disclosure configured'
      : 'Mandatory AI identity disclosure statement is missing',
  });

  // 8. Provider readiness for Real Mode
  const providerOk = input.mode === 'demo' ? true : input.providerConfigured;
  checks.push({
    rule: 'provider_ready',
    passed: providerOk,
    reason:
      input.mode === 'demo'
        ? 'Demo simulation mode selected (no PSTN call placed)'
        : providerOk
          ? `Real telephony provider (${input.provider}) credentials verified`
          : `Real calling blocked: ${input.provider} server credentials are not configured`,
  });

  const blockingReasons = checks.filter((c) => !c.passed).map((c) => c.reason);
  return {
    allowed: blockingReasons.length === 0,
    checks,
    blockingReasons,
    normalizedPhone,
    maskedPhone,
  };
}

export function canTransitionCallStatus(from: CallStatus, to: CallStatus): boolean {
  if (from === to) return true;
  return VALID_CALL_TRANSITIONS[from]?.includes(to) ?? false;
}
