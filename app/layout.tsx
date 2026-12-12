import type { Metadata } from 'next';
import { connection } from 'next/server';
import CookieConsent from '@/components/CookieConsent';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { jsonLdScript, siteDescription, siteUrl } from '@/lib/seo';
import './globals.css';
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'BUILD Europe 2027 | Engineering & Tech Conference Amsterdam',
  description: siteDescription,
};

const organisation = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${siteUrl}/#organiser`,
      name: 'Pioneers of Tomorrow Ltd',
      legalName: 'Pioneers of Tomorrow Ltd',
      email: 'info@buildeurope.io',
      url: siteUrl,
      description: 'Operator of BUILD Europe, a European engineering conference championing women in technology.',
      logo: { '@type': 'ImageObject', url: `${siteUrl}/build-europe-logo.svg`, width: 256, height: 256 },
      identifier: { '@type': 'PropertyValue', propertyID: 'Companies House', value: '16661745' },
      brand: { '@id': `${siteUrl}/#brand` },
    },
    { '@type': 'Brand', '@id': `${siteUrl}/#brand`, name: 'BUILD Europe', url: siteUrl, logo: `${siteUrl}/build-europe-logo.svg` },
    { '@type': 'WebSite', '@id': `${siteUrl}/#website`, name: 'BUILD Europe', url: siteUrl, inLanguage: 'en-GB', publisher: { '@id': `${siteUrl}/#organiser` } },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Pages render per request so each response gets a fresh CSP nonce (see proxy.ts).
  await connection();
  return <html lang="en-GB" data-scroll-behavior="smooth">
    <body>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdScript(organisation)}/>
      <a href="#main" className="skip-link">Skip to content</a>
      <SiteHeader/>
      <main id="main">{children}</main>
      <SiteFooter/>
      <CookieConsent/>
    </body>
  </html>;
}
