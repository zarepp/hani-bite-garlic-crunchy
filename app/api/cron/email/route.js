import { timingSafeEqual } from 'node:crypto';
import { getDatabase } from '../../../../lib/db.js';
import { createEmailTransport, dispatchEmailJobs, getEmailConfig } from '../../../../lib/email.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) {
    console.error('Email dispatcher configuration unavailable: CRON_SECRET');
    return new Response('Dispatcher unavailable', { status: 503 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get('authorization') || '');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return new Response('Unauthorized', { status: 401 });
  }

  let transport;
  try {
    if (!process.env.DATABASE_URL) throw new Error('database_not_configured');
    const config = getEmailConfig();
    transport = createEmailTransport(config);
    const counts = await dispatchEmailJobs(getDatabase(process.env.DATABASE_URL), transport, config.from, config.operator);
    return Response.json(counts, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Email dispatcher unavailable:', error.code || error.message);
    return new Response('Dispatcher unavailable', { status: 503 });
  } finally {
    transport?.close();
  }
}
