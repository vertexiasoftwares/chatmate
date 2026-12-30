'use client';

import { useEffect, useState } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, UserCog } from 'lucide-react';

export default function AdminAccountPage() {
  const [loading, setLoading] = useState(true);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/account')
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setFullName(data.fullName ?? '');
        setEmail(data.email ?? '');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileSaving(true);
    try {
      const res = await fetch('/api/admin/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'profile', fullName, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProfileMsg({ type: 'err', text: data.error ?? 'Failed to update profile.' });
      } else {
        setProfileMsg({
          type: 'ok',
          text: data.emailChangePending
            ? 'Display name updated. Check your new email inbox to confirm the email address change.'
            : 'Admin profile updated successfully.',
        });
      }
    } catch {
      setProfileMsg({ type: 'err', text: 'Network error while saving profile.' });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'err', text: 'New password and confirmation do not match.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordMsg({ type: 'err', text: 'New password must be at least 8 characters.' });
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await fetch('/api/admin/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'password',
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPasswordMsg({ type: 'err', text: data.error ?? 'Failed to update password.' });
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordMsg({ type: 'ok', text: 'Admin password updated successfully.' });
      }
    } catch {
      setPasswordMsg({ type: 'err', text: 'Network error while updating password.' });
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18181B]">
          Admin Account &amp; Security
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Manage your Vertexia platform administrator display name, login email, and password.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED]" />
          Loading admin account details...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Profile & Login Email */}
          <Card className="border-zinc-200/80 bg-white shadow-sm">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#7C3AED]/10 text-[#7C3AED]">
                  <UserCog className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base text-[#18181B]">
                    Username &amp; Email
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-500">
                    Update your administrator display name or login email.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="space-y-4">
                {profileMsg && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      profileMsg.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {profileMsg.type === 'ok' && (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{profileMsg.text}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="admin-fullname" className="text-xs font-medium text-zinc-700">
                    Username / Display Name
                  </Label>
                  <Input
                    id="admin-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Vertexia Owner"
                    required
                    className="h-10 rounded-xl border-zinc-200 bg-[#F6F5F9] text-sm text-[#18181B] focus-visible:bg-white focus-visible:ring-[#7C3AED]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="admin-email" className="text-xs font-medium text-zinc-700">
                    Login Email
                  </Label>
                  <Input
                    id="admin-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="h-10 rounded-xl border-zinc-200 bg-[#F6F5F9] text-sm text-[#18181B] focus-visible:bg-white focus-visible:ring-[#7C3AED]"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Changing your email sends a verification link to the new address before switching.
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={profileSaving}
                  className="h-10 rounded-xl bg-[#7C3AED] px-5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                >
                  {profileSaving ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </span>
                  ) : (
                    'Save Profile'
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Password Change */}
          <Card className="border-zinc-200/80 bg-white shadow-sm">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#7C3AED]/10 text-[#7C3AED]">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base text-[#18181B]">
                      Change Password
                    </CardTitle>
                    <CardDescription className="text-xs text-zinc-500">
                      Requires your current password to set a new one.
                    </CardDescription>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#7C3AED] hover:bg-[#7C3AED]/10"
                >
                  {showPasswords ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      Hide
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Show
                    </>
                  )}
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUpdatePassword} className="space-y-4">
                {passwordMsg && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      passwordMsg.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {passwordMsg.type === 'ok' && (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{passwordMsg.text}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="current-password" className="text-xs font-medium text-zinc-700">
                    Current Password
                  </Label>
                  <Input
                    id="current-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    className="h-10 rounded-xl border-zinc-200 bg-[#F6F5F9] text-sm text-[#18181B] focus-visible:bg-white focus-visible:ring-[#7C3AED]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="new-password" className="text-xs font-medium text-zinc-700">
                    New Password
                  </Label>
                  <Input
                    id="new-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={8}
                    className="h-10 rounded-xl border-zinc-200 bg-[#F6F5F9] text-sm text-[#18181B] focus-visible:bg-white focus-visible:ring-[#7C3AED]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirm-new-password" className="text-xs font-medium text-zinc-700">
                    Confirm New Password
                  </Label>
                  <Input
                    id="confirm-new-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    minLength={8}
                    className="h-10 rounded-xl border-zinc-200 bg-[#F6F5F9] text-sm text-[#18181B] focus-visible:bg-white focus-visible:ring-[#7C3AED]"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={passwordSaving}
                  className="h-10 rounded-xl bg-[#7C3AED] px-5 text-sm font-semibold text-white hover:bg-[#6D28D9]"
                >
                  {passwordSaving ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Updating...
                    </span>
                  ) : (
                    'Update Password'
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
