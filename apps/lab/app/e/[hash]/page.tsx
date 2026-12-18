import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StoredPermalink } from "../../../components/protocol/permalink-view";

const HASH = /^[0-9a-f]{64}$/;

export async function generateMetadata({ params }: { params: Promise<{ hash: string }> }): Promise<Metadata> {
  const { hash } = await params;
  return {
    title: `Evidence ${hash.slice(0, 12)}`,
    description: "An EPSILON v3 evidence artifact. Its SHA-256 is recomputed in your browser before anything is shown.",
    openGraph: { title: `EPSILON evidence ${hash.slice(0, 12)}`, images: [{ url: `/e/${hash}/card.svg`, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", images: [`/e/${hash}/card.svg`] },
    alternates: { canonical: `/e/${hash}` },
  };
}

export default async function EvidencePage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!HASH.test(hash)) notFound();
  return <StoredPermalink hash={hash} />;
}
