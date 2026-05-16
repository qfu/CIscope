export type Entitlement = "active" | "trialing" | "locked";

export interface AccountBilling {
  subscriptionStatus: string;
  trialEnd: Date | null;
}

export function entitlementFor(
  account: AccountBilling,
  now: Date,
): Entitlement {
  if (account.subscriptionStatus === "active") return "active";
  // Boundary is exclusive and fail-closed: at now === trialEnd the account is locked.
  if (account.trialEnd && now.getTime() < account.trialEnd.getTime()) {
    return "trialing";
  }
  return "locked";
}

export function isUnlocked(e: Entitlement): boolean {
  return e !== "locked";
}
