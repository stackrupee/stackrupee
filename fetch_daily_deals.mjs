import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDryRun = process.argv.includes('--dry-run');

const CUELINKS_API_KEY = process.env.CUELINKS_API_KEY || '';
const FIREBASE_SA_JSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
const BASE_URL = 'https://developers.cuelinks.com/pub_api/v3';

const FOREIGN_PATTERN = /\b(UK|USA|US|AU|Australia|Canada|CA|Germany|DE|France|FR|UAE|Singapore|SG|Malaysia|MY|Europe|EU|Global|Japan|JP)\b/i;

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

async function cuelinksGet(endpoint, params = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    headers: {
      Authorization: `Token ${CUELINKS_API_KEY}`,
      Accept: 'application/json'
    }
  });
  if (!res.ok) {
    throw new Error(`${endpoint} HTTP ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function getIndiaCountryId() {
  try {
    const json = await cuelinksGet('/countries', { per_page: 300 });
    const list = Array.isArray(json.data) ? json.data : Array.isArray(json.countries) ? json.countries : [];
    const india = list.find((c) => /^india$/i.test(String(c.name || c.country_name || '')) || String(c.iso_code || c.code || '').toUpperCase() === 'IN');
    if (india && india.id) {
      console.log(`[INFO] Found India country_id: ${india.id}`);
      return india.id;
    }
  } catch (err) {
    console.warn('[WARN] Could not fetch /countries:', err.message);
  }
  return null;
}

function parseDiscountFromText(text) {
  const str = String(text || '');
  const pctMatch = str.match(/(\d+(?:\.\d+)?)\s*%/i);
  const flatMatch = str.match(/(?:₹|Rs\.?|INR)\s*([0-9,]+)/i);
  const capMatch = str.match(/(?:up\s*to|upto|max)\s*(?:₹|Rs\.?|INR)\s*([0-9,]+)/i);
  const minMatch = str.match(/(?:min(?:imum)?(?:\s*order|\s*spend|\s*purchase)?|above|on\s*orders?\s*(?:of|above))\s*(?:₹|Rs\.?|INR)\s*([0-9,]+)/i);

  const minOrder = minMatch ? Number(minMatch[1].replace(/,/g, '')) : 0;
  if (pctMatch) {
    const val = Number(pctMatch[1]);
    const cap = capMatch ? Number(capMatch[1].replace(/,/g, '')) : 1000;
    return { discountType: 'percent', discountValue: val, maxCap: cap, minOrder };
  }
  if (flatMatch) {
    const val = Number(flatMatch[1].replace(/,/g, ''));
    return { discountType: 'flat', discountValue: val, maxCap: val, minOrder };
  }
  return { discountType: 'percent', discountValue: 10, maxCap: 500, minOrder };
}

function isIndianBrand(name, offerObj) {
  const n = String(name || '');
  if (!n || FOREIGN_PATTERN.test(n)) return false;
  const countries = offerObj.countries || offerObj.country || '';
  if (Array.isArray(countries) && countries.length > 0) {
    const hasIndia = countries.some((c) => /india|\bIN\b/i.test(typeof c === 'string' ? c : `${c.name || ''} ${c.code || ''}`));
    if (!hasIndia) return false;
  }
  return true;
}

async function fetchIndianDeals() {
  if (!CUELINKS_API_KEY) {
    throw new Error('CUELINKS_API_KEY is missing.');
  }

  const indiaId = await getIndiaCountryId();

  // 1. Try Cuelinks /offers endpoint first (real coupon codes & titles)
  try {
    const offerParams = { per_page: 100 };
    if (indiaId) offerParams.country_id = indiaId;
    const json = await cuelinksGet('/offers', offerParams);
    const rawOffers = Array.isArray(json.data) ? json.data : Array.isArray(json.offers) ? json.offers : [];

    const indianOffers = rawOffers.filter((o) => {
      const brand = o.campaign?.name || o.campaign_name || o.merchant || o.store_name || '';
      return isIndianBrand(brand, o);
    });

    if (indianOffers.length > 0) {
      console.log(`[INFO] Fetched ${indianOffers.length} live Indian offers from /offers.`);
      return indianOffers.map((o) => {
        const id = `cl_off_${o.id}`;
        const brand = String(o.campaign?.name || o.campaign_name || o.merchant || 'Partner Store').trim();
        const title = String(o.title || o.description || `Exclusive ${brand} Deal`).trim();
        const code = String(o.coupon_code || o.code || 'AUTO-APPLIED').trim().toUpperCase() || 'AUTO-APPLIED';
        const parsed = parseDiscountFromText(`${title} ${o.description || ''}`);
        const rawUrl = o.affiliate_url || o.tracking_url || o.url || '';
        const expRaw = o.end_date || o.expires_at || o.valid_till;
        const expiresAt = expRaw ? new Date(expRaw) : new Date(Date.now() + 14 * 86400_000);
        return {
          id,
          brand,
          category: String(o.categories?.[0]?.name || o.category || 'Shopping').trim(),
          title,
          code,
          discountType: parsed.discountType,
          discountValue: parsed.discountValue,
          maxCap: parsed.maxCap,
          minOrder: parsed.minOrder,
          trackingUrl: attachSubId(rawUrl, `sr_${id}`),
          expiresAt: isNaN(expiresAt.getTime()) ? new Date(Date.now() + 14 * 86400_000).toISOString() : expiresAt.toISOString(),
          active: true,
          updatedAt: new Date().toISOString()
        };
      });
    }
  } catch (err) {
    console.warn('[WARN] /offers failed or needs read:offers scope, falling back to Indian /campaigns:', err.message);
  }

  // 2. Fallback to Indian /campaigns
  const campParams = { access_status: 'open', sort: 'epc_7d', order: 'desc', per_page: 100 };
  if (indiaId) campParams.country_id = indiaId;
  const json = await cuelinksGet('/campaigns', campParams);
  const rawCampaigns = Array.isArray(json.data) ? json.data : [];
  const indianCampaigns = rawCampaigns.filter((c) => isIndianBrand(c.name, c));
  console.log(`[INFO] Fetched ${indianCampaigns.length} Indian campaigns from /campaigns.`);

  return indianCampaigns.map((c) => {
    const id = `cl_${c.id}`;
    const brand = String(c.name || 'Partner Store').trim();
    return {
      id,
      brand,
      category: String(c.categories?.[0]?.name || c.category || 'Shopping').trim(),
      title: String(c.description || `Exclusive ${brand} Cashback & Deals`).slice(0, 110).trim(),
      code: 'AUTO-APPLIED',
      discountType: 'percent',
      discountValue: 10,
      maxCap: 500,
      minOrder: 0,
      trackingUrl: attachSubId(c.tracking_url || c.affiliate_url || '', `sr_${id}`),
      expiresAt: new Date(Date.now() + 14 * 86400_000).toISOString(),
      active: true,
      updatedAt: new Date().toISOString()
    };
  });
}

async function main() {
  const activeCoupons = (await fetchIndianDeals()).filter((o) => o.trackingUrl);

  const cardOffers = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'credit_card_offers.json'), 'utf8')
  ).map((c) => ({
    ...c,
    referralTrackingUrl: attachSubId(c.referralTrackingUrl, `sr_card_${c.id}`)
  }));

  const bankOffers = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'bank_instant_offers.json'), 'utf8')
  ).filter((b) => !b.expiresAt || new Date(b.expiresAt).getTime() > Date.now());

  console.log(`[INFO] Syncing ${activeCoupons.length} Indian deals, ${bankOffers.length} bank promos, ${cardOffers.length} cards.`);

  if (isDryRun) {
    console.log('[DRY-RUN] Sample:', JSON.stringify(activeCoupons[0], null, 2));
    return;
  }

  if (!FIREBASE_SA_JSON) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON.');
  const serviceAccount = JSON.parse(FIREBASE_SA_JSON);
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }

  const db = admin.firestore();
  const batch = db.batch();
  const activeIds = new Set();

  for (const coupon of activeCoupons) {
    activeIds.add(coupon.id);
    batch.set(db.collection('coupons').doc(coupon.id), coupon, { merge: true });
  }
  for (const bank of bankOffers) {
    batch.set(db.collection('bank_instant_offers').doc(bank.id), { ...bank, updatedAt: new Date().toISOString() }, { merge: true });
  }
  for (const card of cardOffers) {
    batch.set(db.collection('credit_cards').doc(card.id), { ...card, updatedAt: new Date().toISOString() }, { merge: true });
  }

  // Purge old foreign/expired deals cleanly
  const existing = await db.collection('coupons').get();
  let purged = 0;
  existing.forEach((doc) => {
    if (!activeIds.has(doc.id)) {
      batch.delete(doc.ref);
      purged += 1;
    }
  });

  batch.set(db.collection('metadata').doc('sync_status'), {
    lastSyncedAt: new Date().toISOString(),
    activeCoupons: activeCoupons.length,
    activeBankPromos: bankOffers.length,
    activeCards: cardOffers.length,
    purgedCoupons: purged
  });

  await batch.commit();
  console.log(`[SUCCESS] Synced ${activeCoupons.length} Indian deals; purged ${purged} old docs.`);
}

main().catch((err) => {
  console.error('[ERROR]', err);
  process.exit(1);
});
