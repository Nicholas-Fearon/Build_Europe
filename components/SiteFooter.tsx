import BrandLogo from './BrandLogo';
import CookieSettingsButton from './CookieSettingsButton';
const groups = [
  {title:'Explore',links:[['Home','/'],['About the event','/about'],['Contact','/contact']]},
  {title:'Get involved',links:[['Register your interest','/attend'],['Become a sponsor','/sponsor'],['Apply to speak','/speak'],['Speaker guide','/speak/guide']]},
  {title:'Information',links:[['Privacy Policy','/privacy'],['Terms of Use','/terms'],['Cookie Policy','/cookies'],['Accessibility','/accessibility'],['Code of Conduct','/code-of-conduct']]},
];
export default function SiteFooter() {
  return <footer className="footer site-footer">
    <div className="footer-main">
      <div className="footer-brand">
        <a className="wordmark" href="/" aria-label="Build Europe home"><BrandLogo id="footer-brand"/></a>
        <p className="footer-signature">The future is ours to build.</p>
        <p>Real engineering. Fresh perspectives. A future with more of us in it.</p>
        <p className="footer-description">BUILD Europe is operated by Pioneers of Tomorrow Ltd. Registered in England and Wales. Company no. 16661745.</p>
      </div>
      {groups.map(group=><nav key={group.title} aria-label={`${group.title} footer links`}><h2>{group.title}</h2>{group.links.map(([label,href])=><a key={href} href={href}>{label}</a>)}{group.title==='Information'&&<CookieSettingsButton/>}</nav>)}
    </div>
    <div className="footer-bottom"><span>© {new Date().getFullYear()} Build Europe. All rights reserved.</span><span>People building a brighter tomorrow.</span><a href="#main">Back to top ↑</a></div>
  </footer>;
}
