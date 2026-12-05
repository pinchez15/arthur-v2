import { notFound } from "next/navigation";
import { ClerkProvider } from "@clerk/nextjs";
import { SignOutNow } from "./sign-out-now";

export const dynamic = "force-dynamic";

// Ends the Clerk session, then returns to the projects page. Clerk loads only here and on sign-in.
export default function SignOutPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) notFound();
  return (
    <ClerkProvider>
      <main className="grid min-h-dvh place-items-center bg-canvas-soft px-6">
        <p className="text-body-sm text-body" role="status">
          Signing you out…
        </p>
        <SignOutNow />
      </main>
    </ClerkProvider>
  );
}
