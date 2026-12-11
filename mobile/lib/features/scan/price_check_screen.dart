import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../core/utils/money_formatter.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class PriceCheckScreen extends ConsumerStatefulWidget {
  const PriceCheckScreen({super.key, this.initialBarcode});

  final String? initialBarcode;

  @override
  ConsumerState<PriceCheckScreen> createState() => _PriceCheckScreenState();
}

class _PriceCheckScreenState extends ConsumerState<PriceCheckScreen> {
  final _barcodeCtrl = TextEditingController();
  PriceCheckResult? _result;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.initialBarcode != null && widget.initialBarcode!.isNotEmpty) {
      _barcodeCtrl.text = widget.initialBarcode!;
      Future.microtask(_lookup);
    }
  }

  @override
  void dispose() {
    _barcodeCtrl.dispose();
    super.dispose();
  }

  Future<void> _lookup() async {
    final branch = ref.read(shoppingProvider).selectedBranch;
    if (branch == null) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(apiClientProvider).priceCheck(
            branchId: branch.id,
            barcode: _barcodeCtrl.text,
          );
      if (mounted) {
        setState(() {
          _result = res;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _result = null;
          _loading = false;
          _error = e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;

    return Scaffold(
      appBar: AppBar(title: Text(s.priceCheck)),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _barcodeCtrl,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(labelText: s.manualBarcode),
                      onSubmitted: (_) => _lookup(),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: _loading ? null : _lookup,
                    child: const Text('Check'),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              if (_loading) const Center(child: CircularProgressIndicator()),
              if (_error != null)
                Text(_error!, style: const TextStyle(color: SmartCartColors.danger, fontWeight: FontWeight.w700)),
              if (_result != null) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_result!.product.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 4),
                        Text('Barcode: ${_result!.product.barcode}'),
                        const SizedBox(height: 8),
                        Text(
                          MoneyFormatter.formatKes(_result!.finalPrice),
                          style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w900,
                            color: SmartCartColors.tealDeep,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('Branch Price Comparison', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                const SizedBox(height: 8),
                Expanded(
                  child: ListView.separated(
                    itemCount: _result!.compareBranches.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (context, idx) {
                      final cmp = _result!.compareBranches[idx];
                      return Card(
                        child: ListTile(
                          title: Text(
                            cmp.isCurrentBranch ? '${cmp.branchName} (Current)' : cmp.branchName,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          subtitle: Text(cmp.city),
                          trailing: Text(
                            MoneyFormatter.formatKes(cmp.finalPrice),
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
