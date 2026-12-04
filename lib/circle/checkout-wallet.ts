/** What checkout knows about a signed-in family's balances (safe to send to the browser). */
export type CheckoutWallet = {
  /** Circle balance available now. */
  passCents: number;
  /** Yalla Wallet credit available now. */
  creditCents: number;
  /** The Circle member saving (%) on what balances don't cover; 0 when the family isn't an active member. */
  memberPercent: number;
};
