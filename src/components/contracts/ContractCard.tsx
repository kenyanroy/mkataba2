// Mobile-first swipeable card for contract list view
import Link from "next/link";
import type { Contract, User } from "@prisma/client";
import { ContractStatusBadge } from "./ContractStatusBadge";

type ContractWithUsers = Contract & {
  owner: Pick<User, "displayName" | "email">;
  creator: Pick<User, "displayName">;
};

export function ContractCard({ contract }: { contract: ContractWithUsers }) {
  const expiresIn = contract.expirationDate
    ? Math.ceil(
        (new Date(contract.expirationDate).getTime() - Date.now()) /
          (1000 * 60 * 60 * 24)
      )
    : null;

  return (
    <Link
      href={`/contracts/${contract.id}`}
      className="block rounded-xl border bg-card p-4 shadow-sm transition-all active:scale-[0.99] hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-sm leading-tight line-clamp-2 flex-1">
          {contract.title}
        </h3>
        <ContractStatusBadge status={contract.status} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Owner: <span className="text-foreground">{contract.owner.displayName}</span></span>
        {contract.totalValue && (
          <span>
            Value:{" "}
            <span className="text-foreground font-medium">
              {contract.currency ?? "USD"}{" "}
              {Number(contract.totalValue).toLocaleString()}
            </span>
          </span>
        )}
        {contract.effectiveDate && (
          <span>
            Effective: {new Date(contract.effectiveDate).toLocaleDateString()}
          </span>
        )}
        {expiresIn !== null && (
          <span
            className={
              expiresIn <= 30 ? "text-orange-600 font-medium" : ""
            }
          >
            {expiresIn > 0
              ? `Expires in ${expiresIn}d`
              : `Expired ${Math.abs(expiresIn)}d ago`}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          Updated {new Date(contract.updatedAt).toLocaleDateString()}
        </span>
        <span className="text-xs font-medium text-primary">View →</span>
      </div>
    </Link>
  );
}
