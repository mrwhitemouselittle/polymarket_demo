import { prisma } from "@/lib/db";
import { reconcileUser } from "@/lib/market-service";

export const dynamic = "force-dynamic";

async function loadDashboard() {
  try {
    const [users, bets, ledgers] = await Promise.all([
      prisma.user.findMany({ orderBy: { id: "asc" } }),
      prisma.bet.findMany({
        orderBy: { id: "desc" },
        take: 8,
        include: { user: true },
      }),
      prisma.ledgerEntry.findMany({
        orderBy: { id: "desc" },
        take: 10,
        include: { user: true, bet: true },
      }),
    ]);

    const reports = await Promise.all(
      users.map((user) => reconcileUser(user.id)),
    );

    return { users, bets, ledgers, reports, error: null };
  } catch (error) {
    return {
      users: [],
      bets: [],
      ledgers: [],
      reports: [],
      error:
        error instanceof Error
          ? error.message
          : "Unable to load dashboard data",
    };
  }
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PLACED: "border-amber-300 bg-amber-50 text-amber-800",
    SETTLED: "border-emerald-300 bg-emerald-50 text-emerald-800",
    CANCELLED: "border-zinc-300 bg-zinc-100 text-zinc-700",
  };

  return (
    <span
      className={`inline-flex h-6 items-center rounded-md border px-2 text-xs font-medium ${styles[status] ?? styles.CANCELLED}`}
    >
      {status}
    </span>
  );
}

export default async function Home() {
  const dashboard = await loadDashboard();

  return (
    <main className="min-h-screen bg-[#f7f7f4] text-zinc-950">
      <section className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-5 py-6 sm:px-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-medium text-emerald-700">
                Forecasting Backend
              </p>
              <h1 className="text-3xl font-semibold tracking-normal">
                Prediction market ledger console
              </h1>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-4 py-2">
                <p className="text-zinc-500">Users</p>
                <p className="font-semibold">{dashboard.users.length}</p>
              </div>
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-4 py-2">
                <p className="text-zinc-500">Bets</p>
                <p className="font-semibold">{dashboard.bets.length}</p>
              </div>
              <div className="rounded-md border border-zinc-200 bg-zinc-50 px-4 py-2">
                <p className="text-zinc-500">Ledgers</p>
                <p className="font-semibold">{dashboard.ledgers.length}</p>
              </div>
            </div>
          </div>

          {dashboard.error ? (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {dashboard.error}
            </div>
          ) : null}
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-7xl gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Users</h2>
              <span className="text-sm text-zinc-500">Seeded accounts</span>
            </div>
            <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Username</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dashboard.users.map((user) => (
                    <tr key={user.id}>
                      <td className="px-4 py-3 text-zinc-500">{user.id}</td>
                      <td className="px-4 py-3 font-medium">
                        {user.username}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {user.balance}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Reconciliation</h2>
              <span className="text-sm text-zinc-500">Balance check</span>
            </div>
            <div className="space-y-2">
              {dashboard.reports.map((report) => (
                <div
                  key={report.userId}
                  className="rounded-md border border-zinc-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-medium">User #{report.userId}</p>
                    <span
                      className={`rounded-md border px-2 py-1 text-xs font-medium ${
                        report.isConsistent
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-red-300 bg-red-50 text-red-800"
                      }`}
                    >
                      {report.isConsistent ? "CONSISTENT" : "ANOMALY"}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-zinc-500">Recorded</p>
                      <p className="font-semibold">
                        {report.recordedBalance}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">Ledger sum</p>
                      <p className="font-semibold">
                        {report.computedBalance}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Recent Bets</h2>
              <span className="text-sm text-zinc-500">State machine</span>
            </div>
            <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Bet</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Game</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dashboard.bets.length === 0 ? (
                    <tr>
                      <td className="px-4 py-8 text-center text-zinc-500" colSpan={5}>
                        No bets yet
                      </td>
                    </tr>
                  ) : (
                    dashboard.bets.map((bet) => (
                      <tr key={bet.id}>
                        <td className="px-4 py-3 text-zinc-500">#{bet.id}</td>
                        <td className="px-4 py-3">{bet.user.username}</td>
                        <td className="px-4 py-3 font-medium">{bet.gameId}</td>
                        <td className="px-4 py-3 text-right">{bet.amount}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={bet.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Ledger</h2>
              <span className="text-sm text-zinc-500">Append only</span>
            </div>
            <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs uppercase text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">ID</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dashboard.ledgers.map((ledger) => (
                    <tr key={ledger.id}>
                      <td className="px-4 py-3 text-zinc-500">
                        #{ledger.id}
                      </td>
                      <td className="px-4 py-3 font-medium">{ledger.type}</td>
                      <td className="px-4 py-3">{ledger.user.username}</td>
                      <td
                        className={`px-4 py-3 text-right font-semibold ${
                          ledger.amount >= 0
                            ? "text-emerald-700"
                            : "text-red-700"
                        }`}
                      >
                        {ledger.amount}
                      </td>
                      <td className="px-4 py-3 text-zinc-500">
                        {formatDate(ledger.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
