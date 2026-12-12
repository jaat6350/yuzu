import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createScoutSession,
  resolveScoutSession,
  revokeAllSessionsForScout,
  revokeScoutSession,
  MASTER_USERNAME,
} from '../db/scouts.ts';
import { handler } from '../../netlify/functions/api.ts';
import type { ScoutAccount } from '../types/mt.ts';

function makeScout(overrides: Partial<ScoutAccount> = {}): ScoutAccount {
  const nowIso = new Date().toISOString();
  return {
    id: 42,
    username: 'scout_tester',
    displayName: 'Scout Tester',
    role: 'scout',
    isMaster: false,
    status: 'active',
    notes: null,
    lastLoginAt: null,
    createdBy: 'system',
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

function makeLambdaEvent(opts: {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  const bodyStr = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  const parsed = new URL(`https://mtstudio.netlify.app${opts.path}`);
  const queryStringParameters: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    queryStringParameters[key] = value;
  });
  return {
    httpMethod: opts.method,
    path: parsed.pathname,
    rawUrl: parsed.toString(),
    headers: {
      host: 'mtstudio.netlify.app',
      'x-forwarded-proto': 'https',
      ...(bodyStr ? { 'content-type': 'application/json' } : {}),
      ...(opts.headers ?? {}),
    },
    queryStringParameters,
    body: bodyStr ?? null,
    isBase64Encoded: false,
  };
}

test('signed session tokens verify cleanly, reject tampering/expiry, and honor revocation', () => {
  const scout = makeScout();
  const session = createScoutSession(scout);

  // Valid token resolves cleanly
  const resolved = resolveScoutSession(session.token);
  assert.ok(resolved);
  assert.equal(resolved.scoutId, 42);
  assert.equal(resolved.username, 'scout_tester');
  assert.equal(resolved.isMaster, false);

  // Tampered signature rejected
  const [payloadB64, sigB64] = session.token.split('.');
  const badSig = (sigB64[0] === 'a' ? 'b' : 'a') + sigB64.slice(1);
  assert.equal(resolveScoutSession(`${payloadB64}.${badSig}`), null);

  // Tampered payload rejected
  const fakePayload = Buffer.from(
    JSON.stringify({ sid: 'x', id: 1, u: 'admin', d: 'Admin', r: 'lead_scout', m: true, iat: Date.now(), exp: Date.now() + 60_000 })
  ).toString('base64url');
  assert.equal(resolveScoutSession(`${fakePayload}.${sigB64}`), null);

  // Expired token rejected
  const expired = createScoutSession(scout, -1000);
  assert.equal(resolveScoutSession(expired.token), null);

  // Single-session revocation
  revokeScoutSession(session.token);
  assert.equal(resolveScoutSession(session.token), null);

  // Revoke-all-for-scout invalidates old sessions while permitting newly issued ones
  const s1 = createScoutSession(scout);
  const s2 = createScoutSession(scout);
  assert.ok(resolveScoutSession(s1.token));
  assert.ok(resolveScoutSession(s2.token));
  revokeAllSessionsForScout(scout.id);
  assert.equal(resolveScoutSession(s1.token), null);
  assert.equal(resolveScoutSession(s2.token), null);

  const s3 = createScoutSession(scout);
  assert.ok(resolveScoutSession(s3.token));
});

test('Netlify Function handler routes /api, /.netlify/functions/api, and root paths cleanly', async () => {
  for (const path of ['/api/health', '/.netlify/functions/api/health', '/health']) {
    const res = (await handler(makeLambdaEvent({ method: 'GET', path }) as any, {} as any)) as any;
    assert.equal(res.statusCode, 200, `expected 200 for ${path}`);
    assert.match(String(res.headers?.['content-type'] ?? ''), /application\/json/i);
    const body = JSON.parse(res.body);
    assert.equal(body.status, 'ok');
  }
});

test('Netlify Function handler authenticates scout login, validates session via Bearer & Cookie, enforces CSRF, and revokes on logout', async () => {
  // Wrong password returns 401 JSON
  const badLogin = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/scouts/login',
      body: { username: MASTER_USERNAME, password: 'wrong-password' },
    }) as any,
    {} as any
  )) as any;
  assert.equal(badLogin.statusCode, 401);
  assert.match(String(badLogin.headers?.['content-type'] ?? ''), /application\/json/i);

  // Valid login returns 200 JSON + signed token + HttpOnly cookie
  const password = process.env.ADMIN_PASSWORD || 'Aditya123j90';
  const goodLogin = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/.netlify/functions/api/scouts/login',
      body: { username: MASTER_USERNAME, password },
    }) as any,
    {} as any
  )) as any;
  assert.equal(goodLogin.statusCode, 200);
  const loginJson = JSON.parse(goodLogin.body);
  assert.equal(loginJson.success, true);
  assert.equal(loginJson.scout.username, MASTER_USERNAME);
  assert.ok(typeof loginJson.token === 'string' && loginJson.token.includes('.'));

  const setCookie = String(goodLogin.headers?.['set-cookie'] ?? '');
  assert.match(setCookie, /mt_scout_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Secure/i);

  // Unauthenticated /api/scouts/me returns 401 JSON
  const unauthMe = (await handler(
    makeLambdaEvent({ method: 'GET', path: '/api/scouts/me' }) as any,
    {} as any
  )) as any;
  assert.equal(unauthMe.statusCode, 401);

  // Bearer-authenticated /api/scouts/me returns 200 JSON
  const bearerMe = (await handler(
    makeLambdaEvent({
      method: 'GET',
      path: '/api/scouts/me',
      headers: { authorization: `Bearer ${loginJson.token}` },
    }) as any,
    {} as any
  )) as any;
  assert.equal(bearerMe.statusCode, 200);
  const bearerMeJson = JSON.parse(bearerMe.body);
  assert.equal(bearerMeJson.authenticated, true);
  assert.equal(bearerMeJson.scout.username, MASTER_USERNAME);

  // Cookie-authenticated /api/scouts/me returns 200 JSON
  const cookieMe = (await handler(
    makeLambdaEvent({
      method: 'GET',
      path: '/api/scouts/me',
      headers: { cookie: `mt_scout_session=${encodeURIComponent(loginJson.token)}` },
    }) as any,
    {} as any
  )) as any;
  assert.equal(cookieMe.statusCode, 200);

  // Cross-origin cookie-only mutation rejected (CSRF check)
  const crossOriginPost = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/scouts/activity',
      headers: {
        cookie: `mt_scout_session=${encodeURIComponent(loginJson.token)}`,
        origin: 'https://evil.example.com',
      },
      body: { actionType: 'login', actionSummary: 'forged' },
    }) as any,
    {} as any
  )) as any;
  assert.equal(crossOriginPost.statusCode, 403);

  // Logout revokes token so subsequent /api/scouts/me fails with 401
  const logoutRes = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/scouts/logout',
      headers: { authorization: `Bearer ${loginJson.token}` },
    }) as any,
    {} as any
  )) as any;
  assert.equal(logoutRes.statusCode, 200);

  const afterLogoutMe = (await handler(
    makeLambdaEvent({
      method: 'GET',
      path: '/api/scouts/me',
      headers: { authorization: `Bearer ${loginJson.token}` },
    }) as any,
    {} as any
  )) as any;
  assert.equal(afterLogoutMe.statusCode, 401);
});

