import fs from 'node:fs';
import path from 'node:path';
import type { DecodedIdToken } from 'firebase-admin/auth';

function resolveFirebaseProjectId(): string | undefined {
  const fromEnv =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT;
  if (fromEnv && fromEnv.trim()) {
    return fromEnv.trim();
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // Fall back to default ADC project resolution
  }
  return undefined;
}

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  const { getApps, initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');

  if (!getApps().length) {
    const projectId = resolveFirebaseProjectId();
    initializeApp(projectId ? { projectId } : undefined);
  }
  return getAuth().verifyIdToken(token);
}
