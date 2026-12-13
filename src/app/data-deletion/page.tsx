export const metadata = { title: "Data deletion" };

export default async function DataDeletion({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return (
    <main className="mx-auto max-w-lg px-6 py-20">
      <h1 className="text-2xl font-semibold">Data deletion request</h1>
      <p className="mt-3 text-sm text-muted">
        Your Instagram connection and the access token stored for it have been removed. Other data derived from the account is purged as
        the matching modules are enabled.
      </p>
      {code && (
        <p className="mt-4 text-sm">
          Confirmation code: <code className="rounded bg-white/5 px-1.5 py-0.5">{code}</code>
        </p>
      )}
    </main>
  );
}
