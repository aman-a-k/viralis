import nodemailer from 'nodemailer';

/**
 * Transactional email, through either:
 *   - any mailbox over SMTP (SMTP_HOST, SMTP_USER, SMTP_PASS) — e.g. Gmail
 *     with an app password; needs no domain of your own, or
 *   - Resend (RESEND_API_KEY + EMAIL_FROM on a domain verified there).
 * SMTP is used when both are set.
 *
 * Without a key, development logs the message (so links can be clicked from
 * the terminal) and production refuses, so a missing setup can't silently
 * swallow password-reset emails.
 */
export function emailConfigured(): boolean {
  return smtpConfigured() || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

/** Who emails come from; over SMTP the mailbox itself is the default. */
const sender = () => process.env.EMAIL_FROM || `Viralis <${process.env.SMTP_USER}>`;

export function appUrl(): string {
  return (process.env.APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
}

/** The monitored support address (SUPPORT_EMAIL, else the sending address), or null when neither is set. */
export function supportEmail(): string | null {
  return process.env.SUPPORT_EMAIL?.trim() || process.env.EMAIL_FROM?.replace(/^.*<|>.*$/g, '').trim() || (smtpConfigured() ? process.env.SMTP_USER! : null);
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function layout(heading: string, body: string, cta?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="100%" style="max-width:520px;background:#fff;border-radius:12px;padding:32px" cellpadding="0" cellspacing="0"><tr><td>
<p style="font-weight:700;font-size:15px;margin:0 0 24px">Viralis</p>
<h1 style="font-size:20px;margin:0 0 12px">${escape(heading)}</h1>
<div style="font-size:15px;line-height:1.55;color:#333">${body}</div>
${cta ? `<p style="margin:28px 0"><a href="${escape(cta.url)}" style="background:#111;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">${escape(cta.label)}</a></p>
<p style="font-size:12px;color:#777;word-break:break-all">Or paste this link into your browser: ${escape(cta.url)}</p>` : ''}
<p style="font-size:12px;color:#777;margin-top:28px">Questions? Reply to this email${supportEmail() ? ` or write to ${escape(supportEmail()!)}` : ''}.</p>
</td></tr></table></td></tr></table></body></html>`;
}

export async function sendEmail(to: string, subject: string, heading: string, bodyHtml: string, cta?: { label: string; url: string }) {
  if (!emailConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Email delivery is not configured (SMTP_* or RESEND_API_KEY / EMAIL_FROM).');
    }
    console.log(`\n[email:dev] To: ${to}\nSubject: ${subject}\n${cta ? `${cta.label}: ${cta.url}\n` : ''}`);
    return;
  }
  if (smtpConfigured()) {
    const port = Number(process.env.SMTP_PORT) || 465;
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transport.sendMail({ from: sender(), to, subject, html: layout(heading, bodyHtml, cta), ...(supportEmail() ? { replyTo: supportEmail()! } : {}) });
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: sender(),
      to: [to],
      subject,
      html: layout(heading, bodyHtml, cta),
      ...(supportEmail() ? { reply_to: supportEmail() } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Email send failed (HTTP ${res.status}) ${detail.slice(0, 200)}`);
  }
}

export { escape as escapeHtml };
