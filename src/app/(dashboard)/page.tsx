import { getDashboardMetrics, getExpirationChartData } from "@/app/actions/dashboard";
import { MetricCards } from "@/components/dashboard/MetricCards";
import { ExpirationChart } from "@/components/dashboard/ExpirationChart";

export default async function DashboardPage() {
  const [metrics, expirationData] = await Promise.all([
    getDashboardMetrics(),
    getExpirationChartData(),
  ]);

  const metricItems = [
    {
      label: "Total Contracts",
      value: metrics.totalContracts.toLocaleString(),
      description: "All statuses",
    },
    {
      label: "Executed",
      value: metrics.executedContracts.toLocaleString(),
      description: "Fully signed",
    },
    {
      label: "Expiring Soon",
      value: metrics.expiringSoon.toLocaleString(),
      description: "Within 30 days",
    },
    {
      label: "Signing Rate",
      value: `${metrics.signingCompletionRate}%`,
      description: "Signed vs sent",
    },
    {
      label: "Total Contract Value",
      value: `$${(metrics.totalContractValue / 1_000_000).toFixed(1)}M`,
      description: "Across all contracts",
    },
    {
      label: "Pending Approval",
      value: metrics.pendingApproval.toLocaleString(),
      description: "Awaiting review",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Contracts overview for your organization
        </p>
      </div>

      <MetricCards metrics={metricItems} />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold">Contracts Expiring (Next 6 Months)</h2>
          <ExpirationChart data={expirationData} />
        </div>

        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold">Quick Actions</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { href: "/contracts/new", label: "New Contract", icon: "📝" },
              { href: "/approvals", label: "My Approvals", icon: "✅" },
              { href: "/templates", label: "Templates", icon: "📋" },
              { href: "/audit", label: "Audit Log", icon: "🔍" },
            ].map((action) => (
              <a
                key={action.href}
                href={action.href}
                className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-3 text-sm font-medium transition-colors hover:bg-accent"
              >
                <span className="text-xl">{action.icon}</span>
                {action.label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
