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
  if (account.trialEnd && now.getTime() < account.trialEnd.getTime()) {
    return "trialing";
  }
  return "locked";
}

export function isUnlocked(e: Entitlement): boolean {
  return e !== "locked";
}
