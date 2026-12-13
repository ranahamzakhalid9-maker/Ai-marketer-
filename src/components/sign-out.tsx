"use client";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { LogOut } from "lucide-react";
import { clientAuth } from "@/lib/firebase/client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await fetch("/api/auth/session", { method: "DELETE" });
        try {
          await signOut(clientAuth());
        } catch {
          /* client SDK may be unconfigured; the server cookie is already cleared */
        }
        router.replace("/login");
        router.refresh();
      }}
      className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-muted transition hover:bg-white/5 hover:text-text"
    >
      <LogOut className="size-3.5" aria-hidden /> Sign out
    </button>
  );
}
