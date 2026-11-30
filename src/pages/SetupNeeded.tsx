export function SetupNeeded() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <h1>Almost there</h1>
        <p className="muted">
          This build has no Supabase settings. Copy <code>.env.example</code> to <code>.env</code>, fill in your project URL and
          anon key, and restart the dev server. See the README for details.
        </p>
      </div>
    </main>
  )
}
