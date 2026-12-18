import Link from "next/link";

export const PROTOCOL_LINKS = [
  ["/lab", "Lab"], ["/court", "Court"], ["/classroom", "Classroom"], ["/crisis", "Crisis"], ["/vault", "Vault"], ["/impact", "Impact"],
] as const;

/** Header shared by every protocol page. */
export function ProtocolHeader() {
  return (
    <header className="lab-header">
      <Link href="/" className="brand"><span className="epsilon-glyph">ε</span><span>EPSILON</span></Link>
      <nav className="lab-nav" aria-label="Protocol">{PROTOCOL_LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}</nav>
      <Link href="/status" className="quiet-link">Disclosure →</Link>
    </header>
  );
}

export function ProtocolPage({ eyebrow, title, intro, children, className = "" }: { eyebrow: string; title: React.ReactNode; intro: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <main className={`lab-shell protocol-page ${className}`}>
      <a className="skip-link" href="#content">Skip to content</a>
      <ProtocolHeader />
      <section className="lab-intro">
        <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div>
        <div className="protocol-intro">{intro}</div>
      </section>
      <div id="content" className="protocol-body">{children}</div>
      <footer><span>EPSILON evidence protocol v3 · educational research, not investment advice</span><div><Link href="/lab">Lab →</Link><a href="https://github.com/DresdenGman/EPSILON-protocol">Source ↗</a></div></footer>
    </main>
  );
}
