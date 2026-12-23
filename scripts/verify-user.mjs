// Marks an account's email as verified, for the operator's own account when
// email delivery isn't set up yet. Platform admin needs both a verified
// address and a place in ADMIN_EMAILS.
//
//   node --env-file=.env.local scripts/verify-user.mjs you@example.com
import { PrismaClient } from '@prisma/client';

const email = (process.argv[2] || '').toLowerCase().trim();
if (!email.includes('@')) {
  console.error('Usage: node --env-file=<env file> scripts/verify-user.mjs <email>');
  process.exit(1);
}
const prisma = new PrismaClient();
try {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No account for ${email} in the database at ${new URL(process.env.DATABASE_URL).host}. Register on the site first.`);
    process.exitCode = 1;
  } else {
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: user.emailVerified ?? new Date() } });
    const admins = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map((e) => e.trim());
    console.log(`${email} is verified (database: ${new URL(process.env.DATABASE_URL).host}).`);
    console.log(admins.includes(email) ? 'It is in ADMIN_EMAILS, so it has the Admin view.' : 'Add it to ADMIN_EMAILS on the server to give it the Admin view.');
  }
} finally {
  await prisma.$disconnect();
}
