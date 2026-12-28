// healthcheck.mjs: the web container's health check. Exits 0 when /healthz answers that the server is up, 1 otherwise;
// Docker records what it prints. The image has no curl, so it uses Bun's fetch.

// NOTE: `||`, not `??`: an `APP_PORT=` line in .env reaches the container as an empty string, which the entrypoint's
// ${APP_PORT:-3000} reads as unset and serves on 3000; `??` would keep it and ask http://127.0.0.1:/healthz, port 80.
const url = `http://127.0.0.1:${process.env.APP_PORT || "3000"}/healthz`;

try {
  // Under the 5-second timeout the compose files give the check, so a hung server fails it rather than timing out.
  const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
  const body = await response.json();
  if (!response.ok || body.status !== "ok") {
    console.error(`${url} answered ${response.status}: ${JSON.stringify(body)}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`${url} failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
