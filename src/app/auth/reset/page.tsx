"use client";

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthCard } from '@/components/AuthCard';
import { api, errorMessage } from '@/lib/client';
import { PasswordField } from '@/components/PasswordField';

function ResetForm() {
  const token = useSearchParams().get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError('The passwords don’t match.');
    setBusy(true);
    setError('');
    try {
      await api('/api/account/password/reset', { body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <>
        <p className="text-muted" role="status" style={{ fontSize: '0.875rem' }}>Your password was changed, and every device was signed out.</p>
        <a href="/auth/signin" className="btn btn-primary">Sign in</a>
      </>
    );
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <PasswordField id="pw" label="New password" autoComplete="new-password" meter value={password} onChange={setPassword} />
      <PasswordField id="pw2" label="Repeat it" autoComplete="new-password" value={confirm} onChange={setConfirm} />
      {error && <p className="inline-error" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary" disabled={busy || !token}>Save new password</button>
      {!token && <p className="inline-error">This link is missing its token. Request a new one.</p>}
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password">
      <Suspense fallback={null}><ResetForm /></Suspense>
    </AuthCard>
  );
}
