"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

/** Google tag (Tag Manager container) used to measure Yalla's Google Ads. */
const GTM_ID = "GTM-KKFHJL8K";

/** Pages with personal information (or private links) never load Google's tag. */
const PRIVATE = /^\/(admin|portal|pay|kiosk|book\/confirmation|book\/offer)(\/|$)/;

/** Google's install snippet, loaded on public pages only. */
export function GoogleTag() {
  const pathname = usePathname() ?? "/";
  if (PRIVATE.test(pathname)) return null;

  return (
    <>
      <Script id="google-tag" src={`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`} strategy="afterInteractive" />
      <Script id="google-tag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`}
      </Script>
    </>
  );
}
