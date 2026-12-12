import type { Metadata } from 'next';

export const siteUrl = 'https://www.buildeurope.io';
export const siteDescription = 'Join BUILD Europe 2027 in Amsterdam. A software engineering and technology conference exploring AI, cloud, data and security, championing women in tech.';

type PublicPage = {
  /** Date the page's content last changed meaningfully (YYYY-MM-DD). Update it when you edit the page. */
  lastModified: string;
  /**
   * Draft pages are kept out of search results and the sitemap until their copy is final.
   * Set to false (or remove) once the page no longer shows draft banners or "To complete" notes.
   */
  draft?: boolean;
};

export const publicPages: Record<string, PublicPage> = {
  '/': { lastModified: '2026-11-27' },
  '/about': { lastModified: '2026-11-23' },
  '/attend': { lastModified: '2026-11-23' },
  '/sponsor': { lastModified: '2026-11-23' },
  '/speak': { lastModified: '2026-11-23' },
  '/speak/guide': { lastModified: '2026-11-23' },
  '/contact': { lastModified: '2026-11-23' },
  '/privacy': { lastModified: '2026-12-12', draft: true },
  '/terms': { lastModified: '2026-12-12', draft: true },
  '/cookies': { lastModified: '2026-12-12', draft: true },
  '/accessibility': { lastModified: '2026-11-23', draft: true },
  '/code-of-conduct': { lastModified: '2026-11-23', draft: true },
};

/**
 * Conference details used in search-engine structured data.
 * Replace startDate/endDate with exact dates (for example '2027-10-14') and add the venue
 * once confirmed: Google only shows event rich results when the exact date is known.
 */
export const conference = {
  name: 'BUILD Europe 2027',
  startDate: '2027-10',
  endDate: '2027-10',
  city: 'Amsterdam',
  countryCode: 'NL',
  venueName: undefined as string | undefined,
  streetAddress: undefined as string | undefined,
  postalCode: undefined as string | undefined,
};

export function eventJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    '@id': `${siteUrl}/#event`,
    name: conference.name,
    description: siteDescription,
    url: siteUrl,
    image: [`${siteUrl}/opengraph-image`],
    startDate: conference.startDate,
    endDate: conference.endDate,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    inLanguage: 'en-GB',
    location: {
      '@type': 'Place',
      name: conference.venueName ?? `${conference.city}, Netherlands`,
      address: {
        '@type': 'PostalAddress',
        ...(conference.streetAddress && { streetAddress: conference.streetAddress }),
        ...(conference.postalCode && { postalCode: conference.postalCode }),
        addressLocality: conference.city,
        addressCountry: conference.countryCode,
      },
    },
    organizer: { '@id': `${siteUrl}/#organiser` },
  };
}

export function jsonLdScript(data: object) {
  return { __html: JSON.stringify(data).replace(/</g, '\\u003c') };
}

/** `social` optionally overrides the title and description shown when the page is shared on social media. */
export function publicPageMetadata(path: string, title: string, description: string, social?: { title: string; description: string }): Metadata {
  const socialTitle = social?.title ?? title;
  const socialDescription = social?.description ?? description;
  return {
    title,
    description,
    alternates: { canonical: new URL(path, siteUrl).href },
    ...(publicPages[path]?.draft && { robots: { index: false, follow: true } }),
    openGraph: {
      type: 'website',
      title: socialTitle,
      description: socialDescription,
      url: new URL(path, siteUrl).href,
      siteName: 'BUILD Europe',
      locale: 'en_GB',
      images: [{ url: new URL('/opengraph-image', siteUrl).href, width: 1200, height: 630, alt: 'BUILD Europe — Engineering. Community. Possibility.' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: socialDescription,
      images: [{ url: new URL('/opengraph-image', siteUrl).href, alt: 'BUILD Europe — Engineering. Community. Possibility.' }],
    },
  };
}
