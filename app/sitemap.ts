import type { MetadataRoute } from 'next';
import { publicPages, siteUrl } from '@/lib/seo';
import { ticketSalesEnabled } from '@/lib/runtime-config.mjs';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = Object.entries(publicPages)
    .filter(([, page]) => !page.draft)
    .map(([path, page]) => ({ url: new URL(path, siteUrl).href, lastModified: page.lastModified }));
  // The tickets page is listed only once sales are live.
  if (ticketSalesEnabled()) pages.push({ url: new URL('/tickets', siteUrl).href, lastModified: '2026-12-12' });
  return pages;
}
