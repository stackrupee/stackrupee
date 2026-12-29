import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const StackRupeeApp());
}

class CouponOffer {
  final String id;
  final String brand;
  final String category;
  final String title;
  final String code;
  final String discountType;
  final double discountValue;
  final double maxCap;
  final double minOrder;
  final String trackingUrl;

  const CouponOffer({
    required this.id,
    required this.brand,
    required this.category,
    required this.title,
    required this.code,
    required this.discountType,
    required this.discountValue,
    required this.maxCap,
    required this.minOrder,
    required this.trackingUrl,
  });

  double calculateDiscount(double cartAmount) {
    if (cartAmount < minOrder) return 0;
    if (discountType == 'percent') {
      final raw = (cartAmount * discountValue) / 100.0;
      return maxCap > 0 ? (raw > maxCap ? maxCap : raw) : raw;
    }
    return discountValue > cartAmount ? cartAmount : discountValue;
  }
}

class BankInstantOffer {
  final String id;
  final String bank;
  final String brand;
  final double discountPercent;
  final double maxCap;
  final double minOrder;
  final String label;

  const BankInstantOffer({
    required this.id,
    required this.bank,
    required this.brand,
    required this.discountPercent,
    required this.maxCap,
    required this.minOrder,
    required this.label,
  });

  double calculateInstantDiscount(double amountAfterCoupon) {
    if (amountAfterCoupon < minOrder) return 0;
    final raw = (amountAfterCoupon * discountPercent) / 100.0;
    return raw > maxCap ? maxCap : raw;
  }
}

class CreditCardBenefit {
  final String id;
  final String cardName;
  final String bank;
  final double cashbackPercent;
  final double maxCap;
  final List<String> eligibleBrands;
  final String referralUrl;

  const CreditCardBenefit({
    required this.id,
    required this.cardName,
    required this.bank,
    required this.cashbackPercent,
    required this.maxCap,
    required this.eligibleBrands,
    required this.referralUrl,
  });

  double calculateCardCashback(String brand, double finalPayable) {
    if (!eligibleBrands.contains(brand)) return 0;
    final effRate = (id == 'card-hdfc-swiggy' && brand != 'Swiggy') ? 5.0 : cashbackPercent;
    final raw = (finalPayable * effRate) / 100.0;
    return raw > maxCap ? maxCap : raw;
  }
}

class StackBreakdown {
  final CreditCardBenefit? card;
  final double couponSavings;
  final double bankInstantSavings;
  final double cardCashbackSavings;

  const StackBreakdown({
    required this.card,
    required this.couponSavings,
    required this.bankInstantSavings,
    required this.cardCashbackSavings,
  });

  double get totalSavings => couponSavings + bankInstantSavings + cardCashbackSavings;
}

class StackRupeeApp extends StatelessWidget {
  const StackRupeeApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'StackRupee',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorSchemeSeed: const Color(0xFF4F46E5),
        scaffoldBackgroundColor: const Color(0xFFF8FAFC),
      ),
      home: const StackHomeScreen(),
    );
  }
}

class StackHomeScreen extends StatefulWidget {
  const StackHomeScreen({super.key});

  @override
  State<StackHomeScreen> createState() => _StackHomeScreenState();
}

class _StackHomeScreenState extends State<StackHomeScreen> {
  static const _kOwnedCardsKey = 'sr_owned_card_ids';
  static const _kEarnedSavingsKey = 'sr_earned_via_savings';

  final TextEditingController _cartController = TextEditingController(text: '4000');
  Set<String> _ownedCardIds = {'card-sbi-cashback'};
  double _totalEarnedViaSavings = 0;
  String _selectedBrand = 'All';

