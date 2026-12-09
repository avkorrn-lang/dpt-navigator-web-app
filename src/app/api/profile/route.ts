import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { profiles } from '@/db/schema';
import { eq } from 'drizzle-orm';
import type { ProfileType } from '@/lib/emotions';

// Приватные данные (результат психологического профилирования) — запрещаем кэширование
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const userKey = req.nextUrl.searchParams.get('userKey');
  if (!userKey) return NextResponse.json({ profile: null }, { headers: NO_STORE });
  const rows = await db.select().from(profiles).where(eq(profiles.userKey, userKey)).limit(1);
  return NextResponse.json({ profile: rows[0] ?? null }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const userKey = String(body.userKey ?? '');
    if (!userKey || userKey.length > 64) {
      return NextResponse.json({ error: 'userKey required' }, { status: 400 });
    }

    // Ручной выбор профиля (без теста). Счёт 0/0 — маркер ручного выбора:
    // тест из 8 вопросов всегда даёт сумму 8, поэтому 0/0 однозначен.
    if (body.manual === true) {
      const manualType = String(body.profileType ?? '');
      if (manualType !== 'impulsive' && manualType !== 'hypercontrol') {
        return NextResponse.json({ error: 'invalid profileType' }, { status: 400 });
      }
      const [row] = await db
        .insert(profiles)
        .values({ userKey, profileType: manualType, impulsiveScore: 0, hypercontrolScore: 0 })
        .onConflictDoUpdate({
          target: profiles.userKey,
          set: { profileType: manualType, impulsiveScore: 0, hypercontrolScore: 0 },
        })
        .returning();
      return NextResponse.json({ profile: row });
    }

    const answers: ('I' | 'H')[] = Array.isArray(body.answers) ? body.answers : [];
    const impulsiveScore = answers.filter((a) => a === 'I').length;
    const hypercontrolScore = answers.filter((a) => a === 'H').length;
    // При равенстве — базовый импульсивный профиль (стандартная ДПТ как стартовая)
    const profileType: ProfileType =
      hypercontrolScore > impulsiveScore ? 'hypercontrol' : 'impulsive';

    const [row] = await db
      .insert(profiles)
      .values({ userKey, profileType, impulsiveScore, hypercontrolScore })
      .onConflictDoUpdate({
        target: profiles.userKey,
        set: { profileType, impulsiveScore, hypercontrolScore },
      })
      .returning();

    return NextResponse.json({ profile: row });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
