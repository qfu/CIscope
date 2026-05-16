export default function Landing() {
  return (
    <main style={{ maxWidth: 680, margin: "4rem auto", fontFamily: "system-ui" }}>
      <h1>Your GitHub Actions bill is bigger than it should be.</h1>
      <p>
        CIscope shows the exact dollars you waste on flaky retries, superseded
        runs, and red builds — with copy-pasteable fixes. Read-only install,
        2 minutes, no code access.
      </p>
      <p><strong>If it doesn&apos;t find more waste than it costs, don&apos;t pay.</strong></p>
      <a
        href="/dashboard"
        style={{
          display: "inline-block", padding: "0.8rem 1.4rem",
          background: "#111", color: "#fff", borderRadius: 8,
          textDecoration: "none",
        }}
      >
        See your CI waste
      </a>
    </main>
  );
}
