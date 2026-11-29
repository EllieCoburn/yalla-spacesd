import { Checkbox, MoneyField, SelectField, TextArea, TextField } from "@/components/admin/forms";
import { STAFF_CREDIT_SOURCES } from "@/lib/playpass/credit-sources";

/**
 * The fields for giving Yalla Wallet credit. Staff must say what the credit is: compensation, a paid-value
 * correction or a refund taken as credit never expire; only a genuinely complimentary promotion can, and only
 * with an approval basis and the shown expiry disclosure. Defaults to a classification that never expires.
 */
export function CreditFields({ familyId }: { familyId?: string }) {
  return (
    <>
      {familyId ? <input type="hidden" name="familyId" value={familyId} /> : null}
      <MoneyField name="amount" label="Amount" required />
      <SelectField name="source" label="What is this credit?" defaultValue="compensation" options={STAFF_CREDIT_SOURCES.map((s) => ({ value: s.value, label: s.label }))} hint={STAFF_CREDIT_SOURCES.map((s) => `${s.label}: ${s.help}`).join(" ")} />
      <TextArea name="note" label="Reason shared with the family" required rows={4} hint="Emailed to the family exactly as you write it, with your line breaks." />
      <details className="rounded-lg border border-ink/10 p-3 text-[0.82rem]">
        <summary className="cursor-pointer text-ink-soft">Only for a complimentary promotion</summary>
        <div className="mt-3 space-y-3">
          <TextField name="promoBasis" label="Approval basis" hint="The promotion or campaign this belongs to, approved by an owner. Required for promotional credit." />
          <Checkbox
            name="disclosureShown"
            label="The family will see the expiry disclosure: the credit expires 24 months after it’s issued or after their last Yalla Wallet use, whichever is later. It’s shown in capitals in their email and in their Wallet."
          />
        </div>
      </details>
    </>
  );
}