test('Netlify handler serves /api/roblox/live/artwork and resolves Dead Rails with real Roblox artwork', async () => {
  const password = process.env.ADMIN_PASSWORD || 'Aditya123j90';
  const loginRes = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/scouts/login',
      body: { username: MASTER_USERNAME, password },
    }) as any,
    {} as any
  )) as any;
  assert.equal(loginRes.statusCode, 200);
  const { token } = JSON.parse(loginRes.body);

  // Unauthenticated artwork request is rejected
  const unauthArt = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/roblox/live/artwork',
      body: { universeIds: [7018190066] },
    }) as any,
    {} as any
  )) as any;
  assert.equal(unauthArt.statusCode, 401);

  // Authenticated artwork batch resolves Dead Rails (7018190066) and VEF (9865604662) with forceRefresh
  const artRes = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/.netlify/functions/api/roblox/live/artwork',
      headers: { authorization: `Bearer ${token}` },
      body: { universeIds: [7018190066, 994732206, 9865604662], forceRefresh: true },
    }) as any,
    {} as any
  )) as any;
  assert.equal(artRes.statusCode, 200);
  const artJson = JSON.parse(artRes.body);
  assert.ok(artJson.artwork['7018190066']?.iconUrl?.includes('rbxcdn.com'));
  assert.ok(artJson.artwork['7018190066']?.thumbnailUrl?.includes('rbxcdn.com'));
  assert.ok(artJson.artwork['9865604662']?.iconUrl?.includes('rbxcdn.com'));
  assert.ok(artJson.artwork['9865604662']?.thumbnailUrl?.includes('rbxcdn.com'));

  // Authenticated bootstrap with advance=1 returns populated games with CDN icons
  const bootstrapRes = (await handler(
    makeLambdaEvent({
      method: 'GET',
      path: '/api/roblox/live/bootstrap?advance=1',
      headers: { authorization: `Bearer ${token}` },
    }) as any,
    {} as any
  )) as any;
  assert.equal(bootstrapRes.statusCode, 200);
  const bootstrapJson = JSON.parse(bootstrapRes.body);
  assert.ok(Array.isArray(bootstrapJson.games) && bootstrapJson.games.length >= 25);
  assert.ok(bootstrapJson.games.some((g: any) => typeof g.iconUrl === 'string' && g.iconUrl.includes('rbxcdn.com')));

  // Priority search for "Dead Rails Alpha" returns real universe 7018190066 with artwork
  const searchRes = (await handler(
    makeLambdaEvent({
      method: 'POST',
      path: '/api/roblox/live/priority-search',
      headers: { authorization: `Bearer ${token}` },
      body: { query: 'Dead Rails Alpha' },
    }) as any,
    {} as any
  )) as any;
  assert.equal(searchRes.statusCode, 200);
  const searchJson = JSON.parse(searchRes.body);
  const deadRails = (searchJson.games ?? []).find((g: any) => g.universeId === 7018190066);
  assert.ok(deadRails, 'Expected Dead Rails (7018190066) from priority-search');
  assert.ok(deadRails.iconUrl?.includes('rbxcdn.com'));
});


