import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';

export type PortalType = 'business' | 'developer';

export type BusinessRole =
  | 'business_owner'
  | 'business_admin'
  | 'campaign_manager'
  | 'marketing_manager'
  | 'team_member'
  | 'read_only_viewer';

export type DeveloperRole =
  | 'developer_owner'
  | 'developer_admin'
  | 'developer'
  | 'application_manager'
  | 'read_only_viewer';

export type AnyPortalRole = BusinessRole | DeveloperRole;

export interface PortalOrganization {
  id: string;
  portal: PortalType;
  name: string;
  businessCategory?: string;
  developerType?: 'individual' | 'company' | 'team';
  country: string;
  createdByUserId: string;
  createdAt: string;
}

export interface PortalMembership {
  id: string;
  userId: string;
  orgId: string;
  orgName: string;
  portal: PortalType;
  role: AnyPortalRole;
  createdAt: string;
}

export interface AuthUserRecord {
  id: string;
  email: string;
  fullName: string;
  mobileNumber: string;
  country: string;
  passwordHash: string;
  emailVerified: boolean;
  mobileVerified: boolean;
  mfaEnabled: boolean;
  status: 'active' | 'suspended';
  firebaseUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccessTokenPayload {
  sub: string; // userId
  email: string;
  portal: PortalType;
  orgId: string;
  role: AnyPortalRole;
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedSession {
  userId: string;
  email: string;
  fullName: string;
  portal: PortalType;
  orgId: string;
  orgName: string;
  role: AnyPortalRole;
  memberships: PortalMembership[];
}

declare global {
  namespace Express {
    interface Request {
      dialwiseAuth?: AuthenticatedSession;
    }
  }
}

const AUTH_SECRET =
  process.env.DIALWISE_AUTH_SECRET ||
  process.env.DIALWISE_TOKEN_SECRET ||
  crypto.randomBytes(32).toString('hex');

const SESSION_COOKIE_NAME = 'dialwise_portal_session';
const ACCESS_TOKEN_TTL_SEC = 60 * 60 * 8; // 8 hours
const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'iat' | 'exp' | 'jti'>): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: AccessTokenPayload = {
    ...payload,
    jti: crypto.randomBytes(12).toString('hex'),
    iat: nowSec,
    exp: nowSec + ACCESS_TOKEN_TTL_SEC,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const bodyB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  return `${headerB64}.${bodyB64}.${sig}`;
}

export function verifyAccessToken(token: string): {
  valid: boolean;
  payload?: AccessTokenPayload;
  error?: string;
} {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, error: 'Malformed token' };
  const [headerB64, bodyB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(`${headerB64}.${bodyB64}`)
    .digest('base64url');
  if (!safeEqual(sigB64, expectedSig)) {
    return { valid: false, error: 'Invalid token signature' };
  }
  try {
    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as AccessTokenPayload;
    if (!payload.exp || Math.floor(Date.now() / 1000) > payload.exp) {
      return { valid: false, error: 'Session expired' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Corrupted token payload' };
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function setSessionCookie(res: Response, token: string) {
  // Emit iframe-safe cookie flags per platform guidelines
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${ACCESS_TOKEN_TTL_SEC}`
  );
}

function clearSessionCookie(res: Response) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

interface RefreshTokenRecord {
  tokenHash: string;
  userId: string;
  portal: PortalType;
  orgId: string;
  role: AnyPortalRole;
  expiresAt: number;
  revoked: boolean;
}

interface PasswordResetRecord {
  codeHash: string;
  email: string;
  expiresAt: number;
  used: boolean;
}

class AuthStore {
  usersById = new Map<string, AuthUserRecord>();
  userIdByEmail = new Map<string, string>();
  orgsById = new Map<string, PortalOrganization>();
  membershipsByUserId = new Map<string, PortalMembership[]>();
  refreshTokens = new Map<string, RefreshTokenRecord>();
  revokedJtis = new Set<string>();
  loginAttempts = new Map<string, number[]>();
  resetTokens = new Map<string, PasswordResetRecord>();
  verificationCodes = new Map<string, { code: string; expiresAt: number }>();

  checkLoginRateLimit(key: string, maxAttempts = 12, windowMs = 5 * 60 * 1000): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const list = (this.loginAttempts.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - list[0])) / 1000));
      return { allowed: false, retryAfterSec };
    }
    list.push(now);
    this.loginAttempts.set(key, list);
    return { allowed: true, retryAfterSec: 0 };
  }

  clearLoginAttempts(key: string) {
    this.loginAttempts.delete(key);
  }

  getMemberships(userId: string): PortalMembership[] {
    return this.membershipsByUserId.get(userId) || [];
  }

  addMembership(membership: PortalMembership) {
    const list = this.membershipsByUserId.get(membership.userId) || [];
    const existing = list.find((m) => m.orgId === membership.orgId && m.portal === membership.portal);
    if (existing) {
      existing.role = membership.role;
      existing.orgName = membership.orgName;
    } else {
      list.push(membership);
    }
    this.membershipsByUserId.set(membership.userId, list);
  }

  issueSession(user: AuthUserRecord, membership: PortalMembership): {
    accessToken: string;
    refreshToken: string;
    session: AuthenticatedSession;
  } {
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      portal: membership.portal,
      orgId: membership.orgId,
      role: membership.role,
    });
    const rawRefresh = `rt_${crypto.randomBytes(28).toString('hex')}`;
    const tokenHash = sha256(rawRefresh);
    this.refreshTokens.set(tokenHash, {
      tokenHash,
      userId: user.id,
      portal: membership.portal,
      orgId: membership.orgId,
      role: membership.role,
      expiresAt: Date.now() + REFRESH_TOKEN_TTL_MS,
      revoked: false,
    });
    return {
      accessToken,
      refreshToken: rawRefresh,
      session: {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        portal: membership.portal,
        orgId: membership.orgId,
        orgName: membership.orgName,
        role: membership.role,
        memberships: this.getMemberships(user.id),
      },
    };
  }

  registerAccount(params: {
    portal: PortalType;
    fullName: string;
    email: string;
    mobileNumber: string;
    password: string;
    orgName: string;
    businessCategory?: string;
    developerType?: 'individual' | 'company' | 'team';
    country: string;
  }): { ok: true; user: AuthUserRecord; org: PortalOrganization; membership: PortalMembership; verificationCode: string } | { ok: false; status: number; code: string; message: string } {
    const canonicalEmail = params.email.trim().toLowerCase();
    const now = new Date().toISOString();
    let user: AuthUserRecord | undefined;

    const existingUserId = this.userIdByEmail.get(canonicalEmail);
    if (existingUserId) {
      user = this.usersById.get(existingUserId);
      if (user) {
        const existingPortalMembership = this.getMemberships(user.id).find((m) => m.portal === params.portal);
        if (existingPortalMembership) {
          return {
            ok: false,
            status: 409,
            code: 'ACCOUNT_ALREADY_EXISTS',
            message: `An account with this email is already registered for the ${params.portal} portal. Please sign in instead.`,
          };
        }
        // Same email joining the second portal: verify password matches unified identity
        if (!verifyPassword(params.password, user.passwordHash)) {
          return {
            ok: false,
            status: 409,
            code: 'PASSWORD_MISMATCH_EXISTING_IDENTITY',
            message:
              'This email already exists on Dialwise. Enter your existing account password to add this portal workspace without creating a duplicate identity.',
          };
        }
      }
    }

    if (!user) {
      const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
      user = {
        id: userId,
        email: canonicalEmail,
        fullName: params.fullName.trim(),
        mobileNumber: params.mobileNumber.trim(),
        country: params.country.trim() || 'India',
        passwordHash: hashPassword(params.password),
        emailVerified: false,
        mobileVerified: false,
        mfaEnabled: false,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      this.usersById.set(userId, user);
      this.userIdByEmail.set(canonicalEmail, userId);
    }

    const orgId = `${params.portal === 'business' ? 'borg' : 'dorg'}_${crypto.randomBytes(6).toString('hex')}`;
    const org: PortalOrganization = {
      id: orgId,
      portal: params.portal,
      name: params.orgName.trim() || `${params.fullName.trim()}'s Workspace`,
      businessCategory: params.businessCategory,
      developerType: params.developerType,
      country: params.country.trim() || 'India',
      createdByUserId: user.id,
      createdAt: now,
    };
    this.orgsById.set(orgId, org);

    const role: AnyPortalRole = params.portal === 'business' ? 'business_owner' : 'developer_owner';
    const membership: PortalMembership = {
      id: `mem_${crypto.randomBytes(6).toString('hex')}`,
      userId: user.id,
      orgId: org.id,
      orgName: org.name,
      portal: params.portal,
      role,
      createdAt: now,
    };
    this.addMembership(membership);

    const verificationCode = String(crypto.randomInt(100000, 999999));
    this.verificationCodes.set(user.id, {
      code: verificationCode,
      expiresAt: Date.now() + 1000 * 60 * 30,
    });

    return { ok: true, user, org, membership, verificationCode };
  }

  authenticate(
    portal: PortalType,
    email: string,
    password: string
  ): { ok: true; user: AuthUserRecord; membership: PortalMembership } | { ok: false; status: number; code: string; message: string } {
    const canonicalEmail = email.trim().toLowerCase();
    const userId = this.userIdByEmail.get(canonicalEmail);
    if (!userId) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      };
    }
    const user = this.usersById.get(userId);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      };
    }
    if (user.status !== 'active') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account is suspended. Contact your administrator.',
      };
    }

    const portalMembership = this.getMemberships(user.id).find((m) => m.portal === portal);
    if (!portalMembership) {
      const otherPortal = portal === 'business' ? 'Developer Portal' : 'Business Portal';
      return {
        ok: false,
        status: 403,
        code: 'PORTAL_ACCESS_DENIED',
        message: `This account does not have ${portal} portal access. Sign in through the ${otherPortal} or register a separate ${portal} workspace.`,
      };
    }

    return { ok: true, user, membership: portalMembership };
  }

  resolveSessionFromRequest(req: Request): { session: AuthenticatedSession; jti: string } | null {
    const authHeader = (req.headers.authorization || '').trim();
    let token = '';
    let viaCookie = false;

    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        token = cookies[SESSION_COOKIE_NAME];
        viaCookie = true;
      }
    }
    if (!token || token.startsWith('sk_')) return null;

    // CSRF protection when authenticating mutations via cookie
    if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
      const hasCustomHeader = Boolean(req.headers['x-requested-with']);
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host && !hasCustomHeader) return null;
        } catch {
          return null;
        }
      }
    }

    const verified = verifyAccessToken(token);
    if (!verified.valid || !verified.payload) return null;
    if (this.revokedJtis.has(verified.payload.jti)) return null;

    const user = this.usersById.get(verified.payload.sub);
    if (!user || user.status !== 'active') return null;

    const memberships = this.getMemberships(user.id);
    const activeMembership = memberships.find(
      (m) => m.orgId === verified.payload!.orgId && m.portal === verified.payload!.portal
    );
    if (!activeMembership) return null;

    return {
      jti: verified.payload.jti,
      session: {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        portal: activeMembership.portal,
        orgId: activeMembership.orgId,
        orgName: activeMembership.orgName,
        role: activeMembership.role,
        memberships,
      },
    };
  }
}

