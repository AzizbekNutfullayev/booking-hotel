// Payments: public contract (simulated in version 1).

export class DepositRequest {
  constructor({ reservationId, amountEur, guestEmail }) {
    this.reservationId = reservationId;
    this.amountEur = amountEur;
    this.guestEmail = guestEmail;
    Object.freeze(this);
  }
}

export class PaymentResult {
  constructor(outcome) {
    this.outcome = outcome; // "Paid" or "Declined"
    Object.freeze(this);
  }
}

/**
 * PaymentGateway contract:
 * @typedef {{ takeDeposit(request: DepositRequest): PaymentResult }} PaymentGateway
 */