  final List<CouponOffer> _offers = const [
    CouponOffer(
      id: 'cl_4821',
      brand: 'Flipkart',
      category: 'Shopping',
      title: 'Flat ₹500 Off on Fashion & Electronics',
      code: 'FLPSAVE500',
      discountType: 'flat',
      discountValue: 500,
      maxCap: 500,
      minOrder: 2499,
      trackingUrl: 'https://clnk.in/example-flipkart?subid=sr_coupon_cl_4821',
    ),
    CouponOffer(
      id: 'cl_7310',
      brand: 'Amazon',
      category: 'Shopping',
      title: 'Flat ₹350 Off on Home & Kitchen Essentials',
      code: 'AMZHOME350',
      discountType: 'flat',
      discountValue: 350,
      maxCap: 350,
      minOrder: 1999,
      trackingUrl: 'https://clnk.in/example-amazon?subid=sr_coupon_cl_7310',
    ),
    CouponOffer(
      id: 'cl_5102',
      brand: 'Myntra',
      category: 'Fashion',
      title: 'Extra 20% Off up to ₹600 on Select Styles',
      code: 'MYNTRA20',
      discountType: 'percent',
      discountValue: 20,
      maxCap: 600,
      minOrder: 1999,
      trackingUrl: 'https://clnk.in/example-myntra?subid=sr_coupon_cl_5102',
    ),
    CouponOffer(
      id: 'cl_6204',
      brand: 'Swiggy',
      category: 'Food & Dining',
      title: '60% Off up to ₹120 on Partner Restaurants',
      code: 'SWIGGY60',
      discountType: 'percent',
      discountValue: 60,
      maxCap: 120,
      minOrder: 199,
      trackingUrl: 'https://clnk.in/example-swiggy?subid=sr_coupon_cl_6204',
    ),
  ];

  final List<BankInstantOffer> _bankPromos = const [
    BankInstantOffer(
      id: 'bank-hdfc-flipkart-10',
      bank: 'HDFC Bank',
      brand: 'Flipkart',
      discountPercent: 10,
      maxCap: 1500,
      minOrder: 3000,
      label: '10% HDFC Instant Sale Discount',
    ),
    BankInstantOffer(
      id: 'bank-icici-amazon-10',
      bank: 'ICICI Bank',
      brand: 'Amazon',
      discountPercent: 10,
      maxCap: 1250,
      minOrder: 2500,
      label: '10% ICICI Instant Sale Discount',
    ),
    BankInstantOffer(
      id: 'bank-sbi-myntra-10',
      bank: 'SBI Card',
      brand: 'Myntra',
      discountPercent: 10,
      maxCap: 1000,
      minOrder: 2000,
      label: '10% SBI Card Instant Discount',
    ),
    BankInstantOffer(
      id: 'bank-axis-swiggy-15',
      bank: 'Axis Bank',
      brand: 'Swiggy',
      discountPercent: 15,
      maxCap: 150,
      minOrder: 499,
      label: '15% Axis Instant Discount',
    ),
  ];

  final List<CreditCardBenefit> _cards = const [
    CreditCardBenefit(
      id: 'card-sbi-cashback',
      cardName: 'SBI Cashback',
      bank: 'SBI Card',
      cashbackPercent: 5,
      maxCap: 5000,
      eligibleBrands: ['Amazon', 'Flipkart', 'Myntra', 'Swiggy'],
      referralUrl: 'https://clnk.in/REPLACE_WITH_YOUR_SBI_CARD_LINK?subid=sr_card_sbi',
    ),
    CreditCardBenefit(
      id: 'card-hdfc-swiggy',
      cardName: 'Swiggy HDFC',
      bank: 'HDFC Bank',
      cashbackPercent: 10,
      maxCap: 1500,
      eligibleBrands: ['Swiggy', 'Flipkart', 'Amazon', 'Myntra'],
      referralUrl: 'https://clnk.in/REPLACE_WITH_YOUR_HDFC_SWIGGY_LINK?subid=sr_card_hdfc',
    ),
    CreditCardBenefit(
      id: 'card-axis-flipkart',
      cardName: 'Flipkart Axis',
      bank: 'Axis Bank',
      cashbackPercent: 5,
      maxCap: 4000,
      eligibleBrands: ['Flipkart', 'Myntra', 'Swiggy'],
      referralUrl: 'https://clnk.in/REPLACE_WITH_YOUR_AXIS_FLIPKART_LINK?subid=sr_card_axis',
    ),
    CreditCardBenefit(
      id: 'card-icici-amazon',
      cardName: 'Amazon Pay ICICI',
      bank: 'ICICI Bank',
      cashbackPercent: 5,
      maxCap: 5000,
      eligibleBrands: ['Amazon'],
      referralUrl: 'https://clnk.in/REPLACE_WITH_YOUR_ICICI_LINK?subid=sr_card_icici',
    ),
  ];

