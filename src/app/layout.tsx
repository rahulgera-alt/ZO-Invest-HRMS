import type { Metadata } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";

/** Keka uses Proxima Nova (commercial). Montserrat is its closest free match; Proxima Nova still wins where installed. */
const montserrat = Montserrat({ variable: "--font-main", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "ZOInvest HRMS", template: "%s · ZOInvest HRMS" },
  description: "People, attendance and leave for ZOInvest",
};

/** Applies the saved dark theme before first paint, like the Apps Script setTheme(). */
const THEME = `try{if(localStorage.getItem('hrms-dark'))document.body.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={montserrat.variable}>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        {children}
      </body>
    </html>
  );
}
