import { requireUser, ensureWorkspace } from "@/lib/auth/session";
import { Sidebar } from "@/components/sidebar";
import { SignOutButton } from "@/components/sign-out";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  await ensureWorkspace(user);
  return (
    <div className="mx-auto grid min-h-dvh max-w-[1500px] md:grid-cols-[250px_1fr]">
      <aside className="border-b border-line md:sticky md:top-0 md:h-dvh md:border-b-0 md:border-r">
        <div className="hidden items-center gap-2.5 px-6 pb-2 pt-6 md:flex">
          <div className="size-8 rounded-lg bg-gradient-to-br from-accent to-accent-2" aria-hidden />
          <div className="leading-tight">
            <p className="text-sm font-semibold">Marketing Manager</p>
            <p className="text-[11px] text-muted">Autonomous AI department</p>
          </div>
        </div>
        <Sidebar />
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-end gap-3 border-b border-line px-6 py-3">
          <span className="truncate text-xs text-muted">{user.email}</span>
          <SignOutButton />
        </div>
        <main className="px-5 py-8 md:px-10">{children}</main>
      </div>
    </div>
  );
}
