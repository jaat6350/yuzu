import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { verifyFirebaseIdToken } from '../lib/firebase-admin.ts';
import { isDatabaseConfigured } from '../db/index.ts';
import { getOrCreateUser } from '../db/users.ts';
import {
  resolveScoutSession,
  type ScoutSessionRecord,
} from '../db/scouts.ts';

export const SCOUT_SESSION_COOKIE = 'mt_scout_session';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUserId?: number;
  scoutSession?: ScoutSessionRecord;
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return null;
}

export function resolveRequestScoutSession(req: Request): ScoutSessionRecord | null {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const fromBearer = resolveScoutSession(bearer);
    if (fromBearer) return fromBearer;
  }
  const cookieToken = extractCookieValue(req.headers.cookie, SCOUT_SESSION_COOKIE);
  if (cookieToken) {
    return resolveScoutSession(cookieToken);
  }
  return null;
}

/**
 * Verifies either a valid server-side scout session OR a valid Firebase ID token.
 * Rejects all unauthenticated requests with 401.
 */
export const requireSession = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const scoutSession = resolveRequestScoutSession(req);
  if (scoutSession) {
    req.scoutSession = scoutSession;
    return next();
  }

  const bearer = extractBearerToken(req);
  if (!bearer) {
    return res.status(401).json({ error: 'Unauthorized: Valid session required.' });
  }

  try {
    const decodedToken = await verifyFirebaseIdToken(bearer);
    req.user = decodedToken;
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
  }
};

/**
 * Requires an active administrator (Lead Scout) server-side session.
 */
export const requireAdminSession = (req: AuthRequest, res: Response, next: NextFunction) => {
  const scoutSession = resolveRequestScoutSession(req);
  if (!scoutSession) {
    return res.status(401).json({ error: 'Unauthorized: Valid session required.' });
  }
  if (!scoutSession.isMaster) {
    return res.status(403).json({ error: 'Forbidden: Administrator access required.' });
  }
  req.scoutSession = scoutSession;
  return next();
};

/**
 * Verifies workspace authentication (Firebase ID token or valid server-side scout session)
 * and resolves the backing DB user record.
 */
export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const scoutSession = resolveRequestScoutSession(req);
  if (scoutSession) {
    req.scoutSession = scoutSession;
    if (!isDatabaseConfigured) {
      return res.status(503).json({ error: 'Workspace database temporarily unavailable.' });
    }
    try {
      const dbUser = await getOrCreateUser(
        `scout:${scoutSession.scoutId}`,
        `${scoutSession.username}@mtstudio.local`,
        scoutSession.displayName
      );
      if (dbUser) {
        req.dbUserId = dbUser.id;
      }
    } catch {
      // Allow routes that gracefully fall back when PostgreSQL is unavailable
    }
    if (req.dbUserId) {
      return next();
    }
    return res.status(503).json({ error: 'Workspace database temporarily unavailable.' });
  }

  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
  }

  try {
    const decodedToken = await verifyFirebaseIdToken(token);
    req.user = decodedToken;
    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email ?? `${decodedToken.uid}@mtstudio.local`,
      typeof decodedToken.name === 'string' ? decodedToken.name : null
    );
    if (!dbUser) {
      return res.status(500).json({ error: 'Failed to initialize user workspace' });
    }
    req.dbUserId = dbUser.id;
    next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};
