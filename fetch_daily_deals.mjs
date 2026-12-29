import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDryRun = process.argv.includes('--dry-run');

const CUELINKS_API_KEY = process.env.CUELINKS_API_KEY || '';
const FIREBASE_SA_JSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';

function attachSubId(rawUrl, subIdValue) {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    u.searchParams.set('subid', subIdValue);
    return u.toString();
  } catch {
    return rawUrl;
  }
}

async function fetchCuelinksCampaigns() {
  if (!CUELINKS_API_KEY) {
    console.warn('[WARN] CUELINKS_API_KEY not set. Using sample campaign records for dry-run.');
    return [
      {
        id: 4821,
        name: 'Flipkart',
        category: 'Shopping',
        title: 'Flat ₹500 Off on Fashion & Electronics',
        coupon_code: 'FLPSAVE500',
        discount_type: 'flat',
        discount_value: 500,
        max_cap: 500,
        min_order: 2499,
        tracking_url: 'https://clnk.in/example-flipkart',
        expires_at: new Date(Date.now() + 7 * 86400_000).toISOString()
      },
      {
        id: 5102,
        name: 'Myntra',
        category: 'Fashion',
        title: 'Extra 20% Off up to ₹600 on Select Styles',
        coupon_code: 'MYNTRA20',
        discount_type: 'percent',
        discount_value: 20,
        max_cap: 600,
        min_order: 1999,
        tracking_url: 'https://clnk.in/example-myntra',
        expires_at: new Date(Date.now() + 10 * 86400_000).toISOString()
      },
      {
        id: 6204,
        name: 'Swiggy',
        category: 'Food & Dining',
        title: '60% Off up to ₹120 on Partner Restaurants',
        coupon_code: 'SWIGGY60',
        discount_type: 'percent',
        discount_value: 60,
        max_cap: 120,
        min_order: 199,
        tracking_url: 'https://clnk.in/example-swiggy',
        expires_at: new Date(Date.now() + 3 * 86400_000).toISOString()
      },
      {
        id: 7310,
        name: 'Amazon',
        category: 'Shopping',
        title: 'Flat ₹350 Off on Home & Kitchen Essentials',
        coupon_code: 'AMZHOME350',
        discount_type: 'flat',
        discount_value: 350,
        max_cap: 350,
        min_order: 1999,
        tracking_url: 'https://clnk.in/example-amazon',
        expires_at: new Date(Date.now() + 5 * 86400_000).toISOString()
      }
    ];
  }

  const url = new URL('https://developers.cuelinks.com/pub_api/v3/campaigns');
  url.searchParams.set('access_status', 'open');
  url.searchParams.set('sort', 'epc_7d');
  url.searchParams.set('order', 'desc');
  url.searchParams.set('per_page', '100');

  const res = await fetch(url, {
    headers: {
      Authorization: `Token ${CUELINKS_API_KEY}`,
      Accept: 'application/json'
    }
  });

  if (!res.ok) {
    throw new Error(`Cuelinks API failed with HTTP ${res.status}: ${await res.text()}`);
  }

  const json = await res.json();
  return Array.isArray(json.data) ? json.data : [];
}

function normalizeOffer(raw) {
  const id = `cl_${raw.id}`;
  const expiresAt = raw.expires_at
    ? new Date(raw.expires_at)
    : new Date(Date.now() + 14 * 86400_000);

  return {
    id,
    brand: String(raw.name || 'Partner Store').trim(),
    category: String(raw.category || 'Shopping').trim(),
    title: String(raw.title || `Exclusive ${raw.name || 'Brand'} Offer`).trim(),
    code: String(raw.coupon_code || 'AUTO-APPLIED').trim().toUpperCase(),
    discountType: raw.discount_type === 'percent' ? 'percent' : 'flat',
    discountValue: Number(raw.discount_value || 100),
    maxCap: Number(raw.max_cap || raw.discount_value || 100),
    minOrder: Number(raw.min_order || 0),
    trackingUrl: attachSubId(raw.tracking_url || '', `sr_coupon_${id}`),
    expiresAt: expiresAt.toISOString(),
    active: expiresAt.getTime() > Date.now(),
    updatedAt: new Date().toISOString()
  };
}

async function main() {
  const rawCampaigns = await fetchCuelinksCampaigns();
  const activeCoupons = rawCampaigns
    .map(normalizeOffer)
    .filter((offer) => offer.active && offer.trackingUrl);

  const cardOffers = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'credit_card_offers.json'), 'utf8')
  ).map((c) => ({
    ...c,
    referralTrackingUrl: attachSubId(c.referralTrackingUrl, `sr_card_${c.id}`)
  }));

  const bankOffers = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'bank_instant_offers.json'), 'utf8')
  ).filter((b) => !b.expiresAt || new Date(b.expiresAt).getTime() > Date.now());

  console.log(
    `[INFO] StackRupee prepared ${activeCoupons.length} coupons, ${bankOffers.length} bank promos, and ${cardOffers.length} credit-card rules.`
  );

  if (isDryRun) {
    console.log('[DRY-RUN] Sample coupon:', JSON.stringify(activeCoupons[0], null, 2));
    console.log('[DRY-RUN] Skipping Firestore writes.');
    return;
  }

  if (!FIREBASE_SA_JSON) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  }

  const serviceAccount = JSON.parse(FIREBASE_SA_JSON);
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount)
    });
  }

  const db = admin.firestore();
  const batch = db.batch();
  const activeCouponIds = new Set();
  const activeBankIds = new Set();

  for (const coupon of activeCoupons) {
    activeCouponIds.add(coupon.id);
    batch.set(db.collection('coupons').doc(coupon.id), coupon, { merge: true });
  }

  for (const bankOffer of bankOffers) {
    activeBankIds.add(bankOffer.id);
    batch.set(
      db.collection('bank_instant_offers').doc(bankOffer.id),
      { ...bankOffer, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  }

  for (const card of cardOffers) {
    batch.set(
      db.collection('credit_cards').doc(card.id),
      { ...card, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  }

  const existingCoupons = await db.collection('coupons').get();
  let purgedCoupons = 0;
  existingCoupons.forEach((doc) => {
    const data = doc.data();
    const isExpired = data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now();
    if (isExpired || (doc.id.startsWith('cl_') && !activeCouponIds.has(doc.id))) {
      batch.delete(doc.ref);
      purgedCoupons += 1;
    }
  });

  const existingBanks = await db.collection('bank_instant_offers').get();
  let purgedBanks = 0;
  existingBanks.forEach((doc) => {
    if (!activeBankIds.has(doc.id)) {
      batch.delete(doc.ref);
      purgedBanks += 1;
    }
  });

  batch.set(db.collection('metadata').doc('sync_status'), {
    lastSyncedAt: new Date().toISOString(),
    activeCoupons: activeCoupons.length,
    activeBankPromos: bankOffers.length,
    activeCards: cardOffers.length,
    purgedCoupons,
    purgedBanks
  });

  await batch.commit();
  console.log(
    `[SUCCESS] Synced ${activeCoupons.length} coupons, ${bankOffers.length} bank promos, ${cardOffers.length} cards; purged ${purgedCoupons} expired coupons & ${purgedBanks} expired bank promos.`
  );
}

main().catch((err) => {
  console.error('[ERROR]', err);
  process.exit(1);
});
