import type { Metadata } from 'next';
import { getAdminIdentity } from '@/lib/admin';
import AdminLogin from '@/components/AdminLogin';
import CheckInScanner from '@/components/CheckInScanner';
export const metadata: Metadata = { title: 'Check-in — Build Europe admin', robots: { index: false, follow: false } };
export const runtime = 'nodejs';

export default async function CheckInPage() {
  const identity = await getAdminIdentity();
  if (!identity) return <AdminLogin/>;
  return <CheckInScanner email={identity.email}/>;
}
