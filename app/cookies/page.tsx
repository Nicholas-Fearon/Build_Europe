import { publicPageMetadata } from '@/lib/seo';
import PolicyPage from '@/components/PolicyPage';
import CookieSettingsButton from '@/components/CookieSettingsButton';
export const metadata = publicPageMetadata(
  "/cookies",
  "Cookie Policy | BUILD Europe",
  "Learn which cookies the BUILD Europe website uses, including optional Google Analytics cookies that are only set with your consent, and how to change your choice.",
);
const cookies = [
  ['be_consent', 'BUILD Europe', 'Remembers whether you accepted or rejected analytics cookies.', 'About 6 months', 'Strictly necessary'],
  ['build-europe-auth', 'BUILD Europe (Supabase)', 'Keeps authorised organisers signed in to the admin area. Not set for public visitors.', 'Session, refreshed while signed in', 'Strictly necessary'],
  ['_ga', 'Google Analytics', 'Distinguishes visitors so we can count visits and ticket bookings.', 'Up to 13 months', 'Analytics (only with consent)'],
  ['_ga_<container-id>', 'Google Analytics', 'Keeps track of the current visit (session) for analytics.', 'Up to 13 months', 'Analytics (only with consent)'],
];
export default function CookiesPage() { return <PolicyPage title="Cookie Policy" updated="12 December 2026" intro="Clear information about cookies, analytics, and the choices available to you." sections={[
{id:'what',title:'What are cookies?',content:<><p>Cookies are small pieces of information stored by your browser. Websites can use them for functions such as remembering settings or understanding how visitors use a site. Similar technologies include browser storage and tracking pixels.</p></>},
{id:'current',title:'Cookies this website uses',content:<><p>We use a small number of strictly necessary cookies, which the site needs to work, and optional Google Analytics cookies. Optional cookies are never set unless you choose “Accept analytics” or switch analytics on in Cookie settings. We do not use advertising, remarketing, social media tracking pixels or third-party embeds.</p>
  <div className="admin-table-wrap"><table className="cookie-table"><thead><tr><th scope="col">Cookie</th><th scope="col">Provider</th><th scope="col">Purpose</th><th scope="col">Duration</th><th scope="col">Type</th></tr></thead><tbody>{cookies.map(row => <tr key={row[0]}>{row.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div>
  <p>Ticket and enquiry forms do not use cookies to retain your details; submitted information is handled as described in our <a href="/privacy">Privacy Policy</a>.</p></>},
{id:'analytics',title:'Google Analytics',content:<><p>If you accept analytics, Google Analytics 4 measures page visits and ticket booking steps (viewing ticket types, starting checkout and completed purchases, including order value). We do not send your name, email address, ticket details or other directly identifying information to Google. Google Signals and advertising features are switched off, IP addresses are not stored by Google Analytics 4, and event data is kept for the shortest available period (2 months).</p><p>Google acts as our processor for this data. Google may process it in the United States under the EU–US Data Privacy Framework and the UK Extension. Analytics is never loaded on organiser pages or on personal ticket pages.</p><p>If your browser sends a Global Privacy Control signal, we treat it as a refusal of analytics cookies.</p></>},
{id:'payments',title:'Payments',content:<><p>When you buy tickets you are redirected to Stripe’s secure checkout page. Stripe sets its own cookies on its own website to process payments and prevent fraud; these are described in <a href="https://stripe.com/cookie-settings" target="_blank" rel="noopener noreferrer">Stripe’s cookie policy</a>. Stripe does not set cookies on the BUILD Europe website.</p></>},
{id:'choices',title:'Changing your choice',content:<><p>You can change or withdraw your consent at any time. Withdrawing consent stops analytics immediately and removes the Google Analytics cookies from this site.</p><p><CookieSettingsButton/></p><p>You can also view, block, or remove cookies through your browser’s privacy settings. For further information, see the <a href="https://ico.org.uk/for-the-public/online/cookies/" target="_blank" rel="noopener noreferrer">ICO’s information about cookies</a> or the <a href="https://autoriteitpersoonsgegevens.nl/en" target="_blank" rel="noopener noreferrer">Dutch Data Protection Authority</a>.</p></>},
{id:'changes',title:'Changes to this policy',content:<><p>If we add new cookies or change how we use them, we will update this page and ask for your consent again where it is required.</p></>},
]}/>; }