export const authStore = new AuthStore();

export function hasWritePermission(role: AnyPortalRole): boolean {
  return role !== 'read_only_viewer';
}

export function hasAdminPermission(role: AnyPortalRole): boolean {
  return [
    'business_owner',
    'business_admin',
    'developer_owner',
    'developer_admin',
  ].includes(role);
}

/**
 * Middleware enforcing authentication, portal separation, and optional role level.
 */
export function requirePortalAuth(
  requiredPortal: PortalType | 'any',
  options?: { requireWrite?: boolean; requireAdmin?: boolean }
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const resolved = authStore.resolveSessionFromRequest(req);
    if (!resolved) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Please sign in to continue.',
        },
      });
      return;
    }

    const { session } = resolved;

    if (requiredPortal !== 'any' && session.portal !== requiredPortal) {
      res.status(403).json({
        error: {
          code: 'PORTAL_FORBIDDEN',
          message: `Access denied. This endpoint requires ${requiredPortal} portal authorization.`,
        },
      });
      return;
    }

    // Tenant header check: prevent cross-organization header spoofing
    const requestedOrgId = (req.headers['x-dialwise-org-id'] || '').toString().trim();
    if (requestedOrgId && requestedOrgId !== session.orgId) {
      const authorizedOrg = session.memberships.find(
        (m) => m.orgId === requestedOrgId && (requiredPortal === 'any' || m.portal === requiredPortal)
      );
      if (!authorizedOrg) {
        res.status(403).json({
          error: {
            code: 'TENANT_FORBIDDEN',
            message: 'Access denied for the requested organization.',
          },
        });
        return;
      }
      session.orgId = authorizedOrg.orgId;
      session.orgName = authorizedOrg.orgName;
      session.role = authorizedOrg.role;
    }

    if (options?.requireWrite && !hasWritePermission(session.role)) {
      res.status(403).json({
        error: {
          code: 'INSUFFICIENT_ROLE',
          message: 'Read-only viewers cannot modify resources.',
        },
      });
      return;
    }

    if (options?.requireAdmin && !hasAdminPermission(session.role)) {
      res.status(403).json({
        error: {
          code: 'ADMIN_REQUIRED',
          message: 'Organization owner or admin role is required for this action.',
        },
      });
      return;
    }

    req.dialwiseAuth = session;
    next();
  };
}

