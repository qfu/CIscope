export interface CheckoutInput {
  installationId: number;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSession {
  url: string;
}

export interface BillingPort {
  createCheckoutSession(input: CheckoutInput): Promise<CheckoutSession>;
}

export class FakeBilling implements BillingPort {
  async createCheckoutSession(
    input: CheckoutInput,
  ): Promise<CheckoutSession> {
    const params = new URLSearchParams({
      client_reference_id: String(input.installationId),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });
    return { url: `https://fake.billing/checkout?${params.toString()}` };
  }
}
