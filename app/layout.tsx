import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { GVH_ICON_SRC, GVH_APPLE_ICON_SRC } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Go Virtual Health CRM",
  description: "A premium healthcare and wellness CRM commerce platform for agent-led sales.",
  icons: {
    icon: GVH_ICON_SRC,
    apple: GVH_APPLE_ICON_SRC
  }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <Script id="microsoft-clarity" strategy="afterInteractive">
          {`
            if (location.pathname!=="/partner/branding" && !document.querySelector("[data-storefront]") && !/^\\/(c|store)\\//.test(location.pathname)) (function(c,l,a,r,i,t,y){
              c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
              t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
              y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "xb4ssehq7u");
          `}
        </Script>
        {children}
      </body>
    </html>
  );
}
