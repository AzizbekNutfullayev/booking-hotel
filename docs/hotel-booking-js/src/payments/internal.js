import { PaymentResult } from "./index.js";

// Simulated: always says Paid and counts the requests. No real money, no network.
export class SimulatedPaymentGateway {
  requests = 0;

  takeDeposit(request) {
    this.requests += 1;
    return new PaymentResult("Paid");
  }
}
