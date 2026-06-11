interface Metric {
  label: string;
  value: string | number;
  description?: string;
  trend?: { value: number; positive: boolean };
}

interface MetricCardsProps {
  metrics: Metric[];
}

export function MetricCards({ metrics }: MetricCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {metrics.map((metric) => (
        <div
          key={metric.label}
          className="rounded-xl border bg-card p-4 shadow-sm"
        >
          <p className="text-xs font-medium text-muted-foreground">
            {metric.label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight">
            {metric.value}
          </p>
          {metric.description && (
            <p className="mt-1 text-xs text-muted-foreground">
              {metric.description}
            </p>
          )}
          {metric.trend && (
            <p
              className={`mt-1 text-xs font-medium ${
                metric.trend.positive ? "text-green-600" : "text-red-600"
              }`}
            >
              {metric.trend.positive ? "▲" : "▼"} {Math.abs(metric.trend.value)}%
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
