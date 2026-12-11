import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Portal do locatário",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col bg-background">{children}</div>;
}
