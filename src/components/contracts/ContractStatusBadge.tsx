import type { ContractStatus } from "@prisma/client";
import { cn } from "@/lib/utils";

const STATUS_CONFIG: Record<
  ContractStatus,
  { label: string; className: string }
> = {
  DRAFT:               { label: "Draft",              className: "bg-gray-100 text-gray-700" },
  IN_REVIEW:           { label: "In Review",          className: "bg-blue-100 text-blue-700" },
  PENDING_APPROVAL:    { label: "Pending Approval",   className: "bg-yellow-100 text-yellow-700" },
  PENDING_SIGNATURE:   { label: "Pending Signature",  className: "bg-orange-100 text-orange-700" },
  EXECUTED:            { label: "Executed",           className: "bg-green-100 text-green-700" },
  EXPIRED:             { label: "Expired",            className: "bg-red-100 text-red-700" },
  TERMINATED:          { label: "Terminated",         className: "bg-red-200 text-red-800" },
  ARCHIVED:            { label: "Archived",           className: "bg-gray-200 text-gray-600" },
};

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  const { label, className } = STATUS_CONFIG[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        className
      )}
    >
      {label}
    </span>
  );
}
