import { describe, expect, it } from 'vitest';
import { passwordProblem, passwordStrength } from '@/lib/password';
import { safeRedirectPath } from '@/lib/safeRedirect';

describe('password rules', () => {
  it.each([
    ['short', 'at least 10'],
    ['password123!', 'easy to guess'],
    ['Cricket2026!', 'easy to guess'],
    ['1234567890', 'easy to guess'],
    ['aaaaaaaaaaaa', 'varied'],
    ['priya.sharma-99', 'email address'],
    ['x9'.repeat(5) + 'qwzk'.repeat(20), 'too long'],
    ['ಪಾಸ್ವರ್ಡ್'.repeat(4), 'too long'], // under 72 letters, over bcrypt's 72 bytes
  ])('refuses %s', (pw, why) => {
    expect(passwordProblem(pw, 'priya.sharma@example.com')).toContain(why);
  });
  it('accepts ordinary good passwords, and rates longer ones higher', () => {
    expect(passwordProblem('mango river lamp', 'priya@example.com')).toBeNull();
    expect(passwordStrength('mango-river')).toBeLessThan(passwordStrength('Mango-river-lamp-7'));
  });
});

describe('redirect after sign-in', () => {
  const origin = 'https://viralis.example';
  it.each(['javascript:alert(1)', 'https://evil.example/', '//evil.example', '/\\evil.example', 'data:text/html,x', 'https://viralis.example.evil.com/', 'https://viralis.example//evil.example'])('never leaves the site: %s', (t) => {
    expect(safeRedirectPath(t, origin)).toBe('/');
  });
  it('keeps same-site destinations', () => {
    expect(safeRedirectPath('/invite?token=a%2Fb', origin)).toBe('/invite?token=a%2Fb');
    expect(safeRedirectPath('https://viralis.example/?tab=review', origin)).toBe('/?tab=review');
  });
});
