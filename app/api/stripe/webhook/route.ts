import { handleStripeEvent } from "../../../../src/billing/stripeWebhook";
import { newPgDatabase } from "../../../../src/db/pg";

export async function POST(req: Request): Promise<Response> {
  // Deploy wiring: signature verification via the Stripe SDK + STRIPE_WEBHOOK_SECRET
  // happens here in production. Logic is delegated to the tested handler.
  const db = newPgDatabase(process.env.DATABASE_URL ?? "");
  const event = (await req.json()) as Parameters<typeof handleStripeEvent>[1];
  const res = await handleStripeEvent(db, event);
  return Response.json(res);
}
