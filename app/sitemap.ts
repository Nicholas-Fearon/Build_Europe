import type { MetadataRoute } from 'next';
import { publicPages, siteUrl } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  return Object.entries(publicPages)
    .filter(([, page]) => !page.draft)
    .map(([path, page]) => ({ url: new URL(path, siteUrl).href, lastModified: page.lastModified }));
}
