import type { Database } from "../db/database";
import { setSubscription } from "../db/repositories";

export interface StripeEventLike {
  type: string;
  data?: { object?: { client_reference_id?: string } };
}

export interface HandleResult {
  handled: boolean;
}

function installationId(ev: StripeEventLike): number | null {
  const ref = ev.data?.object?.client_reference_id;
  if (!ref || !/^\d+$/.test(ref)) return null;
  const n = Number(ref);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

export async function handleStripeEvent(
  db: Database,
  ev: StripeEventLike,
): Promise<HandleResult> {
  const id = installationId(ev);
  if (id === null) return { handled: false };

  if (ev.type === "checkout.session.completed") {
    await setSubscription(db, id, "active", null);
    return { handled: true };
  }
  if (ev.type === "customer.subscription.deleted") {
    await setSubscription(db, id, "none", null);
    return { handled: true };
  }
  return { handled: false };
}
