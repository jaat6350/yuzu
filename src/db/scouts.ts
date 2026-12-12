import crypto from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import { scoutAccounts, scoutActivities } from './schema.ts';
import type { ScoutAccount, ScoutActivity } from '../types/mt.ts';

export const MASTER_USERNAME = process.env.ADMIN_USERNAME || 'Youroyyy';
const MASTER_DEFAULT_PASSWORD = process.env.ADMIN_PASSWORD || 'Aditya123j90';
const MASTER_DISPLAY_NAME = 'Lead Scout';

const SCRYPT_PREFIX = 'scrypt$';
const SCRYPT_KEY_LEN = 64;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export function hashPassword(plaintext: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plaintext, salt, SCRYPT_KEY_LEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

export function isPasswordHashed(stored: string): boolean {
  if (!stored.startsWith(SCRYPT_PREFIX)) return false;
  const parts = stored.split('$');
  return parts.length === 3 && parts[1].length >= 16 && parts[2].length === SCRYPT_KEY_LEN * 2;
}

export function verifyPassword(plaintext: string, stored: string): boolean {
  if (!plaintext || !stored) return false;
  if (!isPasswordHashed(stored)) return false;
  const [, salt, hashHex] = stored.split('$');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(plaintext, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function generateTemporaryPassword(length = 14): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export interface ScoutSessionRecord {
  token: string;
  scoutId: number;
  username: string;
  displayName: string;
  role: ScoutAccount['role'];
  isMaster: boolean;
  createdAtMs: number;
  expiresAtMs: number;
}

interface SignedSessionPayload {
  sid: string;
  id: number;
  u: string;
  d: string;
  r: ScoutAccount['role'];
  m: boolean;
  iat: number;
  exp: number;
}

const revokedTokenIds = new Set<string>();
const revokedScoutBeforeMs = new Map<number, number>();

function signSessionPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
}

function parseSignedSessionToken(token: string): SignedSessionPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64 || sigB64.includes('.')) return null;

  const expectedSig = signSessionPayload(payloadB64);
  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

  try {
    const raw = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<SignedSessionPayload>;
    if (
      typeof parsed.sid !== 'string' ||
      typeof parsed.id !== 'number' ||
      typeof parsed.u !== 'string' ||
      typeof parsed.d !== 'string' ||
      typeof parsed.r !== 'string' ||
      typeof parsed.m !== 'boolean' ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    return parsed as SignedSessionPayload;
  } catch {
    return null;
  }
}

export function createScoutSession(
  scout: ScoutAccount,
  ttlMs: number = SESSION_TTL_MS
): ScoutSessionRecord {
  const revokedBefore = revokedScoutBeforeMs.get(scout.id);
  const now = revokedBefore !== undefined ? Math.max(Date.now(), revokedBefore + 1) : Date.now();
  const payload: SignedSessionPayload = {
    sid: crypto.randomBytes(16).toString('hex'),
    id: scout.id,
    u: scout.username,
    d: scout.displayName,
    r: scout.role,
    m: scout.isMaster,
    iat: now,
    exp: now + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = signSessionPayload(payloadB64);
  const token = `${payloadB64}.${sigB64}`;

  return {
    token,
    scoutId: scout.id,
    username: scout.username,
    displayName: scout.displayName,
    role: scout.role,
    isMaster: scout.isMaster,
    createdAtMs: now,
    expiresAtMs: payload.exp,
  };
}

export function resolveScoutSession(token: string | null | undefined): ScoutSessionRecord | null {
  if (!token) return null;
  const cleaned = token.trim();
  if (!cleaned) return null;

  const payload = parseSignedSessionToken(cleaned);
  if (!payload) return null;
  if (Date.now() > payload.exp) return null;
  if (revokedTokenIds.has(payload.sid)) return null;

  const revokedBefore = revokedScoutBeforeMs.get(payload.id);
  if (revokedBefore !== undefined && payload.iat <= revokedBefore) {
    return null;
  }

  return {
    token: cleaned,
    scoutId: payload.id,
    username: payload.u,
    displayName: payload.d,
    role: payload.r,
    isMaster: payload.m,
    createdAtMs: payload.iat,
    expiresAtMs: payload.exp,
  };
}

export function revokeScoutSession(token: string | null | undefined): void {
  if (!token) return;
  const payload = parseSignedSessionToken(token.trim());
  if (payload) {
    revokedTokenIds.add(payload.sid);
    if (revokedTokenIds.size > 5000) {
      const oldest = revokedTokenIds.values().next().value;
      if (oldest) revokedTokenIds.delete(oldest);
    }
  }
}

export function revokeAllSessionsForScout(scoutId: number): void {
  revokedScoutBeforeMs.set(scoutId, Date.now());
}

class ScoutValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScoutValidationError';
  }
}

