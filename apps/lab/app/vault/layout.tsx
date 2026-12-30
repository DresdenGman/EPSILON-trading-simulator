import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Preregistration vault",
  alternates: { canonical: "/vault" },
};

export default function VaultLayout({ children }: { children: ReactNode }) {
  return children;
}
