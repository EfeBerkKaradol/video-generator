export const instant = false;

export default async function Giris({ searchParams }: PageProps<"/giris">) {
  const { hata } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <form method="post" action="/api/giris" className="w-full max-w-xs space-y-4">
        <h1 className="text-xl font-semibold">Reels Stüdyo</h1>
        <label className="block space-y-1.5">
          <span className="text-sm text-muted">Şifre</span>
          <input
            name="password"
            type="password"
            autoFocus
            required
            className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 outline-none focus:border-accent"
          />
        </label>
        {hata && <p className="text-sm text-red-400">Şifre yanlış.</p>}
        <button className="w-full rounded-lg bg-accent px-4 py-2.5 font-medium text-black">Giriş</button>
      </form>
    </main>
  );
}