  @override
  void initState() {
    super.initState();
    _loadLocalPrefs();
  }

  Future<void> _loadLocalPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    final savedCards = prefs.getStringList(_kOwnedCardsKey);
    final savedEarned = prefs.getDouble(_kEarnedSavingsKey) ?? 0;
    if (mounted) {
      setState(() {
        if (savedCards != null) _ownedCardIds = savedCards.toSet();
        _totalEarnedViaSavings = savedEarned;
      });
    }
  }

  Future<void> _saveOwnedCards() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(_kOwnedCardsKey, _ownedCardIds.toList());
  }

  Future<void> _recordEarnedSavings(double amount) async {
    if (amount <= 0) return;
    final prefs = await SharedPreferences.getInstance();
    final nextTotal = _totalEarnedViaSavings + amount;
    await prefs.setDouble(_kEarnedSavingsKey, nextTotal);
    if (mounted) {
      setState(() => _totalEarnedViaSavings = nextTotal);
    }
  }

  StackBreakdown _evaluateStack(CouponOffer offer, double cartAmount, CreditCardBenefit? card) {
    final couponSave = offer.calculateDiscount(cartAmount);
    final afterCoupon = (cartAmount - couponSave).clamp(0.0, double.infinity);

    double bankInstantSave = 0;
    if (card != null) {
      for (final promo in _bankPromos) {
        if (promo.brand == offer.brand && promo.bank == card.bank) {
          final s = promo.calculateInstantDiscount(afterCoupon);
          if (s > bankInstantSave) bankInstantSave = s;
        }
      }
    }

    final payableAfterBank = (afterCoupon - bankInstantSave).clamp(0.0, double.infinity);
    final cardCashbackSave = card != null ? card.calculateCardCashback(offer.brand, payableAfterBank) : 0.0;

    return StackBreakdown(
      card: card,
      couponSavings: couponSave,
      bankInstantSavings: bankInstantSave,
      cardCashbackSavings: cardCashbackSave,
    );
  }

  StackBreakdown _bestStackFromPool(CouponOffer offer, double cartAmount, Iterable<CreditCardBenefit> pool) {
    StackBreakdown best = _evaluateStack(offer, cartAmount, null);
    for (final card in pool) {
      final candidate = _evaluateStack(offer, cartAmount, card);
      if (candidate.totalSavings > best.totalSavings) best = candidate;
    }
    return best;
  }

  Future<void> _openExternalUrl(String url, {String? copyCode, String? toastLabel, double logSavings = 0}) async {
    if (copyCode != null && copyCode.isNotEmpty) {
      await Clipboard.setData(ClipboardData(text: copyCode));
    }
    if (logSavings > 0) {
      await _recordEarnedSavings(logSavings);
    }
    if (mounted && toastLabel != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(toastLabel)));
    }
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cartAmount = double.tryParse(_cartController.text.trim()) ?? 0;
    final brands = ['All', ..._offers.map((e) => e.brand).toSet()];
    final filtered = _selectedBrand == 'All'
        ? _offers
        : _offers.where((o) => o.brand == _selectedBrand).toList();

    final ownedCards = _cards.where((c) => _ownedCardIds.contains(c.id)).toList();
    final unownedCards = _cards.where((c) => !_ownedCardIds.contains(c.id)).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('StackRupee', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 20)),
            Text('Saving is Earning · 3-Layer Deal Stacker', style: TextStyle(fontSize: 11, color: Colors.black54)),
          ],
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // "Saving is Earning" Personal Earnings Tracker Banner
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [Color(0xFF312E81), Color(0xFF4F46E5)]),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('YOUR EARNINGS VIA SMART SAVINGS',
                        style: TextStyle(color: Colors.white70, fontSize: 10, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    Text('₹${_totalEarnedViaSavings.round()}',
                        style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w900)),
                    const Text('Saved locally · No login required',
                        style: TextStyle(color: Colors.white70, fontSize: 11)),
                  ],
                ),
                const Icon(Icons.savings_rounded, color: Colors.amberAccent, size: 40),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Cart & Auto-Saved Card Selector
          Card(
            elevation: 0,
            color: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: Colors.grey.shade200),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('3-Layer Savings Calculator', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _cartController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Planned Cart Amount (₹)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  const SizedBox(height: 12),
                  const Text('My Cards (auto-remembered on this phone):',
                      style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: _cards.map((card) {
                      final selected = _ownedCardIds.contains(card.id);
                      return FilterChip(
                        label: Text(card.cardName),
                        selected: selected,
                        onSelected: (val) {
                          setState(() {
                            if (val) {
                              _ownedCardIds.add(card.id);
                            } else {
                              _ownedCardIds.remove(card.id);
                            }
                          });
                          _saveOwnedCards();
                        },
                      );
                    }).toList(),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Brand Filter Chips
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: brands.map((brand) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(brand),
                    selected: _selectedBrand == brand,
                    onSelected: (_) => setState(() => _selectedBrand = brand),
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 12),

          // 3-Layer Deal Cards
          ...filtered.map((offer) {
            final bestOwned = _bestStackFromPool(offer, cartAmount, ownedCards);
            final bestUnowned = _bestStackFromPool(offer, cartAmount, unownedCards);
            final extraPotential = bestUnowned.totalSavings - bestOwned.totalSavings;
            final effectivePrice = (cartAmount - bestOwned.totalSavings).clamp(0.0, double.infinity);

            return Card(
              elevation: 0,
              margin: const EdgeInsets.only(bottom: 14),
              color: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(color: Colors.grey.shade200),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(offer.brand, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: Colors.green.shade50,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Text(
                            'Earn ₹${bestOwned.totalSavings.round()}',
                            style: TextStyle(color: Colors.green.shade800, fontWeight: FontWeight.bold, fontSize: 12),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(offer.title, style: const TextStyle(fontSize: 14)),
                    const SizedBox(height: 10),

                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('1. Coupon (${offer.code}): ₹${bestOwned.couponSavings.round()}',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                          Text('2. Bank Instant (${bestOwned.card?.bank ?? "None"}): ₹${bestOwned.bankInstantSavings.round()}',
                              style: const TextStyle(fontSize: 12)),
                          Text('3. Card Cashback (${bestOwned.card?.cardName ?? "None"}): ₹${bestOwned.cardCashbackSavings.round()}',
                              style: const TextStyle(fontSize: 12)),
                          const Divider(height: 12),
                          Text('Effective Price: ₹${effectivePrice.round()} (on ₹${cartAmount.round()} cart)',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF312E81))),
                        ],
                      ),
                    ),

                    if (bestUnowned.card != null && extraPotential >= 50) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(
                          color: Colors.amber.shade50,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: Colors.amber.shade300),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Earn ₹${extraPotential.round()} more on this cart with ${bestUnowned.card!.cardName}',
                                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Colors.amber.shade900),
                              ),
                            ),
                            TextButton(
                              onPressed: () => _openExternalUrl(
                                bestUnowned.card!.referralUrl,
                                toastLabel: 'Opening ${bestUnowned.card!.cardName} partner page...',
                              ),
                              child: const Text('Apply →', style: TextStyle(fontWeight: FontWeight.bold)),
                            ),
                          ],
                        ),
                      ),
                    ],

                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () => _openExternalUrl(
                          offer.trackingUrl,
                          copyCode: offer.code,
                          toastLabel: 'Copied ${offer.code} — opening ${offer.brand}!',
                          logSavings: bestOwned.totalSavings,
                        ),
                        icon: const Icon(Icons.copy_rounded, size: 18),
                        label: Text('Copy ${offer.code} & Open ${offer.brand}'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),

          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Text(
              'Disclosure: StackRupee is 100% free and never asks for credit card numbers or bank logins. We may earn an affiliate commission when you shop or apply for a card through partner links, at no extra cost to you.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
            ),
          ),
        ],
      ),
    );
  }
}
