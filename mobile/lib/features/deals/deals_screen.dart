import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../core/utils/money_formatter.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class DealsScreen extends ConsumerStatefulWidget {
  const DealsScreen({super.key});

  @override
  ConsumerState<DealsScreen> createState() => _DealsScreenState();
}

class _DealsScreenState extends ConsumerState<DealsScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  List<CouponOffer> _coupons = [];
  List<BranchProduct> _favourites = [];
  List<ReceiptRecord> _receipts = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 3, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = ref.read(apiClientProvider);
    final branchId = ref.read(shoppingProvider).selectedBranch?.id;
    try {
      final results = await Future.wait([
        branchId != null ? api.getBranchCoupons(branchId) : Future.value(<CouponOffer>[]),
        api.getFavourites(branchId: branchId),
        api.getReceipts(),
      ]);
      if (mounted) {
        setState(() {
          _coupons = results[0] as List<CouponOffer>;
          _favourites = results[1] as List<BranchProduct>;
          _receipts = results[2] as List<ReceiptRecord>;
        });
      }
    } catch (_) {
      // ignore offline
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final settings = ref.watch(settingsProvider);
    final s = settings.strings;
    final branchId = ref.watch(shoppingProvider).selectedBranch?.id;

    return Scaffold(
      appBar: AppBar(
        title: Text(s.tabDeals),
        bottom: TabBar(
          controller: _tabs,
          tabs: const [
            Tab(text: 'Coupons'),
            Tab(text: 'Favourites'),
            Tab(text: 'Buy Again'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : TabBarView(
              controller: _tabs,
              children: [
                // 1. Deals & Coupons
                ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Text(
                        s.couponTillNotice,
                        style: const TextStyle(fontSize: 12.5, color: SmartCartColors.slateText),
                      ),
                    ),
                    if (_coupons.isEmpty) const Text('No active deals for this branch right now.'),
                    ..._coupons.map(
                      (c) => Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          leading: const Icon(Icons.local_offer_rounded, color: SmartCartColors.gold),
                          title: Text(c.code, style: const TextStyle(fontWeight: FontWeight.w900)),
                          subtitle: Text(c.localizedTitle(settings.languageCode)),
                          trailing: ElevatedButton(
                            onPressed: ref.read(shoppingProvider).cart == null
                                ? null
                                : () async {
                                    try {
                                      await ref.read(shoppingProvider.notifier).applyCoupon(c.code);
                                      if (mounted) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          SnackBar(content: Text('Applied ${c.code}')),
                                        );
                                      }
                                    } catch (e) {
                                      if (mounted) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(SnackBar(content: Text(e.toString())));
                                      }
                                    }
                                  },
                            child: const Text('Apply'),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                // 2. Favourites
                ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (_favourites.isEmpty) const Text('No saved favourite items yet.'),
                    ..._favourites.map(
                      (p) => Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w800)),
                          subtitle: Text(MoneyFormatter.formatKes(p.finalPrice)),
                          trailing: ElevatedButton(
                            onPressed: () async {
                              try {
                                final res = await ref
                                    .read(shoppingProvider.notifier)
                                    .scanAndAddBarcode(p.barcode);
                                if (mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        res.queuedOffline
                                            ? 'Queued offline: ${p.name}'
                                            : 'Added ${p.name} to cart',
                                      ),
                                    ),
                                  );
                                }
                              } catch (e) {
                                if (mounted) {
                                  ScaffoldMessenger.of(context)
                                      .showSnackBar(SnackBar(content: Text(e.toString())));
                                }
                              }
                            },
                            child: const Text('Add to cart'),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                // 3. Past Receipts & Buy Again
                ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (_receipts.isEmpty) const Text('No completed receipts yet.'),
                    ..._receipts.map(
                      (r) => Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text('${r.branchName} • ${r.shortCode}',
                              style: const TextStyle(fontWeight: FontWeight.w800)),
                          subtitle: Text('${r.itemCount} items • ${MoneyFormatter.formatKes(r.finalTotal)}'),
                          trailing: OutlinedButton(
                            onPressed: branchId == null
                                ? null
                                : () async {
                                    try {
                                      await ref
                                          .read(apiClientProvider)
                                          .buyAgain(cartId: r.cartId, branchId: branchId);
                                      if (mounted) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          const SnackBar(content: Text('Buy Again list created in Lists tab.')),
                                        );
                                      }
                                    } catch (e) {
                                      if (mounted) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(SnackBar(content: Text(e.toString())));
                                      }
                                    }
                                  },
                            child: const Text('Buy again'),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
    );
  }
}
