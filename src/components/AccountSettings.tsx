"use client";

import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { signIn, signOut } from 'next-auth/react';
import { Mail, KeyRound, LogOut, Check, Save } from 'lucide-react';
import type { DashboardData } from '@/types';
import { api, errorMessage } from '@/lib/client';
import { passwordProblem } from '@/lib/password';
import { PasswordField } from './PasswordField';

interface Security {
  name: string;
  verified: boolean;
  hasPassword: boolean;
  google: boolean;
  googleAvailable: boolean;
  emailDelivery: boolean;
  events: { action: string; ip: string | null; createdAt: string }[];
}

const EVENT_LABEL: Record<string, string> = {
  'account.create': 'Account created',
  'account.password_change': 'Password changed',
  'account.password_reset': 'Password reset by email',
  'account.signout_everywhere': 'Signed out everywhere',
  'account.email_change_requested': 'Email change requested',
  'account.email_changed': 'Email changed',
};

const row: React.CSSProperties = { display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' };

/** Name, email, password, sign-in methods, sessions and recent security events. */
export function AccountSettings({ user, onRefresh }: { user: DashboardData['user']; onRefresh: () => void }) {
  const [info, setInfo] = useState<Security | null>(null);
  const [name, setName] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [emailPw, setEmailPw] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    api<Security>('/api/account/security').then((d) => { setInfo(d); setName(d.name); }).catch((err) => toast.error(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(err), { duration: 8000 });
    } finally {
      setBusy('');
    }
  };

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    act('name', async () => {
      await api('/api/account', { method: 'PATCH', body: { name } });
      toast.success('Name saved.');
      load();
      onRefresh();
    });
  };

  const changePassword = (e: React.FormEvent) => {
    e.preventDefault();
    act('pw', async () => {
      await api('/api/account/password/change', { body: { current, next } });
      // Changing it ends every session; start a fresh one here with the new password.
      const res = await signIn('credentials', { email: user.email, password: next, redirect: false });
      if (res?.error) {
        await signOut({ callbackUrl: '/auth/signin' });
        return;
      }
      toast.success('Password saved. Your other devices were signed out.');
      setCurrent('');
      setNext('');
      load();
    });
  };

  const changeEmail = (e: React.FormEvent) => {
    e.preventDefault();
    act('email', async () => {
      const res = await api<{ message: string }>('/api/account/email', { body: { email: newEmail, password: emailPw } });
      toast.success(res.message, { duration: 9000 });
      setNewEmail('');
      setEmailPw('');
    });
  };

  const resend = () =>
    act('verify', async () => {
      const res = await api<{ message: string }>('/api/account/verify/resend', { method: 'POST', body: {} });
      toast.success(res.message);
    });

  const signOutEverywhere = () =>
    act('sessions', async () => {
      if (!window.confirm('Sign out on every device, including this one?')) return;
      await api('/api/account/sessions', { method: 'DELETE' });
      await signOut({ callbackUrl: '/auth/signin' });
    });

  return (
    <>
      <div style={{ fontSize: '0.85rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <Mail size={14} /> {user.email}
        {!info ? null : info.verified ? <span className="badge badge-success">Verified</span> : (
          <>
            <span className="badge badge-warning">Not verified</span>
            {!user.emailVerified && <button type="button" className="btn btn-ghost btn-sm" onClick={resend} disabled={busy === 'verify'}>Resend email</button>}
          </>
        )}
      </div>

      <form onSubmit={saveName} style={row}>
        <div className="form-group" style={{ flex: '0 1 280px' }}>
          <label className="form-label" htmlFor="acc-name">Your name</label>
          <input id="acc-name" className="input-field" autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-secondary" disabled={!info || !name.trim() || name.trim() === info.name || busy === 'name'}><Save size={14} /> Save name</button>
      </form>

      <h3 className="form-label" style={{ marginTop: '0.4rem' }}>Ways to sign in</h3>
      <ul className="member-list">
        <li><span>Email and password</span>{info && (info.hasPassword ? <span className="badge badge-success"><Check size={11} /> On</span> : <span className="badge badge-neutral">Not set</span>)}</li>
        {(info?.googleAvailable || info?.google) && (
          <li>
            <span>Google</span>
            {info.google ? <span className="badge badge-success"><Check size={11} /> Linked</span>
              : <button type="button" className="btn btn-ghost btn-sm" onClick={() => signIn('google', { callbackUrl: '/?tab=settings' })}>Link Google</button>}
          </li>
        )}
      </ul>

      <details>
        <summary style={{ cursor: 'pointer', fontSize: '0.82rem' }}>{info && !info.hasPassword ? 'Set a password' : 'Change password'}</summary>
        <form onSubmit={changePassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', maxWidth: 320, marginTop: '0.7rem' }}>
          {info?.hasPassword && <PasswordField id="pw-cur" label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} />}
          <PasswordField id="pw-new" label="New password" autoComplete="new-password" meter email={user.email || ''} value={next} onChange={setNext} />
          <button type="submit" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} disabled={!info || !!passwordProblem(next, user.email) || (info.hasPassword && !current) || busy === 'pw'}><KeyRound size={14} /> Save password</button>
          <p className="text-subtle" style={{ fontSize: '0.72rem' }}>Your other devices will be signed out.</p>
        </form>
      </details>

      {info?.hasPassword && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: '0.82rem' }}>Change email</summary>
          {info.emailDelivery ? (
            <form onSubmit={changeEmail} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', maxWidth: 320, marginTop: '0.7rem' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="acc-email">New email</label>
                <input id="acc-email" type="email" required autoComplete="email" className="input-field" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
              </div>
              <PasswordField id="acc-email-pw" label="Your password" autoComplete="current-password" value={emailPw} onChange={setEmailPw} />
              <button type="submit" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} disabled={!newEmail || !emailPw || busy === 'email'}><Mail size={14} /> Send confirmation</button>
            </form>
          ) : <p className="text-subtle" style={{ fontSize: '0.78rem', marginTop: '0.5rem' }}>This isn’t available yet, because confirmation emails can’t be sent.</p>}
        </details>
      )}

      {!!info?.events.length && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: '0.82rem' }}>Recent account activity</summary>
          <ul className="member-list" style={{ marginTop: '0.4rem' }}>
            {info.events.map((e, i) => (
              <li key={i}><span>{EVENT_LABEL[e.action] || e.action}</span><span className="text-subtle" style={{ fontSize: '0.72rem' }}>{new Date(e.createdAt).toLocaleString()}{e.ip && e.ip !== 'unknown' ? ` · ${e.ip}` : ''}</span></li>
            ))}
          </ul>
        </details>
      )}

      <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={signOutEverywhere} disabled={busy === 'sessions'}><LogOut size={13} /> Sign out everywhere</button>
    </>
  );
}
