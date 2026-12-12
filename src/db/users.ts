import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, userSettings } from './schema.ts';
import { DEFAULT_USER_PREFERENCES } from '../lib/seed-data.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    const user = result[0];
    if (user) {
      await db
        .insert(userSettings)
        .values({
          userId: user.id,
          theme: 'light',
          preferences: DEFAULT_USER_PREFERENCES,
        })
        .onConflictDoNothing({ target: userSettings.userId });
    }
    return user;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Failed to look up user account.', { cause: error });
  }
}
