'use client';
import { useEffect } from 'react';
import { track } from '@/lib/analytics';

/** Sends a GA4 purchase event (no personal data) once per order, only if analytics consent was given. */
export default function PurchaseTracker({ orderId, value, currency, tier, quantity }: { orderId: string; value: number; currency: string; tier: string; quantity: number }) {
  useEffect(() => {
    const key = `be_purchase_${orderId}`;
    const send = () => {
      if (!window.__beAnalyticsLoaded || sessionStorage.getItem(key)) return;
      track('purchase', { transaction_id: orderId, value, currency, items: [{ item_name: tier, quantity }] });
      sessionStorage.setItem(key, '1');
    };
    send();
    window.addEventListener('be-analytics-ready', send);
    return () => window.removeEventListener('be-analytics-ready', send);
  }, [orderId, value, currency, tier, quantity]);
  return null;
}
