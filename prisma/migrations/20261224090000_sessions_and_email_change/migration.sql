-- Bumped to sign a user out of every device (password change/reset, "sign out everywhere").
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- What a token applies to, e.g. the new address for an email change.
ALTER TABLE "AuthToken" ADD COLUMN "data" TEXT;
