import fs from 'node:fs';
import admin from 'firebase-admin';

const CUELINKS_API_KEY = process.env.CUELINKS_API_KEY;
const SERVICE_ACCOUNT_RAW = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

if (!CUELINKS_API_KEY || !SERVICE_ACCOUNT_RAW) {
  console.error('Missing CUELINKS_API_KEY or FIREBASE_SERVICE_ACCOUNT_JSON');
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(JSON.parse(SERVICE_ACCOUNT_RAW)),
});
const db = admin.firestore();

const FOREIGN_BLOCKLIST = /\b(uk|usa|us|australia|canada|germany|france|europe|singapore|uae|dubai|malaysia|philippines|indonesia|lebara|autodoc)\b/i;

async function cuelinksGet(path) {
  const res = await fetch(`https://www.cuelinks.com/api/v2${path}`, {
    headers: { Authorization: `Token token=${CUELINKS_API_KEY}` },
  });
  if (!res.ok) throw new Error(`Cuelinks HTTP ${res.status} on ${path}`);
  return res.json();
}

function parseOfferDiscount(title = '', desc = '') {
  const text = `${title} ${desc}`;
  const flatMatch = text.match(/(?:flat|save|off\s+of|rs\.?|₹)\s*₹?\s*(\d{2,5})/i);
  const pctMatch = text.match(/(\d{1,2})\s*%/);
  const minMatch = text.match(/min(?:imum)?(?:\s+order|\s+cart|\s+spend)?\s*(?:of\s*)?(?:rs\.?|₹)?\s*(\d{2,6})/i);
  const capMatch = text.match(/(?:up\s*to|max(?:imum)?)\s*(?:rs\.?|₹)?\s*(\d{2,5})/i);

  if (pctMatch) {
    const val = Math.min(90, Number(pctMatch[1]) || 10);
    return {
      discountType: 'percent',
      discountValue: val,
      maxCap: capMatch ? Number(capMatch[1]) : 500,
      minOrder: minMatch ? Number(minMatch[1]) : 0,
    };
  }
  const flat = flatMatch ? Number(flatMatch[1]) : 100;
  return {
    discountType: 'flat',
    discountValue: Math.min(5000, flat || 100),
    maxCap: Math.min(5000, flat || 100),
    minOrder: minMatch ? Number(minMatch[1]) : 0,
  };
}

async function commitInChunks(collectionName, items, idKey = 'id') {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const batch = db.batch();
    for (const item of items.slice(i, i + CHUNK_SIZE)) {
      const docId = String(item[idKey]).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
      batch.set(db.collection(collectionName).doc(docId), item, { merge: true });
    }
    await batch.commit();
  }
}

async function run() {
  let indiaId = 252;
  try {
    const countries = await cuelinksGet('/countries.json');
    const india = (countries.countries || []).find((c) => /india/i.test(c.name));
    if (india?.id) indiaId = india.id;
  } catch (e) {
    console.warn('Country lookup fallback to India ID 252:', e.message);
  }

  const offersMap = new Map();
  const MAX_PAGES = 7;
  const TARGET_DEALS = 550;

  for (let page = 1; page <= MAX_PAGES && offersMap.size < TARGET_DEALS; page++) {
    try {
      const data = await cuelinksGet(`/offers.json?country_id=${indiaId}&per_page=100&page=${page}`);
      const list = data.offers || [];
      if (list.length === 0) break;

      for (const o of list) {
        const brand = (o.campaign || o.merchant || '').trim();
        const title = (o.title || `Exclusive ${brand} Offer`).trim();
        const url = o.affiliate_url || o.url || '';
        if (!brand || !url || FOREIGN_BLOCKLIST.test(brand)) continue;

        const id = `cl_${o.id || offersMap.size + 1}`;
        const parsed = parseOfferDiscount(title, o.description || '');
        const category = (Array.isArray(o.categories) && o.categories[0]) ? String(o.categories[0]) : 'Shopping';

        offersMap.set(id, {
          id,
          brand,
          category,
          title,
          code: (o.coupon_code && o.coupon_code.trim()) ? o.coupon_code.trim() : 'AUTO-APPLIED',
          discountType: parsed.discountType,
          discountValue: parsed.discountValue,
          maxCap: parsed.maxCap,
          minOrder: parsed.minOrder,
          trackingUrl: url,
          logoUrl: o.image_url || '',
          updatedAt: new Date().toISOString(),
        });
        if (offersMap.size >= TARGET_DEALS) break;
      }
      console.log(`Page ${page}: collected ${offersMap.size} Indian deals so far`);
    } catch (err) {
      console.warn(`Stopped on page ${page}:`, err.message);
      break;
    }
  }

  const finalOffers = Array.from(offersMap.values());
  if (finalOffers.length > 0) {
    await commitInChunks('coupons', finalOffers, 'id');
  }

  if (fs.existsSync('bank_instant_offers.json')) {
    const banks = JSON.parse(fs.readFileSync('bank_instant_offers.json', 'utf8'));
    if (Array.isArray(banks) && banks.length) await commitInChunks('bank_instant_offers', banks, 'id');
  }
  if (fs.existsSync('credit_card_offers.json')) {
    const cards = JSON.parse(fs.readFileSync('credit_card_offers.json', 'utf8'));
    if (Array.isArray(cards) && cards.length) await commitInChunks('credit_cards', cards, 'id');
  }

  await db.collection('metadata').doc('sync_status').set({
    lastSyncedAt: new Date().toISOString(),
    totalOffers: finalOffers.length,
    source: 'Cuelinks India Multi-Page',
  }, { merge: true });

  console.log(`Synced ${finalOffers.length} Indian deals successfully.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