interface InternalScoutRecord extends ScoutAccount {
  passwordHash: string;
}

function toPublicScout(record: InternalScoutRecord): ScoutAccount {
  const { passwordHash: _omitted, ...publicFields } = record;
  return publicFields;
}

// Resilient in-memory fallback store used automatically when PostgreSQL is unavailable
const fallbackCreatedAt = new Date().toISOString();
const fallbackScouts: InternalScoutRecord[] = [
  {
    id: 1,
    username: MASTER_USERNAME,
    passwordHash: hashPassword(MASTER_DEFAULT_PASSWORD),
    displayName: MASTER_DISPLAY_NAME,
    role: 'lead_scout',
    isMaster: true,
    status: 'active',
    notes: 'Workspace administrator',
    lastLoginAt: null,
    createdBy: 'system',
    createdAt: fallbackCreatedAt,
    updatedAt: fallbackCreatedAt,
  },
];
let nextFallbackScoutId = 2;

const fallbackActivities: ScoutActivity[] = [];
let nextFallbackActivityId = 1;

function sanitizeMasterName(text: string): string {
  const escapedMaster = MASTER_USERNAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escapedMaster, 'gi'), 'Administrator');
}

function sanitizeActorLabel(username: string | null | undefined): string {
  const cleaned = (username ?? '').trim();
  if (!cleaned) return 'system';
  return cleaned.toLowerCase() === MASTER_USERNAME.toLowerCase() ? 'Administrator' : cleaned;
}

function recordFallbackActivity(
  username: string,
  actionType: ScoutActivity['actionType'],
  actionSummary: string,
  details?: Record<string, unknown>
): void {
  const matched = fallbackScouts.find(
    (s) => s.username.toLowerCase() === username.trim().toLowerCase()
  );
  fallbackActivities.unshift({
    id: nextFallbackActivityId++,
    scoutId: matched?.id ?? null,
    username: sanitizeActorLabel(username),
    actionType,
    actionSummary: sanitizeMasterName(actionSummary),
    details: details ?? {},
    createdAt: new Date().toISOString(),
  });
  if (fallbackActivities.length > 500) {
    fallbackActivities.length = 500;
  }
}

