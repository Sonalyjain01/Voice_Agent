import { useCallback, useEffect, useState } from 'react';

export type PortalType = 'business' | 'developer';

export interface PortalMembershipInfo {
  id: string;
  userId: string;
  orgId: string;
  orgName: string;
  portal: PortalType;
  role: string;
  createdAt: string;
}

export interface PortalUser {
  id: string;
  email: string;
  fullName: string;
  mobileNumber: string;
  country: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  mfaEnabled: boolean;
  status: 'active' | 'suspended';
  portal: PortalType;
  orgId: string;
  orgName: string;
  organization: {
    id: string;
    portal: PortalType;
    name: string;
    businessCategory?: string;
    developerType?: 'individual' | 'company' | 'team';
    country: string;
  } | null;
  role: string;
  memberships: PortalMembershipInfo[];
  hasBusinessAccess: boolean;
  hasDeveloperAccess: boolean;
}

export interface BusinessRegistrationPayload {
  fullName: string;
  businessName: string;
  email: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
  businessCategory: string;
  country: string;
  acceptedTerms: true;
}

export interface DeveloperRegistrationPayload {
  fullName: string;
  email: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
  organizationName?: string;
  developerType: 'individual' | 'company' | 'team';
  country: string;
  acceptedTerms: true;
}

const KNOWN_ROUTES = new Set([
  '/',
  '/business/register',
  '/business/login',
  '/business/dashboard',
  '/developer/register',
  '/developer/login',
  '/developer/dashboard',
]);

function normalizePath(p: string): string {
  const clean = (p || '/').replace(/\/+$/, '') || '/';
  return KNOWN_ROUTES.has(clean) ? clean : '/';
}

export function usePortalAuth() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? normalizePath(window.location.pathname) : '/'
  );
  const [portalUser, setPortalUser] = useState<PortalUser | null>(null);
  // Access token is kept strictly in memory (never localStorage/sessionStorage)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);

  const navigate = useCallback((nextPath: string, replace = false) => {
    const normalized = normalizePath(nextPath);
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== normalized) {
        if (replace) {
          window.history.replaceState({}, '', normalized);
        } else {
          window.history.pushState({}, '', normalized);
        }
      }
    }
    setPathname(normalized);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const portalFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers || {});
      headers.set('X-Requested-With', 'DialwiseSPA');
      if (accessToken && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${accessToken}`);
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(input, {
        ...init,
        headers,
        credentials: 'include',
      });
    },
    [accessToken]
  );

  // Restore existing HttpOnly cookie session on initial load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'include',
          headers: { 'X-Requested-With': 'DialwiseSPA' },
        });
        if (res.ok && active) {
          const json = await res.json();
          if (json.authenticated && json.user) {
            setPortalUser(json.user as PortalUser);
          }
        }
      } catch {
        // Offline or cold start
      } finally {
        if (active) setAuthReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const applyAuthSuccess = useCallback(
    (json: { user: PortalUser; accessToken?: string; refreshToken?: string; redirectTo?: string }) => {
      setPortalUser(json.user);
      if (json.accessToken) setAccessToken(json.accessToken);
      if (json.refreshToken) setRefreshToken(json.refreshToken);
      if (json.redirectTo) {
        navigate(json.redirectTo);
      }
    },
    [navigate]
  );

  const registerBusiness = useCallback(
    async (payload: BusinessRegistrationPayload) => {
      const res = await fetch('/api/auth/business/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Business registration failed.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [applyAuthSuccess]
  );

  const loginBusiness = useCallback(
    async (email: string, password: string) => {
      const res = await fetch('/api/auth/business/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Unable to sign in to Business Portal.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [applyAuthSuccess]
  );

  const registerDeveloper = useCallback(
    async (payload: DeveloperRegistrationPayload) => {
      const res = await fetch('/api/auth/developer/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Developer registration failed.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [applyAuthSuccess]
  );

  const loginDeveloper = useCallback(
    async (email: string, password: string) => {
      const res = await fetch('/api/auth/developer/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Unable to sign in to Developer Portal.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [applyAuthSuccess]
  );

  const syncFirebaseSession = useCallback(
    async (params: { uid: string; email: string; displayName?: string; portal: PortalType; orgName?: string }) => {
      const res = await fetch('/api/auth/firebase-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
        credentials: 'include',
        body: JSON.stringify(params),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Unable to start portal session.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [applyAuthSuccess]
  );

  const switchPortal = useCallback(
    async (target: { portal?: PortalType; orgId?: string }) => {
      const res = await portalFetch('/api/auth/switch-portal', {
        method: 'POST',
        body: JSON.stringify(target),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Portal switch not authorized.');
      }
      applyAuthSuccess(json);
      return json.user as PortalUser;
    },
    [portalFetch, applyAuthSuccess]
  );

  const toggleMfa = useCallback(
    async (enabled: boolean) => {
      const res = await portalFetch('/api/auth/mfa/toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Could not update MFA setting.');
      setPortalUser((prev) => (prev ? { ...prev, mfaEnabled: Boolean(json.mfaEnabled) } : prev));
    },
    [portalFetch]
  );

  const verifyEmail = useCallback(async () => {
    const res = await portalFetch('/api/auth/verify-email', { method: 'POST' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Could not verify email.');
    setPortalUser((prev) => (prev ? { ...prev, emailVerified: true } : prev));
  }, [portalFetch]);

  const requestPasswordReset = useCallback(async (email: string) => {
    const res = await fetch('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'DialwiseSPA' },
      body: JSON.stringify({ email }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Unable to process password reset.');
    return json.message as string;
  }, []);

  const logout = useCallback(async () => {
    try {
      await portalFetch('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // ignore network error on logout
    }
    setPortalUser(null);
    setAccessToken(null);
    setRefreshToken(null);
    navigate('/');
  }, [portalFetch, refreshToken, navigate]);

  return {
    pathname,
    navigate,
    portalUser,
    accessToken,
    authReady,
    portalFetch,
    registerBusiness,
    loginBusiness,
    registerDeveloper,
    loginDeveloper,
    syncFirebaseSession,
    switchPortal,
    toggleMfa,
    verifyEmail,
    requestPasswordReset,
    logout,
  };
}
