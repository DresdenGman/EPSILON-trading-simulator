import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Crisis challenge",
  alternates: { canonical: "/crisis" },
};

export default function CrisisLayout({ children }: { children: ReactNode }) {
  return children;
}
