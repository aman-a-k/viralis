"use client";

import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { passwordProblem, passwordStrength } from '@/lib/password';

const LABELS = ['', 'Weak', 'Okay', 'Good', 'Strong'];
const COLORS = ['', 'var(--red)', 'var(--amber)', 'var(--green)', 'var(--green)'];

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  /** Shows the strength bar and what's wrong, for choosing a new password. */
  meter?: boolean;
  email?: string;
  required?: boolean;
}

export function PasswordField({ id, label, value, onChange, autoComplete, meter, email, required = true }: Props) {
  const [visible, setVisible] = useState(false);
  const strength = meter ? passwordStrength(value, email) : 0;
  const problem = meter && value ? passwordProblem(value, email) : null;
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>{label}</label>
      <div style={{ position: 'relative' }}>
        <input
          id={id} type={visible ? 'text' : 'password'} required={required} autoComplete={autoComplete} className="input-field"
          style={{ paddingRight: '2.4rem' }} value={value} onChange={(e) => onChange(e.target.value)}
          aria-describedby={meter ? `${id}-hint` : undefined}
        />
        <button type="button" className="icon-btn" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}
          style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 30, height: 30 }}>
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {meter && (
        <>
          <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {[1, 2, 3, 4].map((i) => <span key={i} style={{ height: 3, borderRadius: 2, background: strength >= i ? COLORS[strength] : 'var(--surface-3)', transition: 'background 0.2s' }} />)}
          </div>
          <span id={`${id}-hint`} className="text-subtle" style={{ fontSize: '0.72rem' }} aria-live="polite">
            {problem || (value ? `${LABELS[strength]} password` : 'At least 10 characters. A few unrelated words work well.')}
          </span>
        </>
      )}
    </div>
  );
}
