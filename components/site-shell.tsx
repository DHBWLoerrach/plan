import Link from "next/link";
import type { ReactNode } from "react";

import { AccountMenu } from "@/components/account-menu";
import { DhbwMark } from "@/components/dhbw-mark";
import { ExternalLinkText } from "@/components/external-link-text";
import { InternalNav, type InternalSection } from "@/components/internal-nav";
import { getActiveAccount } from "@/lib/internal-auth";
import { productName, universityWebsiteUrl } from "@/lib/product";

/**
 * The page frame. Signed-in accounts get the internal navigation directly in the header next to the account menu on
 * every page (with the active section marked inside `/intern`), while guests see only the sign-in button. Keeping all
 * navigation in the header leaves it ahead of `main`, so the skip link bypasses it (BARRIEREFREIHEIT.md).
 */
export async function SiteShell({ section, children }: { section?: InternalSection; children: ReactNode }) {
  const account = await getActiveAccount();

  return <>
    <a className="skip-link" href="#inhalt">Zum Inhalt springen</a>
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="wordmark" href="/" aria-label={`${productName} – Startseite`}>
          <DhbwMark />
          <span className="wordmark__institution">
            <span className="wordmark__dhbw"><strong>DH</strong><span>BW</span></span>
            <span className="wordmark__location">Lörrach</span>
          </span>
          <span className="wordmark__rule" aria-hidden="true" />
          <span className="wordmark__product">Plan</span>
        </Link>
        <div className="site-header__actions">
          {/* Signing in is the one thing a guest can do here and carries the shape of a button. Signed in, the
              internal tabs replace it right beside the account menu so the header stays consistent everywhere. */}
          {account
            ? <><InternalNav account={account} current={section} /><AccountMenu account={account} /></>
            : <nav aria-label="Hauptnavigation"><Link className="button button--ghost" href="/intern/anmelden">Anmelden</Link></nav>}
        </div>
      </div>
    </header>
    <main id="inhalt" className="site-main">{children}</main>
    <footer className="site-footer"><div className="site-footer__brand"><strong>DHBW Lörrach</strong><span className="site-footer__separator" aria-hidden="true">·</span><a href={universityWebsiteUrl}><ExternalLinkText>dhbw-loerrach.de</ExternalLinkText></a></div><nav aria-label="Rechtliche Informationen"><a href="https://www.dhbw.de/impressum/">Impressum</a><a href="https://www.dhbw.de/datenschutz/">Datenschutz</a><Link href="/barrierefreiheit">Barrierefreiheit</Link></nav></footer>
  </>;
}
