import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/admin/auth';
import { toErrorResponse } from '@/lib/auth/account';

export async function GET() {
  try {
    const { userId, email, adminDb } = await requirePlatformAdmin();
    const { data: userData } = await adminDb.auth.admin.getUserById(userId);
    const metaName =
      typeof userData?.user?.user_metadata?.full_name === 'string'
        ? userData.user.user_metadata.full_name
        : '';

    const { data: profile } = await adminDb
      .from('profiles')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle();

    return NextResponse.json({
      userId,
      email: userData?.user?.email ?? email ?? '',
      fullName: metaName || profile?.full_name || '',
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { userId, email, userSupabase, adminDb } = await requirePlatformAdmin();
    const body = await req.json();
    const action = body?.action;

    if (action === 'profile') {
      const fullName = String(body?.fullName ?? '').trim();
      const nextEmail = String(body?.email ?? '').trim().toLowerCase();

      if (!fullName || fullName.length > 120) {
        return NextResponse.json(
          { error: 'Please enter a valid display name (1–120 characters).' },
          { status: 400 }
        );
      }

      if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        return NextResponse.json(
          { error: 'Please enter a valid email address.' },
          { status: 400 }
        );
      }

      const { data: currentUserData } = await adminDb.auth.admin.getUserById(userId);
      const existingMeta = currentUserData?.user?.user_metadata ?? {};

      const { error: metaErr } = await adminDb.auth.admin.updateUserById(userId, {
        user_metadata: { ...existingMeta, full_name: fullName },
      });
      if (metaErr) {
        return NextResponse.json({ error: metaErr.message }, { status: 400 });
      }

      await adminDb
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', userId);

      let emailChangePending = false;
      const currentEmail = (email ?? '').trim().toLowerCase();
      if (nextEmail && nextEmail !== currentEmail) {
        const { error: emailErr } = await userSupabase.auth.updateUser({
          email: nextEmail,
        });
        if (emailErr) {
          return NextResponse.json({ error: emailErr.message }, { status: 400 });
        }
        emailChangePending = true;
      }

      return NextResponse.json({
        ok: true,
        fullName,
        emailChangePending,
      });
    }

    if (action === 'password') {
      const currentPassword = String(body?.currentPassword ?? '');
      const newPassword = String(body?.newPassword ?? '');
      const confirmPassword = String(body?.confirmPassword ?? '');

      if (!currentPassword) {
        return NextResponse.json(
          { error: 'Current password is required.' },
          { status: 400 }
        );
      }
      if (newPassword.length < 8) {
        return NextResponse.json(
          { error: 'New password must be at least 8 characters.' },
          { status: 400 }
        );
      }
      if (newPassword !== confirmPassword) {
        return NextResponse.json(
          { error: 'New password and confirmation do not match.' },
          { status: 400 }
        );
      }
      if (!email) {
        return NextResponse.json(
          { error: 'Admin email is unavailable for password verification.' },
          { status: 400 }
        );
      }

      const { error: verifyErr } = await userSupabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (verifyErr) {
        return NextResponse.json(
          { error: 'Current password is incorrect.' },
          { status: 400 }
        );
      }

      const { error: updateErr } = await adminDb.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (updateErr) {
        return NextResponse.json({ error: updateErr.message }, { status: 400 });
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
