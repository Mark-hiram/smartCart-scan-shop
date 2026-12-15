import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../core/utils/money_formatter.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';
import '../../widgets/app_chrome.dart';

class ScanScreen extends ConsumerStatefulWidget {
  const ScanScreen({super.key, this.enableCameraScanner = true});

  /// Can be disabled cleanly in widget tests running without platform camera channels.
  final bool enableCameraScanner;

  @override
  ConsumerState<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends ConsumerState<ScanScreen> {
  MobileScannerController? _scannerCtrl;
  final _manualBarcodeCtrl = TextEditingController();
  final _searchCtrl = TextEditingController();
  bool _torchOn = false;
  bool _busy = false;
  String? _lastHandledBarcode;
  DateTime _lastScanAt = DateTime.fromMillisecondsSinceEpoch(0);
  List<BranchProduct> _searchResults = [];
  String? _missingBarcode;

  @override
  void initState() {
    super.initState();
    if (widget.enableCameraScanner) {
      _scannerCtrl = MobileScannerController(
        formats: const [
          BarcodeFormat.ean13,
          BarcodeFormat.ean8,
          BarcodeFormat.upcA,
          BarcodeFormat.upcE,
          BarcodeFormat.code128,
        ],
      );
    }
  }

  @override
  void dispose() {
    _scannerCtrl?.dispose();
    _manualBarcodeCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _handleBarcode(String rawBarcode) async {
    final code = rawBarcode.trim();
    if (code.isEmpty || _busy) return;
    setState(() {
      _busy = true;
      _missingBarcode = null;
    });

    try {
      final result = await ref.read(shoppingProvider.notifier).scanAndAddBarcode(code);
      if (!mounted) return;
      if (result.notFound) {
        setState(() => _missingBarcode = code);
      } else if (result.queuedOffline) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Queued offline: $code (estimated until synced)')),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Added: ${ref.read(shoppingProvider).lastScannedName ?? code}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _runSearch(String query) async {
    final branch = ref.read(shoppingProvider).selectedBranch;
    if (branch == null || query.trim().length < 2) {
      setState(() => _searchResults = []);
      return;
    }
    try {
      final list = await ref.read(apiClientProvider).searchProducts(
            branchId: branch.id,
            query: query,
          );
      if (mounted) setState(() => _searchResults = list);
    } catch (_) {
      if (mounted) setState(() => _searchResults = []);
    }
  }

  Future<void> _showTellShopDialog(String barcode) async {
    final s = ref.read(settingsProvider).strings;
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.tellTheShop),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Barcode: $barcode', style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            TextField(
              controller: noteCtrl,
              maxLength: 200,
              decoration: InputDecoration(labelText: s.optionalNote),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(s.tellTheShop)),
        ],
      ),
    );
    if (ok == true) {
      try {
        await ref.read(apiClientProvider).reportMissingBarcode(
              barcode: barcode,
              note: noteCtrl.text,
            );
        if (mounted) {
          setState(() => _missingBarcode = null);
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Reported missing item to this branch.')),
          );
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    noteCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;
    final shopping = ref.watch(shoppingProvider);
    final branch = shopping.selectedBranch;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(s.tabScan, style: const TextStyle(fontWeight: FontWeight.w800)),
            if (branch != null)
              Text(
                '${shopping.selectedSupermarket?.name ?? ''} • ${branch.name}',
                style: const TextStyle(fontSize: 12, color: SmartCartColors.slateText),
              ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.compare_arrows_rounded),
            tooltip: s.priceCheck,
            onPressed: () => context.push('/price-check'),
          ),
          IconButton(
            icon: const Icon(Icons.storefront_outlined),
            tooltip: s.selectStoreTitle,
            onPressed: () => context.go('/stores'),
          ),
        ],
      ),
      body: Column(
        children: [
          if (shopping.isOffline || shopping.pendingOfflineCount > 0)
            OfflineQueueBanner(
              strings: s,
              pendingCount: shopping.pendingOfflineCount,
              isSyncing: shopping.isSyncing,
              onSyncTap: () => ref.read(shoppingProvider.notifier).syncOfflineQueue(),
            ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (widget.enableCameraScanner && _scannerCtrl != null)
                  SizedBox(
                    height: 210,
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(18),
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          MobileScanner(
                            controller: _scannerCtrl!,
                            onDetect: (capture) {
                              final now = DateTime.now();
                              if (capture.barcodes.isEmpty) return;
                              final val = capture.barcodes.first.rawValue;
                              if (val == null || val.isEmpty) return;
                              if (val == _lastHandledBarcode &&
                                  now.difference(_lastScanAt) < const Duration(seconds: 3)) {
                                return;
                              }
                              _lastHandledBarcode = val;
                              _lastScanAt = now;
                              _handleBarcode(val);
                            },
                          ),
                          Positioned(
                            right: 10,
                            bottom: 10,
                            child: Semantics(
                              button: true,
                              label: s.torchToggle,
                              child: FloatingActionButton.small(
                                heroTag: 'torch_fab',
                                onPressed: () {
                                  _scannerCtrl?.toggleTorch();
                                  setState(() => _torchOn = !_torchOn);
                                },
                                backgroundColor: SmartCartColors.navyDark.withOpacity(0.85),
                                child: Icon(
                                  _torchOn ? Icons.flash_on_rounded : Icons.flash_off_rounded,
                                  color: SmartCartColors.gold,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  Container(
                    height: 110,
                    decoration: BoxDecoration(
                      color: SmartCartColors.navyDark,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    alignment: Alignment.center,
                    child: const Text(
                      'Camera preview paused — enter barcode or search below',
                      style: TextStyle(color: Colors.white70),
                    ),
                  ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _manualBarcodeCtrl,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          labelText: s.manualBarcode,
                          hintText: '6161100001014',
                        ),
                        onSubmitted: (v) {
                          _handleBarcode(v);
                          _manualBarcodeCtrl.clear();
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    ElevatedButton.icon(
                      onPressed: _busy
                          ? null
                          : () {
                              final v = _manualBarcodeCtrl.text;
                              _manualBarcodeCtrl.clear();
                              _handleBarcode(v);
                            },
                      icon: const Icon(Icons.add_shopping_cart_rounded),
                      label: const Text('Add'),
                    ),
                  ],
                ),
                if (_missingBarcode != null) ...[
                  const SizedBox(height: 12),
                  Card(
                    color: SmartCartColors.gold.withOpacity(0.18),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            s.missingItemTitle,
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                          ),
                          const SizedBox(height: 4),
                          Text('Barcode: $_missingBarcode'),
                          const SizedBox(height: 10),
                          ElevatedButton.icon(
                            onPressed: () => _showTellShopDialog(_missingBarcode!),
                            icon: const Icon(Icons.campaign_outlined),
                            label: Text(s.tellTheShop),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                if (shopping.pendingOfflineActions.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  Text(
                    s.pendingOfflineScansTitle,
                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                  ),
                  const SizedBox(height: 8),
                  ...shopping.pendingOfflineActions.map(
                    (pending) => Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: const Icon(Icons.qr_code_2_rounded, color: SmartCartColors.warning),
                        title: Text(
                          pending.barcode,
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Qty: ${pending.quantity} • ${s.estimatedUntilSynced}'),
                            PendingOfflineSyncBadge(strings: s),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                TextField(
                  controller: _searchCtrl,
                  decoration: InputDecoration(
                    labelText: s.searchProducts,
                    prefixIcon: const Icon(Icons.search_rounded),
                  ),
                  onChanged: _runSearch,
                ),
                if (_searchResults.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ..._searchResults.map(
                    (p) => Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(
                          '${MoneyFormatter.formatKes(p.finalPrice)}${p.aisle.isNotEmpty ? ' • Aisle ${p.aisle}' : ''}',
                        ),
                        trailing: Wrap(
                          spacing: 6,
                          children: [
                            IconButton(
                              icon: const Icon(Icons.compare_arrows_rounded),
                              tooltip: s.priceCheck,
                              onPressed: () => context.push('/price-check?barcode=${p.barcode}'),
                            ),
                            ElevatedButton(
                              onPressed: () => _handleBarcode(p.barcode),
                              child: const Text('+1'),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          RunningTotalBar(
            strings: s,
            cart: shopping.cart,
            pendingOfflineCount: shopping.pendingOfflineCount,
            onViewCart: () => context.go('/cart'),
          ),
        ],
      ),
    );
  }
}
