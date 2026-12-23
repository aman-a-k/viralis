import { Suspense } from "react";
import { devLoginAvailable, googleLoginAvailable } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getWorkspaceContext } from "@/lib/workspace";
import { appUrl } from "@/lib/email";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { isSignupOpen } from "@/lib/signupPolicy";
import { SignInForm } from "./SignInForm";

export const metadata = {
  title: "Sign in — Viralis",
};

export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {
  // Already signed in: go where they were heading. A stale or revoked session isn't.
  const { callbackUrl } = await searchParams;
  if (await getWorkspaceContext().catch(() => null)) redirect(safeRedirectPath(typeof callbackUrl === "string" ? callbackUrl : null, appUrl()));
  const signupOpen = await isSignupOpen().catch(() => false);
  return (
    <Suspense fallback={null}>
      <SignInForm
        devLoginAvailable={devLoginAvailable}
        googleLoginAvailable={googleLoginAvailable}
        signupOpen={signupOpen}
      />
    </Suspense>
  );
}
