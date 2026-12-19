import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Code2,
  Database,
  Lock,
  PhoneCall,
  ShieldCheck,
} from 'lucide-react';
import type {
  BusinessRegistrationPayload,
  DeveloperRegistrationPayload,
  PortalType,
} from '../hooks/usePortalAuth';

const BUSINESS_CATEGORIES = [
  'Gym & Fitness Center',
  'Beauty Salon & Parlour',
  'Hospital & Clinic',
  'Restaurant & Cafe',
  'Coaching Institute & School',
  'Hotel & Travel Agency',
  'E-Commerce & Retail',
  'Real Estate',
  'Financial Services & Insurance',
  'HR & Recruitment Agency',
  'IT & Software Company',
  'Logistics & Manufacturing',
  'Startup / Enterprise',
  'Other / Custom Business',
];

const COUNTRIES = [
  'India',
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Singapore',
  'Canada',
  'Australia',
  'Germany',
  'Other',
];

interface LandingProps {
  onNavigate: (path: string) => void;
}

export function DialwiseLandingView({ onNavigate }: LandingProps) {
  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="h-16 px-6 lg:px-10 border-b border-slate-800/90 bg-[#0F172A]/85 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center text-white">
              <Activity className="w-4 h-4" />
            </div>
            <span className="font-display font-bold text-lg tracking-tight text-slate-50">
              Dialwise
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('/business/register')}
              className="hover:text-slate-100 transition-colors"
            >
              Business Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/developer/register')}
              className="hover:text-slate-100 transition-colors"
            >
              Developer Portal
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/business/login')}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Business Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/developer/login')}
              className="px-3.5 py-1.5 text-xs font-medium text-indigo-300 border border-indigo-500/40 hover:bg-indigo-500/15 rounded-lg transition-colors whitespace-nowrap"
            >
              Developer Sign In
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Portal Entry */}
      <main className="flex-1 px-6 lg:px-10 py-12 lg:py-16">
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="max-w-3xl space-y-4">
            <p className="text-xs font-mono uppercase tracking-widest text-teal-400">
              AI Voice Infrastructure · Separate Business & Developer Workspaces
            </p>
            <h1 className="font-display font-bold text-3xl sm:text-4xl lg:text-5xl tracking-tight text-slate-50 leading-[1.12]">
              Choose your Dialwise workspace
            </h1>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-2xl">
              Run automated customer conversations for your business with zero coding, or integrate real-time AI voice assistants and automatic customer database sync into your own software.
            </p>
          </div>

          {/* Option A & Option B Independent Portal Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Option A: Business Portal */}
            <section className="bg-[#111827] border border-slate-800 rounded-2xl p-7 flex flex-col justify-between gap-7 hover:border-teal-500/50 transition-colors">
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-teal-600/15 border border-teal-500/30 flex items-center justify-center text-teal-400">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono text-teal-400">Option A · Business Workspace</span>
                </div>

                <div className="space-y-2">
                  <h2 className="font-display font-bold text-2xl text-slate-50">
                    Business Portal
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Automate customer conversations, manage AI calling campaigns and grow your business with intelligent AI assistants.
                  </p>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-400">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                    <span>Built for gyms, salons, clinics, restaurants, schools, retail, and enterprises</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                    <span>Automatic customer calling with purpose-specific consent and Do-Not-Call protection</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                    <span>Simple guided campaigns, live voice testing, and clear business insights</span>
                  </li>
                </ul>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => onNavigate('/business/register')}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-xl transition-colors"
                >
                  <span>Register as Business</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                  <span>Already have a business account?</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/business/login')}
                    className="text-teal-400 hover:text-teal-300 font-medium"
                  >
                    Sign in to Business Portal →
                  </button>
                </div>
              </div>
            </section>

            {/* Option B: Developer Portal */}
            <section className="bg-[#111827] border border-slate-800 rounded-2xl p-7 flex flex-col justify-between gap-7 hover:border-indigo-500/50 transition-colors">
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-indigo-600/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                    <Code2 className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono text-indigo-400">Option B · Developer Workspace</span>
                </div>

                <div className="space-y-2">
                  <h2 className="font-display font-bold text-2xl text-slate-50">
                    Developer Portal
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Integrate Dialwise AI voice capabilities into your website, mobile application or software using APIs and SDK libraries.
                  </p>
                </div>

                <ul className="space-y-2.5 text-xs text-slate-400">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>Connect PostgreSQL, MySQL, MongoDB, Firebase, Supabase, CRMs, or custom REST APIs</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>Real-time SDK contact sync (<code className="text-slate-200">@dialwise/node</code>, Python, React, Flutter, Web)</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                    <span>Sandbox & Production API keys, HMAC webhooks, usage logs, and role-based isolation</span>
                  </li>
                </ul>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => onNavigate('/developer/register')}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors"
                >
                  <span>Register as Developer</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                  <span>Already have a developer account?</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/developer/login')}
                    className="text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    Sign in to Developer Portal →
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Automatic Customer Database Integration Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-xl p-5 space-y-2">
              <Database className="w-5 h-5 text-teal-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                No Manual Contact Uploads
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Connect your website backend, CRM, or database securely via server-side connectors and webhooks so eligible contacts stay synchronized automatically.
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-xl p-5 space-y-2">
              <ShieldCheck className="w-5 h-5 text-teal-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Purpose-Specific Consent & Compliance
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Every call checks purpose-specific permission, DND suppression, calling hours, and explicit owner approval before dialing.
              </p>
            </div>
            <div className="bg-[#0F172A] border border-slate-800/90 rounded-xl p-5 space-y-2">
              <PhoneCall className="w-5 h-5 text-teal-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Strict Portal & Tenant Isolation
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Business and Developer workspaces have independent registration, role-based access control, and organization-scoped data isolation.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

