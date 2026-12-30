import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Classroom",
  alternates: { canonical: "/classroom" },
};

export default function ClassroomLayout({ children }: { children: ReactNode }) {
  return children;
}
