import BrandLogo from './BrandLogo';
import { ticketSalesEnabled } from '@/lib/runtime-config.mjs';
const links = [{href:'/about',label:'About'},{href:'/sponsor',label:'Sponsor'},{href:'/speak',label:'Speak'}];
export default function SiteHeader() {
  // The tickets link only appears once sales are switched on (TICKET_SALES_ENABLED=true).
  const cta = ticketSalesEnabled() ? { href: '/tickets', label: 'Buy tickets' } : { href: '/attend', label: 'Register interest' };
  return <header className="site-header">
    <a href="/" className="wordmark" aria-label="Build Europe home"><BrandLogo id="header-brand"/></a>
    <nav className="desktop-nav" aria-label="Main navigation">{links.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}<a href={cta.href} className="nav-cta">{cta.label} <span>↗</span></a></nav>
    <details className="mobile-nav"><summary>Menu <span>+</span></summary><nav aria-label="Mobile navigation">{links.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}<a href={cta.href}>{cta.label} ↗</a></nav></details>
  </header>;
}
