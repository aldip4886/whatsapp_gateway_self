import { GOOGLE_SIGN_IN_URL, signInErrorMessage } from "../../lib/session-api";

type LoginPageProps = { searchParams: Promise<{ error?: string | string[] }> };

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { error } = await searchParams;
  const message = signInErrorMessage(typeof error === "string" ? error : null);
  return (
    <main className="login-page">
      <div className="login-card">
        <span className="brand-mark" aria-hidden="true">W</span>
        <h1>Masuk ke WhatsApp Gateway</h1>
        <p>Layanan pesan WhatsApp resmi untuk peserta pelatihan. Gunakan akun Google yang sudah diundang oleh administrator.</p>
        {message && <p role="alert">{message}</p>}
        {/* A plain link: the API answers with a redirect to Google. */}
        <a className="button google" href={GOOGLE_SIGN_IN_URL}>Masuk dengan Google</a>
      </div>
    </main>
  );
}
