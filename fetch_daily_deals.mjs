/**
 * StackRupee Daily Coupons, Bank Offers & Card Sync (v5.4 — Quota-Safe Bundle)
 * -------------------------------------------------------------------
 * Fetches ALL live Cuelinks offers/campaigns (850+ active deals),
 * merges bank_instant_offers.json & credit_card_offers.json, and writes
 * everything into ONE single Firestore document: `metadata/daily_deals_bundle`.
 */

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

function parseDiscountFromTitle(title) {
  const t = String(title || '');
  const pctMatch = t.match(/(\d{1,2})\s*%\s*(?:off|discount|cashback|save)/i);
  if (pctMatch) {
    const pct = Math.min(80, Math.max(5, Number(pctMatch[1])));
    const capMatch = t.match(/(?:up\s*to|max(?:imum)?)\s*(?:rs\.?|inr|₹)\s*(\d[\d,]*)/i);
    const maxCap = capMatch ? Number(capMatch[1].replace(/,/g, '')) : Math.round(pct * 25);
    return { discountType: 'percent', discountValue: pct, maxCap };
  }
  const flatMatch = t.match(/(?:flat|save|off|get|extra)\s*(?:rs\.?|inr|₹)\s*(\d[\d,]*)/i);
  if (flatMatch) {
    const val = Number(flatMatch[1].replace(/,/g, ''));
    if (val > 0 && val <= 15000) return { discountType: 'flat', discountValue: val, maxCap: val };
  }
  return { discountType: 'flat', discountValue: 0, maxCap: 0 };
}

function parseMinOrder(title, rawMin) {
  if (Number(rawMin) > 0) return Number(rawMin);
  const m = String(title || '').match(/(?:min(?:imum)?\s*(?:order|spend|cart|purchase)?|above|orders?\s*(?:of|above))\s*(?:rs\.?|inr|₹)\s*(\d[\d,]*)/i);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}

async function fetchPaginatedCuelinks(endpointPath, extraParams = {}, maxPages = 6) {
  const allItems = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(`https://developers.cuelinks.com/pub_api/v3/${endpointPath}`);
    url.searchParams.set('page', String(page));
    url.searchParams.set('per_page', '200');
    for (const [k, v] of Object.entries(extraParams)) url.searchParams.set(k, String(v));

    const res = await fetch(url, {
      headers: {
        Authorization: `Token ${CUELINKS_API_KEY}`,
        Accept: 'application/json'
      }
    });
    if (!res.ok) {
      if (page === 1) throw new Error(`Cuelinks ${endpointPath} failed with HTTP ${res.status}`);
      break;
    }
    const json = await res.json();
    const rows = Array.isArray(json.data) ? json.data : [];
    allItems.push(...rows);

    const nextPage = json.meta && json.meta.next_page;
    if (!nextPage || rows.length === 0) break;
  }
  return allItems;
}

async function fetchAllCuelinksOffers() {
  if (!CUELINKS_API_KEY) {
    console.warn('[WARN] CUELINKS_API_KEY not set — dry-run sample mode.');
    return [];
  }
  try {
    const offers = await fetchPaginatedCuelinks('offers', {}, 6);
    if (offers.length > 0) {
      console.log(`[INFO] Fetched ${offers.length} live offers from Cuelinks v3 /offers.`);
      return offers;
    }
  } catch (err) {
    console.warn(`[WARN] /offers unavailable (${err.message}); falling back to /campaigns.`);
  }
  const campaigns = await fetchPaginatedCuelinks('campaigns', { access_status: 'open', sort: 'epc_7d', order: 'desc' }, 6);
  console.log(`[INFO] Fetched ${campaigns.length} open campaigns from Cuelinks v3 /campaigns.`);
  return campaigns;
}

