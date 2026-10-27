import { syncRecentUpTransactions, syncUpBalances } from "@/lib/budget/service";
import { upEnabled } from "@/lib/up";

// A first run imports a year of transactions
export const maxDuration = 120;

// Daily cron: record each linked bucket's Up balance and pick up new transactions
export async function GET(request: Request) {
  // Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!upEnabled()) {
    return Response.json({ success: true, skipped: "UP_API_TOKEN not set" });
  }

  try {
    const balances = await syncUpBalances();
    const { transactions } = await syncRecentUpTransactions();
    return Response.json({ success: true, ...balances, transactions });
  } catch (error) {
    console.error("Up sync failed", error);
    return Response.json({ error: "Up sync failed" }, { status: 502 });
  }
}
