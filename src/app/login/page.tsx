import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getSessionUser()) redirect("/");
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 size-11 rounded-xl bg-gradient-to-br from-accent to-accent-2" aria-hidden />
          <h1 className="text-2xl font-semibold tracking-tight">AI Marketing Manager</h1>
          <p className="mt-1 text-sm text-muted">Sign in to your marketing department.</p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
