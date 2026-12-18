import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProtocolPage } from "../../../components/protocol/protocol-shell";
import { CourtCaseView } from "../../../components/protocol/court-view";
import { findCase } from "../../../lib/court-data";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const courtCase = findCase(id);
  return { title: courtCase ? courtCase.title : "Case not found", description: courtCase?.claim };
}

export default async function CourtCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const courtCase = findCase(id);
  if (!courtCase) notFound();
  return (
    <ProtocolPage eyebrow="Conclusion court / case" title={<>{courtCase.id.toUpperCase()}<br /><span>on the record.</span></>} intro={<p>Everything below is from the case file. Integrity checks run in your browser.</p>}>
      <CourtCaseView courtCase={courtCase} />
    </ProtocolPage>
  );
}
