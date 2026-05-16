import { FakeBilling } from "../../../src/billing/port";

export async function POST(req: Request): Promise<Response> {
  // Deploy wiring: swap FakeBilling for the real Stripe-backed BillingPort.
  const body = (await req.json()) as { installationId: number };
  const billing = new FakeBilling();
  const session = await billing.createCheckoutSession({
    installationId: body.installationId,
    successUrl: `${process.env.PUBLIC_URL ?? ""}/dashboard`,
    cancelUrl: `${process.env.PUBLIC_URL ?? ""}/`,
  });
  return Response.json(session);
}
