import Storefront from '../src/Storefront';
import { getDatabase } from '../lib/db.js';
import { getPricing } from '../lib/pricing.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function Home() {
  let pricing = null;
  try {
    if (!process.env.DATABASE_URL) throw new Error('database_not_configured');
    pricing = await getPricing(getDatabase(process.env.DATABASE_URL));
  } catch (error) {
    console.error('Pricing unavailable:', error.code || error.message);
  }
  return <Storefront pricing={pricing} />;
}
