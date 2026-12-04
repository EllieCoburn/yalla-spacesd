/**
 * The Yalla Circle welcome: the first thing a new member receives, designed as its own piece rather than the standard
 * template. A quiet, spacious letter with a membership card, one action, three benefits and, set apart at the foot,
 * the full automatic renewal terms (California Business and Professions Code § 17602 requires them in this email).
 * The plain-text version is the editable template in Admin → Communications.
 */
import { site } from "@/content/site";
import { assetBase, C, esc, SANS, SERIF } from "./html";

export type CircleWelcomeVars = {
  guardian_first_name: string;
  plan: string;
  amount: string;
  added: string;
  balance: string;
  monthly_price: string;
  monthly_allocation: string;
  monthly_bonus?: string;
  next_renewal: string;
  member_since?: string;
  release_when?: string;
  portal_link: string;
  /** New families: confirms their email and opens the Family Portal. */
  confirm_link?: string;
};

const INK = C.ink;
const SOFT = C.soft;
const HAIR = "#e7e2d7";

export function circleWelcomeHtml(v: CircleWelcomeVars, subject: string) {
  const base = assetBase();
  const cta = v.confirm_link || v.portal_link;
  const ctaLabel = v.confirm_link ? "Open your Family Portal" : "Plan your first week";
  const benefits: [string, string][] = [
    ["Priority Yalla Flex booking", `Each week of Flex opens to you first, ${v.release_when ?? "Fridays at 6pm"}.`],
    ["One balance for every child", "Spend it on anything you book with us, on the days that suit you."],
    ["A member saving on the rest", "Anything beyond your balance costs 5% less while you’re a member."],
  ];
  const terms = [
    `Paid today: ${v.amount}. Monthly Yalla credit added: ${v.added}.`,
    `AUTOMATIC RENEWAL: your ${v.plan} membership renews automatically on the 1st of each month at ${v.monthly_price}, starting ${v.next_renewal}, until you cancel. There is no minimum term. ${v.monthly_allocation} in monthly Yalla credit is added with each payment.`,
    `You may cancel at any time with 14 days’ notice, online under My Circle in your Family Portal. Your membership stays active through the end of your notice or the period you’ve paid for, whichever is later. If your notice runs past the 1st, that month’s charge covers only the remaining notice days.`,
    `Credit from your membership payments never expires and stays yours if you cancel. UNUSED COMPLIMENTARY CREDIT EXPIRES AT THE END OF EACH MONTH. Please keep this email for your records.`,
  ];
  const preheader = `Your ${v.plan} membership is active, with ${v.balance} ready to use.`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500&family=Lora:ital,wght@0,400;1,400&display=swap" rel="stylesheet">
<style>
  body{margin:0;padding:0;background:${C.page};}
  @media (max-width:620px){ .px{padding-left:28px!important;padding-right:28px!important;} .h1{font-size:34px!important;} .card{padding:28px 26px!important;} .amt{font-size:46px!important;} }
</style></head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};"><tr><td align="center" style="padding:48px 12px 56px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">

  <tr><td align="center" style="padding:0 0 56px;"><a href="${base}"><img src="${base}/email/logo.png" width="56" alt="Yalla" style="display:block;border:0;width:56px;height:auto;"></a></td></tr>

  <tr><td class="px" align="center" style="padding:0 40px;">
    <p style="margin:0 0 22px;font-family:${SANS};font-size:11px;letter-spacing:0.3em;text-transform:uppercase;color:${SOFT};">Yalla Circle${v.member_since ? ` &nbsp;·&nbsp; Member since ${esc(v.member_since)}` : ""}</p>
    <h1 class="h1" style="margin:0;font-family:${SERIF};font-weight:400;font-size:42px;line-height:1.12;letter-spacing:-0.01em;color:${INK};">Welcome to<br><em style="font-style:italic;color:${C.blue};">the Circle,</em> ${esc(v.guardian_first_name)}.</h1>
    <p style="margin:26px auto 0;max-width:420px;font-family:${SANS};font-size:16px;line-height:1.75;color:${SOFT};">Your ${esc(v.plan)} membership is active. From today, your whole family has a place at Yalla, on the days that suit you.</p>
  </td></tr>

  <tr><td style="padding:48px 0 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${INK};border-radius:22px;"><tr><td class="card" style="padding:34px 36px 30px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-family:${SANS};font-size:11px;letter-spacing:0.3em;text-transform:uppercase;color:#c9cbe0;">${esc(v.plan)}</td>
        <td align="right"><img src="${base}/email/circle-mark-chalk.png" width="26" height="26" alt="" style="display:block;border:0;width:26px;height:26px;opacity:0.9;"></td>
      </tr></table>
      <p class="amt" style="margin:34px 0 4px;font-family:${SERIF};font-weight:400;font-size:54px;line-height:1;letter-spacing:-0.02em;color:#f7f5ef;">${esc(v.balance)}</p>
      <p style="margin:0;font-family:${SANS};font-size:13px;letter-spacing:0.04em;color:#c9cbe0;">available Yalla credit</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:30px;border-top:1px solid #444868;"><tr>
        <td style="padding-top:16px;font-family:${SANS};font-size:13px;color:#c9cbe0;">${esc(v.monthly_allocation)} each month</td>
        <td align="right" style="padding-top:16px;font-family:${SANS};font-size:13px;color:#c9cbe0;">Renews ${esc(v.next_renewal.replace(/^[A-Za-z]+, /, ""))}</td>
      </tr></table>
    </td></tr></table>
  </td></tr>

  <tr><td align="center" style="padding:40px 0 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:999px;background:${INK};">
      <a href="${esc(cta)}" style="display:inline-block;padding:17px 40px;font-family:${SANS};font-size:14px;letter-spacing:0.08em;color:#f7f5ef;text-decoration:none;border-radius:999px;">${ctaLabel}</a>
    </td></tr></table>
    ${v.confirm_link ? `<p style="margin:14px 0 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${SOFT};">This confirms your email and signs you in. The link works once, for 7 days.</p>` : ""}
  </td></tr>

  <tr><td class="px" style="padding:56px 40px 0;">
    <p style="margin:0 0 6px;font-family:${SANS};font-size:11px;letter-spacing:0.3em;text-transform:uppercase;color:${SOFT};text-align:center;">Your membership</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${benefits
        .map(
          ([t, d]) =>
            `<tr><td style="padding:22px 0;border-bottom:1px solid ${HAIR};"><p style="margin:0 0 4px;font-family:${SERIF};font-size:20px;line-height:1.3;color:${INK};">${esc(t)}</p><p style="margin:0;font-family:${SANS};font-size:14px;line-height:1.65;color:${SOFT};">${esc(d)}</p></td></tr>`,
        )
        .join("")}
    </table>
  </td></tr>

  <tr><td class="px" align="center" style="padding:48px 40px 0;">
    <p style="margin:0;font-family:${SANS};font-size:15px;line-height:1.7;color:${SOFT};">We’re so glad you’re here.</p>
    <p style="margin:6px 0 0;font-family:${SERIF};font-style:italic;font-size:24px;color:${C.blue};">Team Yalla</p>
  </td></tr>

  <tr><td class="px" style="padding:64px 40px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${HAIR};"><tr><td style="padding-top:26px;">
      <p style="margin:0 0 12px;font-family:${SANS};font-size:10px;letter-spacing:0.3em;text-transform:uppercase;color:${SOFT};">Membership details</p>
      ${terms.map((t) => `<p style="margin:0 0 10px;font-family:${SANS};font-size:12px;line-height:1.7;color:${SOFT};">${esc(t)}</p>`).join("")}
    </td></tr></table>
  </td></tr>

  <tr><td align="center" style="padding:36px 24px 0;font-family:${SANS};font-size:12px;line-height:1.9;color:${SOFT};">
    <span style="font-family:${SERIF};font-style:italic;font-size:14px;color:${INK};">${esc(site.fullName)}</span><br>
    ${site.address.value ? `${esc(site.address.value)}<br>` : ""}
    ${site.phone.value ? `<a href="tel:+1${site.phone.value.replace(/\D/g, "")}" style="color:${SOFT};text-decoration:none;">${esc(site.phone.value)}</a>&nbsp;&nbsp;·&nbsp;&nbsp;` : ""}<a href="mailto:${site.email.value}" style="color:${SOFT};text-decoration:none;">${esc(site.email.value)}</a>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
}
