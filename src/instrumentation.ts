export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { ensureSchema } = await import("./lib/store");
  const { startMonitor } = await import("./lib/monitor");
  const { startScheduler } = await import("./lib/scheduler");
  const { startCdnMon } = await import("./lib/netmon");
  const { startProtoMon } = await import("./lib/protomon");
  const { startCleanMon } = await import("./lib/cleanmon");
  const { startTgBot } = await import("./lib/tgbot");
  const { startReporter } = await import("./lib/bridgereport");
  try {
    await ensureSchema();
    try {
      const { finalizeUpdateOnBoot } = await import("./lib/updater");
      await finalizeUpdateOnBoot();
    } catch {
      /* update bookkeeping never blocks boot */
    }
    startMonitor();
    startScheduler();
    startCdnMon();
    startProtoMon();
    startCleanMon();
    startTgBot();
    startReporter();
  } catch (e) {
    console.error("[winnet] bootstrap failed", e);
  }
}
