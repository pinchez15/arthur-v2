import { notFound } from "next/navigation";
import { ClerkProvider, SignIn } from "@clerk/nextjs";
import { Wordmark } from "@/components/brand/wordmark";

export const dynamic = "force-dynamic";

// Clerk loads only on this page, so local mode stays offline-capable.
export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) notFound();
  return (
    <ClerkProvider>
      <main className="grid min-h-dvh place-items-center bg-canvas-soft px-6 py-16">
        <div className="grid justify-items-center gap-8">
          <Wordmark />
          <SignIn appearance={{ variables: { colorPrimary: "#171717", borderRadius: "6px", fontFamily: "var(--font-geist-sans)" } }} />
          <p className="max-w-[360px] text-center text-body-sm text-body">An account is only needed for server projects. Local projects work without one.</p>
        </div>
      </main>
    </ClerkProvider>
  );
}
