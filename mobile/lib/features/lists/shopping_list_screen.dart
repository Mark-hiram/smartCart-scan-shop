import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class ShoppingListScreen extends ConsumerStatefulWidget {
  const ShoppingListScreen({super.key});

  @override
  ConsumerState<ShoppingListScreen> createState() => _ShoppingListScreenState();
}

class _ShoppingListScreenState extends ConsumerState<ShoppingListScreen> {
  List<ShoppingListModel> _lists = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final fetched = await ref.read(apiClientProvider).getShoppingLists();
      if (mounted) setState(() => _lists = fetched);
    } catch (_) {
      // ignore offline
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createList() async {
    final titleCtrl = TextEditingController();
    final itemCtrl = TextEditingController();
    final aisleCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Shopping List'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'List name')),
            const SizedBox(height: 8),
            TextField(controller: itemCtrl, decoration: const InputDecoration(labelText: 'First item name')),
            const SizedBox(height: 8),
            TextField(controller: aisleCtrl, decoration: const InputDecoration(labelText: 'Aisle (optional, e.g. 2)')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
        ],
      ),
    );
    if (ok == true && titleCtrl.text.trim().isNotEmpty) {
      try {
        await ref.read(apiClientProvider).createShoppingList(
              title: titleCtrl.text,
              branchId: ref.read(shoppingProvider).selectedBranch?.id,
              items: itemCtrl.text.trim().isEmpty
                  ? []
                  : [
                      ShoppingListItem(
                        id: 'li_${DateTime.now().millisecondsSinceEpoch}',
                        name: itemCtrl.text.trim(),
                        aisle: aisleCtrl.text.trim().isEmpty ? null : aisleCtrl.text.trim(),
                      ),
                    ],
            );
        await _load();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    titleCtrl.dispose();
    itemCtrl.dispose();
    aisleCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;
    final cartBarcodes = (ref.watch(shoppingProvider).cart?.items ?? [])
        .map((e) => e.barcode)
        .toSet();

    return Scaffold(
      appBar: AppBar(
        title: Text(s.tabList),
        actions: [
          IconButton(icon: const Icon(Icons.refresh_rounded), tooltip: 'Refresh', onPressed: _load),
          IconButton(icon: const Icon(Icons.add_rounded), tooltip: 'New list', onPressed: _createList),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _lists.isEmpty
              ? Center(
                  child: ElevatedButton.icon(
                    onPressed: _createList,
                    icon: const Icon(Icons.add_rounded),
                    label: const Text('Create shopping list'),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _lists.length,
                  itemBuilder: (context, idx) {
                    final list = _lists[idx];
                    final sortedItems = [...list.items]..sort(
                        (a, b) => (a.aisle ?? 'ZZZ').compareTo(b.aisle ?? 'ZZZ'),
                      );
                    return Card(
                      margin: const EdgeInsets.only(bottom: 14),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(list.title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                            const SizedBox(height: 6),
                            ...sortedItems.map((item) {
                              final autoTicked = item.checked ||
                                  (item.barcode != null && cartBarcodes.contains(item.barcode));
                              return CheckboxListTile(
                                value: autoTicked,
                                controlAffinity: ListTileControlAffinity.leading,
                                title: Text(
                                  item.name,
                                  style: TextStyle(
                                    decoration: autoTicked ? TextDecoration.lineThrough : null,
                                  ),
                                ),
                                subtitle: item.aisle != null && item.aisle!.isNotEmpty
                                    ? Text(
                                        'Aisle ${item.aisle}',
                                        style: const TextStyle(color: SmartCartColors.tealDeep, fontWeight: FontWeight.w600),
                                      )
                                    : null,
                                onChanged: (val) async {
                                  final updatedItems = list.items
                                      .map((it) => it.id == item.id ? it.copyWith(checked: val == true) : it)
                                      .toList();
                                  final updated = ShoppingListModel(
                                    id: list.id,
                                    title: list.title,
                                    shareCode: list.shareCode,
                                    items: updatedItems,
                                  );
                                  try {
                                    await ref.read(apiClientProvider).updateShoppingList(updated);
                                    await _load();
                                  } catch (e) {
                                    if (mounted) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(SnackBar(content: Text(e.toString())));
                                    }
                                  }
                                },
                              );
                            }),
                          ],
                        ),
                      ),
                    );
                  },
                ),
    );
  }
}
