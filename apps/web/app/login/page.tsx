import { GOOGLE_SIGN_IN_URL, signInErrorMessage } from "../../lib/session-api";

type LoginPageProps = { searchParams: Promise<{ error?: string | string[] }> };

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { error } = await searchParams;
  const message = signInErrorMessage(typeof error === "string" ? error : null);
  return (
    <main style={{ maxWidth: 420, margin: "96px auto", padding: "0 16px", fontFamily: "system-ui" }}>
      <h1>Masuk ke WhatsApp Gateway</h1>
      <p>Gunakan akun Google yang sudah diundang oleh administrator.</p>
      {message && <p role="alert" style={{ color: "#b00020" }}>{message}</p>}
      {/* A plain link: the API answers with a redirect to Google. */}
      <a href={GOOGLE_SIGN_IN_URL} style={{ display: "inline-block", padding: "10px 16px", border: "1px solid #747775", borderRadius: 4, color: "#1f1f1f", textDecoration: "none" }}>
        Masuk dengan Google
      </a>
    </main>
  );
}
