# StackRupee — Saving is Earning (Coupons + Bank Instant + Card Stacking)

Complete starter kit for **StackRupee** (*"Saving is Earning"*), built with **Flutter**, **Firebase Firestore**, **Cuelinks Affiliate API**, and **GitHub Actions** (zero-cost twice-daily automation).

## What's Inside

```text
stackrupee_starter/
├── .github/workflows/daily_sync.yml     # Twice-daily free cron sync (6 AM & 6 PM IST)
├── backend/
│   ├── package.json                     # Node.js 20+ dependencies
│   ├── fetch_daily_deals.mjs            # Syncs coupons, bank promos & card rules -> Firestore
│   ├── bank_instant_offers.json         # Layer 2: Active bank instant sale discount rules
│   └── credit_card_offers.json          # Layer 3: Card cashback rates & referral links
├── flutter_app/
│   ├── pubspec.yaml                     # Flutter dependencies (incl. shared_preferences)
│   └── lib/main.dart                    # Material 3 app with 3-layer stack, local card save & "You Earned ₹X" tracker
└── docs/
    ├── index.html                       # Live GitHub Pages landing page (use for Cuelinks approval!)
    └── privacy-policy.html              # Play Store Privacy Policy (hosted via GitHub Pages)
```

## Step-by-Step Launch Checklist

1. **Create Repo & Turn On GitHub Pages (For Cuelinks Approval):**
   - Push these files to a **Public** GitHub repo named `stackrupee`.
   - Go to **Settings -> Pages -> Source: Deploy from a branch (`main`, `/docs`)**.
   - Your live landing page (`https://<username>.github.io/stackrupee/`) and Privacy Policy (`.../privacy-policy.html`) go live immediately—use this URL when applying to Cuelinks.
2. **Add Secrets for Daily Auto-Sync:**
   - Add `CUELINKS_API_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` under **Settings -> Secrets and variables -> Actions**.
   - Run **Actions -> StackRupee Daily Sync -> Run workflow** to verify your first Firestore sync.
3. **Run Flutter App:**
   - Inside `flutter_app/`, run `flutter create .` (keep the provided `pubspec.yaml` and `lib/main.dart`), add `google-services.json`, set `compileSdk 36` and `targetSdk 36` in `android/app/build.gradle`, and run `flutter pub get && flutter run`.
4. **Google Play Release:**
   - Build `flutter build appbundle --release`, upload `.aab` to **Closed Testing**, complete 14 continuous days with 12+ active testers (personal accounts), and publish to Production.