export async function ensureMasterScoutSeeded(): Promise<ScoutAccount> {
  if (!isDatabaseConfigured) {
    return toPublicScout(fallbackScouts[0]);
  }
  try {
    const existing = await db
      .select()
      .from(scoutAccounts)
      .where(eq(scoutAccounts.username, MASTER_USERNAME))
      .limit(1);

    if (existing.length > 0) {
      const row = existing[0];
      const safeDisplayName =
        row.displayName.toLowerCase().includes(MASTER_USERNAME.toLowerCase())
          ? MASTER_DISPLAY_NAME
          : row.displayName;
      const needsHashUpgrade = !isPasswordHashed(row.password);
      if (safeDisplayName !== row.displayName || needsHashUpgrade) {
        await db
          .update(scoutAccounts)
          .set({
            displayName: safeDisplayName,
            password: needsHashUpgrade ? hashPassword(row.password) : row.password,
            updatedAt: new Date(),
          })
          .where(eq(scoutAccounts.id, row.id));
      }
      return {
        id: row.id,
        username: row.username,
        displayName: safeDisplayName,
        role: 'lead_scout',
        isMaster: true,
        status: 'active',
        notes: row.notes,
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
        createdBy: sanitizeActorLabel(row.createdBy),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    const inserted = await db
      .insert(scoutAccounts)
      .values({
        username: MASTER_USERNAME,
        password: hashPassword(MASTER_DEFAULT_PASSWORD),
        displayName: MASTER_DISPLAY_NAME,
        role: 'lead_scout',
        isMaster: true,
        status: 'active',
        notes: 'Workspace administrator',
        createdBy: 'system',
      })
      .returning();

    const master = inserted[0];
    return {
      id: master.id,
      username: master.username,
      displayName: master.displayName,
      role: 'lead_scout',
      isMaster: true,
      status: 'active',
      notes: master.notes,
      lastLoginAt: null,
      createdBy: sanitizeActorLabel(master.createdBy),
      createdAt: master.createdAt.toISOString(),
      updatedAt: master.updatedAt.toISOString(),
    };
  } catch {
    return toPublicScout(fallbackScouts[0]);
  }
}

export async function getScoutById(id: number): Promise<ScoutAccount | null> {
  if (!isDatabaseConfigured) {
    const found = fallbackScouts.find((s) => s.id === id);
    return found ? toPublicScout(found) : null;
  }
  try {
    const rows = await db
      .select()
      .from(scoutAccounts)
      .where(eq(scoutAccounts.id, id))
      .limit(1);
    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      id: r.id,
      username: r.username,
      displayName: r.isMaster ? MASTER_DISPLAY_NAME : r.displayName,
      role: r.role as ScoutAccount['role'],
      isMaster: r.isMaster,
      status: r.status as 'active' | 'suspended',
      notes: r.notes,
      lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
      createdBy: sanitizeActorLabel(r.createdBy),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  } catch {
    const found = fallbackScouts.find((s) => s.id === id);
    return found ? toPublicScout(found) : null;
  }
}

export async function authenticateScout(
  usernameInput: string,
  passwordInput: string
): Promise<{ success: boolean; scout?: ScoutAccount; error?: string }> {
  const trimmedUser = usernameInput.trim();
  const trimmedPass = passwordInput.trim();

  if (!trimmedUser || !trimmedPass) {
    return { success: false, error: 'Username and password are required.' };
  }

  if (!isDatabaseConfigured) {
    const match = fallbackScouts.find(
      (s) => s.username.toLowerCase() === trimmedUser.toLowerCase()
    );
    if (!match || !verifyPassword(trimmedPass, match.passwordHash)) {
      return { success: false, error: 'Invalid username or password.' };
    }
    if (match.status === 'suspended') {
      return {
        success: false,
        error: 'This account is suspended. Contact your workspace administrator.',
      };
    }
    const nowIso = new Date().toISOString();
    match.lastLoginAt = nowIso;
    match.updatedAt = nowIso;
    recordFallbackActivity(
      match.username,
      'login',
      `${match.isMaster ? 'Lead Scout' : match.displayName} signed in to Yuzu`,
      { scoutId: match.id, role: match.role }
    );
    return {
      success: true,
      scout: toPublicScout(match),
    };
  }

  try {
    await ensureMasterScoutSeeded();

    const rows = await db
      .select()
      .from(scoutAccounts)
      .where(sql`LOWER(${scoutAccounts.username}) = LOWER(${trimmedUser})`)
      .limit(1);

    if (rows.length === 0) {
      return { success: false, error: 'Invalid username or password.' };
    }

    const scout = rows[0];

    if (scout.status === 'suspended') {
      return {
        success: false,
        error: 'This account is suspended. Contact your workspace administrator.',
      };
    }

    if (!verifyPassword(trimmedPass, scout.password)) {
      return { success: false, error: 'Invalid username or password.' };
    }

    const now = new Date();
    const upgradedHash = isPasswordHashed(scout.password)
      ? scout.password
      : hashPassword(trimmedPass);

    await db
      .update(scoutAccounts)
      .set({
        password: upgradedHash,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(eq(scoutAccounts.id, scout.id));

    await recordScoutActivity(
      scout.username,
      'login',
      `${scout.isMaster ? 'Lead Scout' : scout.displayName} signed in to Yuzu`,
      { scoutId: scout.id, role: scout.role }
    );

    return {
      success: true,
      scout: {
        id: scout.id,
        username: scout.username,
        displayName: scout.isMaster ? MASTER_DISPLAY_NAME : scout.displayName,
        role: scout.role as ScoutAccount['role'],
        isMaster: scout.isMaster,
        status: scout.status as 'active' | 'suspended',
        notes: scout.notes,
        lastLoginAt: now.toISOString(),
        createdBy: sanitizeActorLabel(scout.createdBy),
        createdAt: scout.createdAt.toISOString(),
        updatedAt: now.toISOString(),
      },
    };
  } catch {
    const match = fallbackScouts.find(
      (s) => s.username.toLowerCase() === trimmedUser.toLowerCase()
    );
    if (!match || !verifyPassword(trimmedPass, match.passwordHash)) {
      return { success: false, error: 'Invalid username or password.' };
    }
    if (match.status === 'suspended') {
      return {
        success: false,
        error: 'This account is suspended. Contact your workspace administrator.',
      };
    }
    const nowIso = new Date().toISOString();
    match.lastLoginAt = nowIso;
    match.updatedAt = nowIso;
    recordFallbackActivity(
      match.username,
      'login',
      `${match.isMaster ? 'Lead Scout' : match.displayName} signed in to Yuzu`,
      { scoutId: match.id, role: match.role }
    );
    return {
      success: true,
      scout: toPublicScout(match),
    };
  }
}

export async function getAllScouts(): Promise<ScoutAccount[]> {
  if (!isDatabaseConfigured) {
    return [...fallbackScouts]
      .sort((a, b) => Number(b.isMaster) - Number(a.isMaster) || a.id - b.id)
      .map(toPublicScout);
  }
  try {
    await ensureMasterScoutSeeded();
    const rows = await db
      .select()
      .from(scoutAccounts)
      .orderBy(desc(scoutAccounts.isMaster), scoutAccounts.id);

    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.isMaster ? MASTER_DISPLAY_NAME : r.displayName,
      role: r.role as ScoutAccount['role'],
      isMaster: r.isMaster,
      status: r.status as 'active' | 'suspended',
      notes: r.notes,
      lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
      createdBy: sanitizeActorLabel(r.createdBy),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  } catch {
    return [...fallbackScouts]
      .sort((a, b) => Number(b.isMaster) - Number(a.isMaster) || a.id - b.id)
      .map(toPublicScout);
  }
}

export async function createScoutAccount(params: {
  username: string;
  password: string;
  displayName: string;
  role?: 'scout' | 'senior_scout' | 'analyst';
  notes?: string;
  createdBy?: string;
}): Promise<ScoutAccount> {
  const username = params.username.trim();
  const password = params.password.trim();
  const displayName = params.displayName.trim() || username;
  const role = params.role ?? 'scout';
  const notes = params.notes?.trim() || null;
  const createdBy = params.createdBy || MASTER_USERNAME;

  if (!username) throw new ScoutValidationError('Username is required');
  if (!password) throw new ScoutValidationError('Password is required');
  if (username.length < 3) throw new ScoutValidationError('Username must be at least 3 characters');
  if (password.length < 8) throw new ScoutValidationError('Password must be at least 8 characters');

  const hashed = hashPassword(password);

  try {
    if (!isDatabaseConfigured) {
      throw new Error('DB_UNCONFIGURED');
    }
    const existing = await db
      .select({ id: scoutAccounts.id })
      .from(scoutAccounts)
      .where(sql`LOWER(${scoutAccounts.username}) = LOWER(${username})`)
      .limit(1);

    if (existing.length > 0) {
      throw new ScoutValidationError(`Username "${username}" is already taken.`);
    }

    const inserted = await db
      .insert(scoutAccounts)
      .values({
        username,
        password: hashed,
        displayName,
        role,
        isMaster: false,
        status: 'active',
        notes,
        createdBy: sanitizeActorLabel(createdBy),
      })
      .returning();

    const newScout = inserted[0];

    await recordScoutActivity(
      createdBy,
      'create_scout',
      `Created member account "${username}" (${displayName}) with role ${role}`,
      { createdScoutId: newScout.id, username, role }
    );

    return {
      id: newScout.id,
      username: newScout.username,
      displayName: newScout.displayName,
      role: newScout.role as ScoutAccount['role'],
      isMaster: false,
      status: 'active',
      notes: newScout.notes,
      lastLoginAt: null,
      createdBy: sanitizeActorLabel(newScout.createdBy),
      createdAt: newScout.createdAt.toISOString(),
      updatedAt: newScout.updatedAt.toISOString(),
    };
  } catch (err) {
    if (err instanceof ScoutValidationError) throw err;

    if (fallbackScouts.some((s) => s.username.toLowerCase() === username.toLowerCase())) {
      throw new ScoutValidationError(`Username "${username}" is already taken.`);
    }
    const nowIso = new Date().toISOString();
    const created: InternalScoutRecord = {
      id: nextFallbackScoutId++,
      username,
      passwordHash: hashed,
      displayName,
      role,
      isMaster: false,
      status: 'active',
      notes,
      lastLoginAt: null,
      createdBy: sanitizeActorLabel(createdBy),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    fallbackScouts.push(created);
    recordFallbackActivity(
      createdBy,
      'create_scout',
      `Created member account "${username}" (${displayName}) with role ${role}`,
      { createdScoutId: created.id, username, role }
    );
    return toPublicScout(created);
  }
}

export async function updateScoutAccount(
  id: number,
  params: {
    username?: string;
    password?: string;
    displayName?: string;
    role?: 'lead_scout' | 'scout' | 'senior_scout' | 'analyst';
    status?: 'active' | 'suspended';
    notes?: string;
    updatedBy?: string;
  }
): Promise<ScoutAccount> {
  const updatedBy = params.updatedBy || MASTER_USERNAME;
  const trimmedNewPass = params.password?.trim();
  if (trimmedNewPass && trimmedNewPass.length < 8) {
    throw new ScoutValidationError('Password must be at least 8 characters');
  }
  const hashedNewPass = trimmedNewPass ? hashPassword(trimmedNewPass) : null;

  try {
    if (!isDatabaseConfigured) {
      throw new Error('DB_UNCONFIGURED');
    }
    const rows = await db.select().from(scoutAccounts).where(eq(scoutAccounts.id, id)).limit(1);
    if (rows.length === 0) throw new ScoutValidationError('Account not found.');

    const existing = rows[0];

    if (params.username && params.username.trim().toLowerCase() !== existing.username.toLowerCase()) {
      const conflict = await db
        .select({ id: scoutAccounts.id })
        .from(scoutAccounts)
        .where(sql`LOWER(${scoutAccounts.username}) = LOWER(${params.username.trim()})`)
        .limit(1);
      if (conflict.length > 0) {
        throw new ScoutValidationError(`Username "${params.username}" is already taken.`);
      }
    }

    const now = new Date();
    const nextStatus = params.status && !existing.isMaster ? params.status : existing.status;
    const updated = await db
      .update(scoutAccounts)
      .set({
        username: params.username ? params.username.trim() : existing.username,
        password: hashedNewPass ?? existing.password,
        displayName: params.displayName ? params.displayName.trim() : existing.displayName,
        role: params.role && !existing.isMaster ? params.role : existing.role,
        status: nextStatus,
        notes: params.notes !== undefined ? params.notes.trim() : existing.notes,
        updatedAt: now,
      })
      .where(eq(scoutAccounts.id, id))
      .returning();

    const r = updated[0];

    if (nextStatus === 'suspended' || hashedNewPass) {
      revokeAllSessionsForScout(r.id);
    }

    await recordScoutActivity(
      updatedBy,
      'edit_scout',
      `Updated member account "${r.isMaster ? 'Lead Scout' : r.username}"`,
      { scoutId: r.id }
    );

    return {
      id: r.id,
      username: r.username,
      displayName: r.isMaster ? MASTER_DISPLAY_NAME : r.displayName,
      role: r.role as ScoutAccount['role'],
      isMaster: r.isMaster,
      status: r.status as 'active' | 'suspended',
      notes: r.notes,
      lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
      createdBy: sanitizeActorLabel(r.createdBy),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  } catch (err) {
    if (err instanceof ScoutValidationError) throw err;

    const idx = fallbackScouts.findIndex((s) => s.id === id);
    if (idx === -1) throw new ScoutValidationError('Account not found.');
    const existing = fallbackScouts[idx];

    if (params.username && params.username.trim().toLowerCase() !== existing.username.toLowerCase()) {
      const conflict = fallbackScouts.some(
        (s) => s.id !== id && s.username.toLowerCase() === params.username!.trim().toLowerCase()
      );
      if (conflict) {
        throw new ScoutValidationError(`Username "${params.username}" is already taken.`);
      }
    }

    const nowIso = new Date().toISOString();
    const nextStatus = params.status && !existing.isMaster ? params.status : existing.status;
    const updated: InternalScoutRecord = {
      ...existing,
      username: params.username ? params.username.trim() : existing.username,
      passwordHash: hashedNewPass ?? existing.passwordHash,
      displayName: params.displayName ? params.displayName.trim() : existing.displayName,
      role: params.role && !existing.isMaster ? params.role : existing.role,
      status: nextStatus,
      notes: params.notes !== undefined ? params.notes.trim() : existing.notes,
      updatedAt: nowIso,
    };
    fallbackScouts[idx] = updated;
    if (nextStatus === 'suspended' || hashedNewPass) {
      revokeAllSessionsForScout(updated.id);
    }
    recordFallbackActivity(
      updatedBy,
      'edit_scout',
      `Updated member account "${updated.isMaster ? 'Lead Scout' : updated.username}"`,
      { scoutId: updated.id }
    );
    return toPublicScout(updated);
  }
}

export async function resetScoutPassword(
  id: number,
  options: { newPassword?: string; requestedBy?: string }
): Promise<{ scout: ScoutAccount; temporaryPassword?: string }> {
  const requestedBy = options.requestedBy || MASTER_USERNAME;
  const customPass = options.newPassword?.trim();
  if (customPass && customPass.length < 8) {
    throw new ScoutValidationError('New password must be at least 8 characters.');
  }

  const generated = !customPass;
  const plainNext = customPass || generateTemporaryPassword(14);
  const hashed = hashPassword(plainNext);

  try {
    if (!isDatabaseConfigured) {
      throw new Error('DB_UNCONFIGURED');
    }
    const rows = await db.select().from(scoutAccounts).where(eq(scoutAccounts.id, id)).limit(1);
    if (rows.length === 0) throw new ScoutValidationError('Account not found.');
    const existing = rows[0];
    const now = new Date();
    const updated = await db
      .update(scoutAccounts)
      .set({ password: hashed, updatedAt: now })
      .where(eq(scoutAccounts.id, id))
      .returning();

    const r = updated[0];
    revokeAllSessionsForScout(r.id);

    await recordScoutActivity(
      requestedBy,
      'reset_password',
      `Reset password for "${r.isMaster ? 'Lead Scout' : r.username}"`,
      { scoutId: r.id, generated }
    );

    const scout: ScoutAccount = {
      id: r.id,
      username: r.username,
      displayName: r.isMaster ? MASTER_DISPLAY_NAME : r.displayName,
      role: r.role as ScoutAccount['role'],
      isMaster: r.isMaster,
      status: r.status as 'active' | 'suspended',
      notes: r.notes,
      lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
      createdBy: sanitizeActorLabel(r.createdBy),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
    return generated ? { scout, temporaryPassword: plainNext } : { scout };
  } catch (err) {
    if (err instanceof ScoutValidationError) throw err;
    const idx = fallbackScouts.findIndex((s) => s.id === id);
    if (idx === -1) throw new ScoutValidationError('Account not found.');
    const nowIso = new Date().toISOString();
    fallbackScouts[idx] = {
      ...fallbackScouts[idx],
      passwordHash: hashed,
      updatedAt: nowIso,
    };
    revokeAllSessionsForScout(id);
    const updated = fallbackScouts[idx];
    recordFallbackActivity(
      requestedBy,
      'reset_password',
      `Reset password for "${updated.isMaster ? 'Lead Scout' : updated.username}"`,
      { scoutId: updated.id, generated }
    );
    return generated
      ? { scout: toPublicScout(updated), temporaryPassword: plainNext }
      : { scout: toPublicScout(updated) };
  }
}

export async function deleteScoutAccount(id: number, requestedBy = MASTER_USERNAME): Promise<void> {
  try {
    if (!isDatabaseConfigured) {
      throw new Error('DB_UNCONFIGURED');
    }
    const rows = await db.select().from(scoutAccounts).where(eq(scoutAccounts.id, id)).limit(1);
    if (rows.length === 0) throw new ScoutValidationError('Account not found.');

    const scout = rows[0];
    if (scout.isMaster || scout.username.toLowerCase() === MASTER_USERNAME.toLowerCase()) {
      throw new ScoutValidationError('The primary administrator account cannot be deleted.');
    }

    await db.delete(scoutAccounts).where(eq(scoutAccounts.id, id));
    revokeAllSessionsForScout(id);

    await recordScoutActivity(
      requestedBy,
      'delete_scout',
      `Removed member account "${scout.username}" (${scout.displayName})`,
      { deletedScoutId: id, username: scout.username }
    );
  } catch (err) {
    if (err instanceof ScoutValidationError) throw err;

    const idx = fallbackScouts.findIndex((s) => s.id === id);
    if (idx === -1) throw new ScoutValidationError('Account not found.');
    const scout = fallbackScouts[idx];
    if (scout.isMaster || scout.username.toLowerCase() === MASTER_USERNAME.toLowerCase()) {
      throw new ScoutValidationError('The primary administrator account cannot be deleted.');
    }
    fallbackScouts.splice(idx, 1);
    revokeAllSessionsForScout(id);
    recordFallbackActivity(
      requestedBy,
      'delete_scout',
      `Removed member account "${scout.username}" (${scout.displayName})`,
      { deletedScoutId: id, username: scout.username }
    );
  }
}

export async function recordScoutActivity(
  username: string,
  actionType: ScoutActivity['actionType'],
  actionSummary: string,
  details?: Record<string, unknown>
): Promise<void> {
  if (!isDatabaseConfigured) {
    recordFallbackActivity(username, actionType, actionSummary, details);
    return;
  }
  try {
    let scoutId: number | null = null;
    const scout = await db
      .select({ id: scoutAccounts.id })
      .from(scoutAccounts)
      .where(sql`LOWER(${scoutAccounts.username}) = LOWER(${username.trim()})`)
      .limit(1);

    if (scout.length > 0) {
      scoutId = scout[0].id;
    }

    await db.insert(scoutActivities).values({
      scoutId,
      username: sanitizeActorLabel(username),
      actionType,
      actionSummary: sanitizeMasterName(actionSummary),
      details: details ?? {},
      createdAt: new Date(),
    });
  } catch {
    recordFallbackActivity(username, actionType, actionSummary, details);
  }
}

export async function getScoutActivities(
  limit = 200,
  filterUsername?: string,
  filterAction?: string
): Promise<ScoutActivity[]> {
  if (!isDatabaseConfigured) {
    let items = [...fallbackActivities];
    if (filterUsername && filterUsername !== 'all') {
      const target = sanitizeActorLabel(filterUsername).toLowerCase();
      items = items.filter((a) => a.username.toLowerCase() === target);
    }
    if (filterAction && filterAction !== 'all') {
      items = items.filter((a) => a.actionType === filterAction);
    }
    return items.slice(0, limit);
  }
  try {
    let query = db.select().from(scoutActivities);

    if (filterUsername && filterUsername !== 'all') {
      query = query.where(sql`LOWER(${scoutActivities.username}) = LOWER(${filterUsername.trim()})`) as any;
    }

    if (filterAction && filterAction !== 'all') {
      query = query.where(eq(scoutActivities.actionType, filterAction)) as any;
    }

    const rows = await query.orderBy(desc(scoutActivities.createdAt)).limit(limit);

    return rows.map((r) => ({
      id: r.id,
      scoutId: r.scoutId,
      username: sanitizeActorLabel(r.username),
      actionType: r.actionType as ScoutActivity['actionType'],
      actionSummary: sanitizeMasterName(r.actionSummary),
      details: (r.details ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch {
    let items = [...fallbackActivities];
    if (filterUsername && filterUsername !== 'all') {
      const target = sanitizeActorLabel(filterUsername).toLowerCase();
      items = items.filter((a) => a.username.toLowerCase() === target);
    }
    if (filterAction && filterAction !== 'all') {
      items = items.filter((a) => a.actionType === filterAction);
    }
    return items.slice(0, limit);
  }
}