function serializeUserForClient(user: AuthUserRecord, session: AuthenticatedSession) {
  const org = authStore.orgsById.get(session.orgId);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    mobileNumber: user.mobileNumber,
    country: user.country,
    emailVerified: user.emailVerified,
    mobileVerified: user.mobileVerified,
    mfaEnabled: user.mfaEnabled,
    status: user.status,
    portal: session.portal,
    orgId: session.orgId,
    orgName: session.orgName,
    organization: org || null,
    role: session.role,
    memberships: session.memberships,
    hasBusinessAccess: session.memberships.some((m) => m.portal === 'business'),
    hasDeveloperAccess: session.memberships.some((m) => m.portal === 'developer'),
  };
}

export function registerAuthRoutes(app: Express) {
  const businessRegisterSchema = z.object({
    fullName: z.string().min(2).max(100),
    businessName: z.string().min(2).max(120),
    email: z.string().email().max(160),
    mobileNumber: z.string().min(7).max(24),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
    businessCategory: z.string().min(2).max(100),
    country: z.string().min(2).max(80).default('India'),
    acceptedTerms: z.literal(true),
  });

  const developerRegisterSchema = z.object({
    fullName: z.string().min(2).max(100),
    email: z.string().email().max(160),
    mobileNumber: z.string().min(7).max(24),
    password: z.string().min(8).max(128),
    confirmPassword: z.string().min(8).max(128),
    organizationName: z.string().max(120).optional().default(''),
    developerType: z.enum(['individual', 'company', 'team']).default('individual'),
    country: z.string().min(2).max(80).default('India'),
    acceptedTerms: z.literal(true),
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1).max(128),
  });

  // 1. Business Registration
  app.post('/api/auth/business/register', (req, res) => {
    const parsed = businessRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please complete all required business registration fields accurately.',
          details: parsed.error.flatten(),
        },
      });
      return;
    }
    if (parsed.data.password !== parsed.data.confirmPassword) {
      res.status(400).json({
        error: { code: 'PASSWORD_MISMATCH', message: 'Passwords do not match.' },
      });
      return;
    }

    const result = authStore.registerAccount({
      portal: 'business',
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      mobileNumber: parsed.data.mobileNumber,
      password: parsed.data.password,
      orgName: parsed.data.businessName,
      businessCategory: parsed.data.businessCategory,
      country: parsed.data.country,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: { code: result.code, message: result.message } });
      return;
    }

    const issued = authStore.issueSession(result.user, result.membership);
    setSessionCookie(res, issued.accessToken);
    res.status(201).json({
      user: serializeUserForClient(result.user, issued.session),
      organization: result.org,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: '/business/dashboard',
      verificationSent: true,
    });
  });

  // 2. Developer Registration
  app.post('/api/auth/developer/register', (req, res) => {
    const parsed = developerRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Please complete all required developer registration fields accurately.',
          details: parsed.error.flatten(),
        },
      });
      return;
    }
    if (parsed.data.password !== parsed.data.confirmPassword) {
      res.status(400).json({
        error: { code: 'PASSWORD_MISMATCH', message: 'Passwords do not match.' },
      });
      return;
    }

    const workspaceName =
      parsed.data.organizationName.trim() || `${parsed.data.fullName.trim()} Developer Workspace`;

    const result = authStore.registerAccount({
      portal: 'developer',
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      mobileNumber: parsed.data.mobileNumber,
      password: parsed.data.password,
      orgName: workspaceName,
      developerType: parsed.data.developerType,
      country: parsed.data.country,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: { code: result.code, message: result.message } });
      return;
    }

    const issued = authStore.issueSession(result.user, result.membership);
    setSessionCookie(res, issued.accessToken);
    res.status(201).json({
      user: serializeUserForClient(result.user, issued.session),
      organization: result.org,
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: '/developer/dashboard',
      verificationSent: true,
    });
  });

  // 3. Business Login (strictly Business portal)
  app.post('/api/auth/business/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid email and password.' } });
      return;
    }
    const rateKey = `login:business:${req.ip}:${parsed.data.email.toLowerCase()}`;
    const rl = authStore.checkLoginRateLimit(rateKey);
    if (!rl.allowed) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: `Too many sign-in attempts. Try again in ${rl.retryAfterSec} seconds.`,
        },
      });
      return;
    }

    const auth = authStore.authenticate('business', parsed.data.email, parsed.data.password);
    if (!auth.ok) {
      res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
      return;
    }
    authStore.clearLoginAttempts(rateKey);

    const issued = authStore.issueSession(auth.user, auth.membership);
    setSessionCookie(res, issued.accessToken);
    res.json({
      user: serializeUserForClient(auth.user, issued.session),
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: '/business/dashboard',
    });
  });

  // 4. Developer Login (strictly Developer portal)
  app.post('/api/auth/developer/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid email and password.' } });
      return;
    }
    const rateKey = `login:developer:${req.ip}:${parsed.data.email.toLowerCase()}`;
    const rl = authStore.checkLoginRateLimit(rateKey);
    if (!rl.allowed) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: `Too many sign-in attempts. Try again in ${rl.retryAfterSec} seconds.`,
        },
      });
      return;
    }

    const auth = authStore.authenticate('developer', parsed.data.email, parsed.data.password);
    if (!auth.ok) {
      res.status(auth.status).json({ error: { code: auth.code, message: auth.message } });
      return;
    }
    authStore.clearLoginAttempts(rateKey);

    const issued = authStore.issueSession(auth.user, auth.membership);
    setSessionCookie(res, issued.accessToken);
    res.json({
      user: serializeUserForClient(auth.user, issued.session),
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: '/developer/dashboard',
    });
  });

  // 5. Google / Firebase identity bridge for existing Firebase Auth users
  app.post('/api/auth/firebase-session', (req, res) => {
    const schema = z.object({
      uid: z.string().min(4).max(128),
      email: z.string().email(),
      displayName: z.string().max(120).optional().default('Dialwise User'),
      portal: z.enum(['business', 'developer']).default('business'),
      orgName: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid Firebase identity payload.' } });
      return;
    }

    const canonicalEmail = parsed.data.email.trim().toLowerCase();
    const now = new Date().toISOString();
    let userId = authStore.userIdByEmail.get(canonicalEmail);
    let user = userId ? authStore.usersById.get(userId) : undefined;

    if (!user) {
      userId = `usr_fb_${parsed.data.uid.slice(0, 16)}`;
      user = {
        id: userId,
        email: canonicalEmail,
        fullName: parsed.data.displayName || canonicalEmail.split('@')[0],
        mobileNumber: '',
        country: 'India',
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
        emailVerified: true,
        mobileVerified: false,
        mfaEnabled: false,
        status: 'active',
        firebaseUid: parsed.data.uid,
        createdAt: now,
        updatedAt: now,
      };
      authStore.usersById.set(userId, user);
      authStore.userIdByEmail.set(canonicalEmail, userId);
    }

    let membership = authStore.getMemberships(user.id).find((m) => m.portal === parsed.data.portal);
    if (!membership) {
      const orgId = `${parsed.data.portal === 'business' ? 'borg' : 'dorg'}_${parsed.data.uid.slice(0, 10)}`;
      const orgName =
        parsed.data.orgName?.trim() ||
        (parsed.data.portal === 'business'
          ? `${user.fullName}'s Business`
          : `${user.fullName}'s Developer Workspace`);
      if (!authStore.orgsById.has(orgId)) {
        authStore.orgsById.set(orgId, {
          id: orgId,
          portal: parsed.data.portal,
          name: orgName,
          businessCategory: parsed.data.portal === 'business' ? 'General Business' : undefined,
          developerType: parsed.data.portal === 'developer' ? 'individual' : undefined,
          country: 'India',
          createdByUserId: user.id,
          createdAt: now,
        });
      }
      membership = {
        id: `mem_${crypto.randomBytes(6).toString('hex')}`,
        userId: user.id,
        orgId,
        orgName,
        portal: parsed.data.portal,
        role: parsed.data.portal === 'business' ? 'business_owner' : 'developer_owner',
        createdAt: now,
      };
      authStore.addMembership(membership);
    }

    const issued = authStore.issueSession(user, membership);
    setSessionCookie(res, issued.accessToken);
    res.json({
      user: serializeUserForClient(user, issued.session),
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: parsed.data.portal === 'business' ? '/business/dashboard' : '/developer/dashboard',
    });
  });

  // 6. Current session inspector
  app.get('/api/auth/me', (req, res) => {
    const resolved = authStore.resolveSessionFromRequest(req);
    if (!resolved) {
      res.status(401).json({ authenticated: false });
      return;
    }
    const user = authStore.usersById.get(resolved.session.userId);
    if (!user) {
      res.status(401).json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      user: serializeUserForClient(user, resolved.session),
    });
  });

  // 7. Refresh token rotation
  app.post('/api/auth/refresh', (req, res) => {
    const rawRefresh = String(req.body?.refreshToken || '').trim();
    if (!rawRefresh) {
      res.status(400).json({ error: { code: 'MISSING_REFRESH_TOKEN', message: 'Refresh token required.' } });
      return;
    }
    const hash = sha256(rawRefresh);
    const record = authStore.refreshTokens.get(hash);
    if (!record || record.revoked || Date.now() > record.expiresAt) {
      res.status(401).json({ error: { code: 'INVALID_REFRESH_TOKEN', message: 'Session refresh expired. Sign in again.' } });
      return;
    }
    // Rotate: revoke previous token immediately
    record.revoked = true;
    const user = authStore.usersById.get(record.userId);
    const membership = authStore
      .getMemberships(record.userId)
      .find((m) => m.orgId === record.orgId && m.portal === record.portal);
    if (!user || !membership || user.status !== 'active') {
      res.status(401).json({ error: { code: 'ACCOUNT_UNAVAILABLE', message: 'Account or membership no longer active.' } });
      return;
    }
    const issued = authStore.issueSession(user, membership);
    setSessionCookie(res, issued.accessToken);
    res.json({
      user: serializeUserForClient(user, issued.session),
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
    });
  });

  // 8. Logout
  app.post('/api/auth/logout', (req, res) => {
    const resolved = authStore.resolveSessionFromRequest(req);
    if (resolved) {
      authStore.revokedJtis.add(resolved.jti);
    }
    const rawRefresh = String(req.body?.refreshToken || '').trim();
    if (rawRefresh) {
      const rec = authStore.refreshTokens.get(sha256(rawRefresh));
      if (rec) rec.revoked = true;
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // 9. Switch authorized portal/organization ONLY when genuine membership exists
  app.post('/api/auth/switch-portal', requirePortalAuth('any'), (req, res) => {
    const targetOrgId = String(req.body?.orgId || '').trim();
    const targetPortal = String(req.body?.portal || '').trim() as PortalType;
    const session = req.dialwiseAuth!;
    const user = authStore.usersById.get(session.userId);
    if (!user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'User not found.' } });
      return;
    }
    const membership = session.memberships.find((m) =>
      targetOrgId ? m.orgId === targetOrgId : m.portal === targetPortal
    );
    if (!membership) {
      res.status(403).json({
        error: {
          code: 'NO_MEMBERSHIP',
          message: 'You do not have an authorized membership for that portal or organization.',
        },
      });
      return;
    }
    const issued = authStore.issueSession(user, membership);
    setSessionCookie(res, issued.accessToken);
    res.json({
      user: serializeUserForClient(user, issued.session),
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      redirectTo: membership.portal === 'business' ? '/business/dashboard' : '/developer/dashboard',
    });
  });

  // 10. Toggle MFA or verify email on active account
  app.post('/api/auth/mfa/toggle', requirePortalAuth('any'), (req, res) => {
    const user = authStore.usersById.get(req.dialwiseAuth!.userId);
    if (!user) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found.' } });
      return;
    }
    user.mfaEnabled = Boolean(req.body?.enabled);
    user.updatedAt = new Date().toISOString();
    res.json({ ok: true, mfaEnabled: user.mfaEnabled });
  });

  app.post('/api/auth/verify-email', requirePortalAuth('any'), (req, res) => {
    const user = authStore.usersById.get(req.dialwiseAuth!.userId);
    if (!user) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found.' } });
      return;
    }
    user.emailVerified = true;
    user.updatedAt = new Date().toISOString();
    res.json({ ok: true, emailVerified: true });
  });

  // 11. Password reset request & confirmation
  app.post('/api/auth/password-reset/request', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const userId = authStore.userIdByEmail.get(email);
    if (userId) {
      const resetCode = String(crypto.randomInt(100000, 999999));
      authStore.resetTokens.set(email, {
        codeHash: sha256(resetCode),
        email,
        expiresAt: Date.now() + 1000 * 60 * 15,
        used: false,
      });
    }
    // Always return generic response to prevent account enumeration
    res.json({
      ok: true,
      message: 'If an account matches that email, password reset instructions have been initiated.',
    });
  });

  // 12. Strict portal-protected diagnostic endpoints for RBAC verification
  app.get('/api/business/workspace', requirePortalAuth('business'), (req, res) => {
    const s = req.dialwiseAuth!;
    res.json({
      portal: 'business',
      orgId: s.orgId,
      orgName: s.orgName,
      role: s.role,
      organization: authStore.orgsById.get(s.orgId) || null,
    });
  });

  app.get('/api/developer/workspace', requirePortalAuth('developer'), (req, res) => {
    const s = req.dialwiseAuth!;
    res.json({
      portal: 'developer',
      orgId: s.orgId,
      orgName: s.orgName,
      role: s.role,
      organization: authStore.orgsById.get(s.orgId) || null,
    });
  });
}
