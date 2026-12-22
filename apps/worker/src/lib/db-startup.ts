/**
 * Neon may be idle when a scheduled worker starts. Keep the existing URL
 * (including credentials, SSL mode and pooler parameters), but allow more
 * time to open its connection. Never change non-Neon databases.
 */
export function withNeonConnectTimeout(value: string): string {
  try {
    const url = new URL(value);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname.endsWith(".neon.tech")
    ) return value;
    const configured = url.searchParams.get("connect_timeout");
    const timeout = configured === null ? 5 : Number(configured);
    // 0 explicitly disables the timeout. Preserve longer/custom settings.
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout >= 15) return value;
    url.searchParams.set("connect_timeout", "15");
    return url.toString();
  } catch {
    // Let Prisma report invalid URLs normally.
    return value;
  }
}

function isTransientConnectionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, errorCode, message } = error as {
    code?: string;
    errorCode?: string;
    message?: string;
  };
  const knownCode = code ?? errorCode;
  if (knownCode) return ["P1001", "P1002", "P1017", "P2024"].includes(knownCode);
  // PrismaClientInitializationError may have an undefined errorCode.
  return /can't reach database server|connection (?:timed out|timeout)|server has closed the connection/i.test(
    message ?? ""
  );
}

const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000] as const;

/**
 * Retry a read-only SELECT 1 before any write or AI request. Reinitialize
 * Prisma between attempts. Do not retry arbitrary writes or auth failures.
 */
export async function waitForDatabase(
  probe: () => PromiseLike<unknown>,
  disconnect: () => PromiseLike<unknown>,
  sleep: (ms: number) => PromiseLike<unknown> = (ms) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  warn: (message: string) => void = console.warn
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await probe();
      return;
    } catch (error) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !isTransientConnectionError(error)) throw error;
      // Do not log the URL or raw error, which may contain connection details.
      warn(`DB startup: connection unavailable; retrying in ${delay / 1000}s (${attempt + 1}/${RETRY_DELAYS_MS.length})`);
      try {
        await disconnect();
      } catch {
        // A failed connection may not have an engine to disconnect.
      }
      await sleep(delay);
    }
  }
}