interface AuthFormProps {
  portal: PortalType;
  mode: 'register' | 'login';
  onNavigate: (path: string) => void;
  onRegisterBusiness: (payload: BusinessRegistrationPayload) => Promise<unknown>;
  onLoginBusiness: (email: string, password: string) => Promise<unknown>;
  onRegisterDeveloper: (payload: DeveloperRegistrationPayload) => Promise<unknown>;
  onLoginDeveloper: (email: string, password: string) => Promise<unknown>;
  onRequestPasswordReset: (email: string) => Promise<string>;
  onGoogleContinue: (portal: PortalType) => Promise<void>;
}

export function PortalAuthFormView({
  portal,
  mode,
  onNavigate,
  onRegisterBusiness,
  onLoginBusiness,
  onRegisterDeveloper,
  onLoginDeveloper,
  onRequestPasswordReset,
  onGoogleContinue,
}: AuthFormProps) {
  const isBusiness = portal === 'business';
  const accentBtn = isBusiness
    ? 'bg-teal-600 hover:bg-teal-500'
    : 'bg-indigo-600 hover:bg-indigo-500';
  const accentLink = isBusiness
    ? 'text-teal-400 hover:text-teal-300'
    : 'text-indigo-400 hover:text-indigo-300';

  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessCategory, setBusinessCategory] = useState(BUSINESS_CATEGORIES[0]);
  const [organizationName, setOrganizationName] = useState('');
  const [developerType, setDeveloperType] = useState<'individual' | 'company' | 'team'>('company');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [country, setCountry] = useState('India');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetMessage(null);

    if (resetMode) {
      if (!email.trim()) {
        setErrorMsg('Enter your account email to request a password reset.');
        return;
      }
      setSubmitting(true);
      try {
        const msg = await onRequestPasswordReset(email.trim());
        setResetMessage(msg);
        toast.success('Password reset instructions initiated.');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to send reset request.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        if (password.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        if (!acceptedTerms) {
          throw new Error('Please accept the Terms of Service and Privacy Policy.');
        }

        if (isBusiness) {
          await onRegisterBusiness({
            fullName: fullName.trim(),
            businessName: businessName.trim(),
            email: email.trim(),
            mobileNumber: mobileNumber.trim(),
            password,
            confirmPassword,
            businessCategory,
            country,
            acceptedTerms: true,
          });
          toast.success('Business workspace created. Welcome to Dialwise Business Portal!');
        } else {
          await onRegisterDeveloper({
            fullName: fullName.trim(),
            email: email.trim(),
            mobileNumber: mobileNumber.trim(),
            password,
            confirmPassword,
            organizationName: organizationName.trim(),
            developerType,
            country,
            acceptedTerms: true,
          });
          toast.success('Developer workspace created. Welcome to Dialwise Developer Portal!');
        }
      } else {
        if (isBusiness) {
          await onLoginBusiness(email.trim(), password);
          toast.success('Signed in to Dialwise Business Portal.');
        } else {
          await onLoginDeveloper(email.trim(), password);
          toast.success('Signed in to Dialwise Developer Portal.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      <header className="h-14 px-6 border-b border-slate-800/90 bg-[#0F172A]/85 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-slate-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Portal Selection
        </button>

        <div className="text-xs text-slate-400">
          {isBusiness ? (
            <button
              type="button"
              onClick={() => onNavigate(mode === 'register' ? '/developer/register' : '/developer/login')}
              className="hover:text-indigo-300 transition-colors"
            >
              Looking for Developer Portal? →
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate(mode === 'register' ? '/business/register' : '/business/login')}
              className="hover:text-teal-300 transition-colors"
            >
              Looking for Business Portal? →
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-[#111827] border border-slate-800 rounded-2xl p-7 sm:p-8 space-y-6 shadow-xl">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center text-white ${
                  isBusiness ? 'bg-teal-600' : 'bg-indigo-600'
                }`}
              >
                {isBusiness ? <Building2 className="w-5 h-5" /> : <Code2 className="w-5 h-5" />}
              </div>
              <div>
                <h1 className="font-display font-bold text-xl text-slate-50">
                  {resetMode
                    ? 'Reset Account Password'
                    : mode === 'register'
                      ? isBusiness
                        ? 'Register as Business'
                        : 'Register as Developer'
                      : isBusiness
                        ? 'Business Portal Sign In'
                        : 'Developer Portal Sign In'}
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isBusiness
                    ? 'Dedicated workspace for business campaigns, AI assistants, and automatic calling'
                    : 'Dedicated console for APIs, SDKs, database connectors, and webhooks'}
                </p>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="bg-red-950/50 border border-red-500/40 rounded-lg p-3 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {resetMessage && (
            <div className="bg-teal-950/50 border border-teal-500/40 rounded-lg p-3 text-xs text-teal-200">
              {resetMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            {mode === 'register' && !resetMode && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 mb-1 font-medium">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ananya Sharma"
                      className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 mb-1 font-medium">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="+91 98201 14422"
                      className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>

                {isBusiness ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 mb-1 font-medium">Business Name *</label>
                      <input
                        type="text"
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. FitPulse Gym & Wellness"
                        className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 mb-1 font-medium">Business Category *</label>
                      <select
                        value={businessCategory}
                        onChange={(e) => setBusinessCategory(e.target.value)}
                        className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                      >
                        {BUSINESS_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 mb-1 font-medium">
                        Company / Organization (optional)
                      </label>
                      <input
                        type="text"
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="e.g. Acme Labs Engineering"
                        className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 mb-1 font-medium">Developer Type *</label>
                      <select
                        value={developerType}
                        onChange={(e) =>
                          setDeveloperType(e.target.value as 'individual' | 'company' | 'team')
                        }
                        className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                      >
                        <option value="individual">Individual Developer</option>
                        <option value="company">Company</option>
                        <option value="team">Engineering Team</option>
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className={mode === 'register' && !resetMode ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
              <div>
                <label className="block text-slate-300 mb-1 font-medium">
                  {isBusiness ? 'Business Email *' : 'Developer Email *'}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isBusiness ? 'owner@yourbusiness.com' : 'dev@yourapp.io'}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </div>
              {mode === 'register' && !resetMode && (
                <div>
                  <label className="block text-slate-300 mb-1 font-medium">Country *</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {!resetMode && (
              <div className={mode === 'register' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-300 font-medium">Password *</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setResetMode(true);
                          setErrorMsg(null);
                        }}
                        className={`text-[11px] ${accentLink}`}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                    className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                  />
                </div>
                {mode === 'register' && (
                  <div>
                    <label className="block text-slate-300 mb-1 font-medium">Confirm Password *</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            {mode === 'register' && !resetMode && (
              <label className="flex items-start gap-2.5 text-[11px] text-slate-400 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 accent-teal-500"
                />
                <span>
                  I accept the Dialwise Terms of Service, Privacy Policy, and customer calling consent & compliance responsibilities.
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 ${accentBtn} disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors`}
            >
              <Lock className="w-4 h-4" />
              {submitting
                ? 'Please wait…'
                : resetMode
                  ? 'Send Reset Instructions'
                  : mode === 'register'
                    ? isBusiness
                      ? 'Create Business Workspace'
                      : 'Create Developer Workspace'
                    : isBusiness
                      ? 'Sign In to Business Portal'
                      : 'Sign In to Developer Portal'}
            </button>
          </form>

          {resetMode ? (
            <button
              type="button"
              onClick={() => {
                setResetMode(false);
                setResetMessage(null);
              }}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-100"
            >
              ← Return to sign in
            </button>
          ) : (
            <>
              <div className="relative flex items-center justify-center">
                <div className="border-t border-slate-800 w-full" />
                <span className="bg-[#111827] px-3 text-[11px] text-slate-500 whitespace-nowrap">
                  or continue quickly
                </span>
                <div className="border-t border-slate-800 w-full" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  setErrorMsg(null);
                  try {
                    await onGoogleContinue(portal);
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full py-2.5 px-4 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-xl transition-colors"
              >
                Continue with Google ({isBusiness ? 'Business Portal' : 'Developer Portal'})
              </button>

              <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800/80">
                <span>
                  {mode === 'register' ? 'Already registered?' : 'New to Dialwise?'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(
                      mode === 'register'
                        ? isBusiness
                          ? '/business/login'
                          : '/developer/login'
                        : isBusiness
                          ? '/business/register'
                          : '/developer/register'
                    )
                  }
                  className={`font-medium ${accentLink}`}
                >
                  {mode === 'register'
                    ? `Sign in to ${isBusiness ? 'Business' : 'Developer'} Portal`
                    : `Register as ${isBusiness ? 'Business' : 'Developer'}`}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
