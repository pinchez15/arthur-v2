import { notFound } from "next/navigation";
import { authProvider } from "@/lib/server/auth";
import { DevSignIn } from "./dev-sign-in";

export const dynamic = "force-dynamic";

export default function Page() {
  if (authProvider() !== "dev") notFound();
  return <DevSignIn />;
}
