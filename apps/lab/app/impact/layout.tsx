import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Public impact record",
  alternates: { canonical: "/impact" },
};

export default function ImpactLayout({ children }: { children: ReactNode }) {
  return children;
}