function normalizeOffer(raw) {
  const id = `cl_${raw.id}`;
  const brand = String(raw.campaign_name || (raw.campaign && raw.campaign.name) || raw.name || 'Partner Store').trim();
  const title = String(raw.title || raw.description || `Exclusive ${brand} Offer`).trim().slice(0, 140);
  const rawCat = Array.isArray(raw.categories) && raw.categories.length > 0
    ? (typeof raw.categories[0] === 'string' ? raw.categories[0] : raw.categories[0].name)
    : raw.category;
  const rawUrl = String(raw.url || raw.affiliate_url || raw.tracking_url || '').trim();
  const expiresAtStr = raw.end_date || raw.expires_at || '';
  const expiresMs = expiresAtStr ? new Date(expiresAtStr).getTime() : Date.now() + 14 * 86400_000;
  const active = Number.isNaN(expiresMs) ? true : expiresMs > Date.now();

  const parsed = parseDiscountFromTitle(title);
  const discountType = raw.discount_type === 'percent' ? 'percent' : (raw.discount_type === 'flat' ? 'flat' : parsed.discountType);
  const discountValue = Number(raw.discount_value) > 0 ? Number(raw.discount_value) : parsed.discountValue;
  const maxCap = Number(raw.max_cap) > 0 ? Number(raw.max_cap) : (parsed.maxCap || discountValue);
  const minOrder = parseMinOrder(title, raw.min_order);

  return {
    id,
    brand,
    category: String(rawCat || 'Shopping').trim(),
    title,
    code: String(raw.coupon_code || raw.code || 'AUTO-APPLIED').trim().toUpperCase() || 'AUTO-APPLIED',
    discountType,
    discountValue,
    maxCap,
    minOrder,
    trackingUrl: attachSubId(rawUrl, `sr_coupon_${id}`),
    active
  };
}

function safeReadJson(filename) {
  const fullPath = path.join(__dirname, filename);
  if (!fs.existsSync(fullPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function trimToByteBudget(items, maxBytes) {
  let list = items.slice();
  let json = JSON.stringify(list);
  while (Buffer.byteLength(json, 'utf8') > maxBytes && list.length > 50) {
    list = list.slice(0, Math.floor(list.length * 0.85));
    json = JSON.stringify(list);
  }
  return { list, json };
}

async function main() {
  const rawItems = await fetchAllCuelinksOffers();
  const seen = new Set();
  const activeCoupons = [];
  for (const raw of rawItems) {
    const norm = normalizeOffer(raw);
    if (!norm.active || !norm.trackingUrl || seen.has(norm.id)) continue;
    seen.add(norm.id);
    const { active: _a, ...compact } = norm;
    activeCoupons.push(compact);
  }

  const cardOffers = safeReadJson('credit_card_offers.json').map((c) => ({
    ...c,
    referralTrackingUrl: c.referralTrackingUrl ? attachSubId(c.referralTrackingUrl, `sr_card_${c.id}`) : ''
  }));

  const bankOffers = safeReadJson('bank_instant_offers.json').filter(
    (b) => !b.expiresAt || new Date(b.expiresAt).getTime() > Date.now()
  );

  const { list: bundledCoupons, json: couponsJson } = trimToByteBudget(activeCoupons, 780_000);
  const banksJson = JSON.stringify(bankOffers);
  const cardsJson = JSON.stringify(cardOffers);

  console.log(
    `[INFO] Prepared bundle: ${bundledCoupons.length} coupons (${(Buffer.byteLength(couponsJson) / 1024).toFixed(1)} KB), ${bankOffers.length} bank promos, ${cardOffers.length} cards.`
  );

  if (isDryRun) {
    console.log('[DRY-RUN] Skipping Firestore write.');
    return;
  }

  if (!FIREBASE_SA_JSON) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.');
  }

  const serviceAccount = JSON.parse(FIREBASE_SA_JSON);
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }

  const db = admin.firestore();
  const nowIso = new Date().toISOString();

  // Quota-safe write: 0 reads, only 2 writes total!
  await db.collection('metadata').doc('daily_deals_bundle').set({
    updatedAt: nowIso,
    count: bundledCoupons.length,
    couponsJson,
    banksJson,
    cardsJson
  });

  await db.collection('metadata').doc('sync_status').set({
    lastSyncedAt: nowIso,
    activeCoupons: bundledCoupons.length,
    activeBankPromos: bankOffers.length,
    activeCards: cardOffers.length,
    bundleMode: 'v5.4-single-doc'
  });

  console.log(
    `[SUCCESS] Synced ${bundledCoupons.length} coupons + ${bankOffers.length} bank promos + ${cardOffers.length} cards in 2 Firestore writes (0 reads).`
  );
}

main().catch((err) => {
  console.error('[ERROR]', err);
  process.exit(1);
});
