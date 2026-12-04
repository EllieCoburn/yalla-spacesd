/** What staff can classify a Yalla Wallet credit as. Only "promotional" can ever expire, and only with its approval basis and disclosure. */
export const STAFF_CREDIT_SOURCES = [
  { value: "compensation", label: "Compensation or service recovery", help: "Making up for something that went wrong, or replacing value the family was owed. Doesn’t expire." },
  { value: "paid_correction", label: "Correction of paid value", help: "A billing or payment correction, an overpayment, or value the family paid for. Doesn’t expire." },
  { value: "refund_credit", label: "Refund taken as credit", help: "A refund the family agreed to take as Wallet credit. Doesn’t expire." },
  {
    value: "promotional",
    label: "Complimentary promotion (can expire)",
    help: "A genuinely free gift: nothing was paid or given up for it. Expires after 24 months without Wallet use, and only with an approval basis and the expiry disclosure.",
  },
] as const;

export type StaffCreditSource = (typeof STAFF_CREDIT_SOURCES)[number]["value"];
