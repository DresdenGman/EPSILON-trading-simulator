import type { Metadata } from "next";
import { PortablePermalink } from "../../../components/protocol/permalink-view";

export const metadata: Metadata = { title: "Portable evidence", robots: { index: false } };

export default function PortableEvidencePage() {
  return <PortablePermalink />;
}
