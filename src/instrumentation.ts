/** Runs once when the server starts: the background scheduler and the Telegram bot (Node only). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./server/scheduler");
    startScheduler();
    const { startTelegram } = await import("./server/telegram");
    void startTelegram();
  }
}
