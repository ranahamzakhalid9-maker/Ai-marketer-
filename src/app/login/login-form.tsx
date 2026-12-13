"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  type UserCredential,
} from "firebase/auth";
import { clientAuth, firebaseConfigured } from "@/lib/firebase/client";
import { buttonClass } from "@/components/ui";

export function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function finish(cred: UserCredential) {
    const idToken = await cred.user.getIdToken(true);
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string; missing?: string[] };
      throw new Error(j.missing?.length ? `${j.error}` : (j.error ?? "Sign-in failed"));
    }
    router.replace("/");
    router.refresh();
  }

  async function run(fn: () => Promise<UserCredential>) {
    setBusy(true);
    setError(null);
    try {
      await finish(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message.replace("Firebase: ", "") : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  if (!firebaseConfigured) {
    return (
      <div role="alert" className="rounded-2xl border border-warn/30 bg-warn/10 p-4 text-sm text-warn">
        Firebase is not configured. Set the <code>NEXT_PUBLIC_FIREBASE_*</code> variables (see <code>.env.example</code>) and restart.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const auth = clientAuth();
          void run(() => (mode === "in" ? signInWithEmailAndPassword(auth, email, password) : createUserWithEmailAndPassword(auth, email, password)));
        }}
      >
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Email</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none transition focus:border-accent"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Password</span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none transition focus:border-accent"
          />
        </label>
        <button disabled={busy} className={buttonClass("primary") + " w-full"}>
          {busy ? "Please wait…" : mode === "in" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => signInWithPopup(clientAuth(), new GoogleAuthProvider()))}
        className={buttonClass("ghost") + " w-full"}
      >
        Continue with Google
      </button>
      {error && (
        <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">
          {error}
        </p>
      )}
      <p className="text-center text-sm text-muted">
        {mode === "in" ? "New here?" : "Already have an account?"}{" "}
        <button type="button" className="text-accent underline-offset-4 hover:underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "Create an account" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
