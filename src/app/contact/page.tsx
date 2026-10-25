import { LegalPage, BUSINESS } from '@/components/LegalPage';
import { supportEmail } from '@/lib/email';

export const metadata = { title: 'Contact — Viralis' };

export default function ContactPage() {
  const email = supportEmail();
  return (
    <LegalPage title="Contact & support">
      <p>We’re a small team and answer every message, usually within one working day.</p>
      <ul>
        {email ? <li>Email: <a href={`mailto:${email}`}>{email}</a></li> : <li>Email: our support address is being set up — please check back shortly.</li>}
        <li>Address: {BUSINESS.operator}, {BUSINESS.city}</li>
      </ul>
      <p>For a problem with a clip or project, include the project name and roughly when it happened so we can find it quickly.</p>
    </LegalPage>
  );
}
