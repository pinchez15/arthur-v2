import { notFound } from "next/navigation";
import { ClerkProvider, SignIn } from "@clerk/nextjs";
import { Wordmark } from "@/components/brand/wordmark";
import { clerkLocalization } from "@/lib/client/clerk-localization";

export const dynamic = "force-dynamic";

// Clerk loads only on this page, so local mode stays offline-capable.
export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) notFound();
  return (
    <ClerkProvider localization={clerkLocalization}>
      <main className="grid min-h-dvh place-items-center bg-canvas-soft px-6 py-16">
        <div className="grid justify-items-center gap-8">
          <Wordmark />
          <SignIn
            withSignUp
            appearance={{
              variables: { colorPrimary: "#171717", borderRadius: "6px", fontFamily: "var(--font-geist-sans)" },
            }}
          />
          <p className="max-w-[360px] text-center text-body-sm text-body">An account is only needed for server projects. Local projects work without one.</p>
        </div>
      </main>
    </ClerkProvider>
  );
}
