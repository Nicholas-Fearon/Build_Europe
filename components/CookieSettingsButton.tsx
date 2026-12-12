'use client';
import { openCookieSettings } from './CookieConsent';
/** Lets visitors change or withdraw cookie consent at any time. */
export default function CookieSettingsButton() {
  return <button type="button" className="footer-link-button" onClick={openCookieSettings}>Cookie settings</button>;
}
