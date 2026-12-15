import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../core/utils/money_formatter.dart';
import '../../providers/app_providers.dart';
import '../../widgets/app_chrome.dart';

class CartScreen extends ConsumerStatefulWidget {
  const CartScreen({super.key});

  @override
  ConsumerState<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends ConsumerState<CartScreen> {
  final _couponCtrl = TextEditingController();
  bool _finishing = false;

  @override
  void dispose() {
    _couponCtrl.dispose();
    super.dispose();
  }

  Future<void> _setBudgetDialog() async {
    final s = ref.read(settingsProvider).strings;
    final current = ref.read(shoppingProvider).cart?.budgetLimit;
    final ctrl = TextEditingController(
      text: current != null && current > 0 ? current.toStringAsFixed(0) : '',
    );
    final val = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.setBudget),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(labelText: 'Budget in KES (0 to clear)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            onPressed: () {
              final parsed = double.tryParse(ctrl.text.trim()) ?? 0;
              Navigator.pop(ctx, parsed);
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (val != null) {
      try {
        await ref.read(shoppingProvider.notifier).setBudget(val);
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
  }

  Future<void> _sharedCartDialog() async {
    final s = ref.read(settingsProvider).strings;
    final shopping = ref.read(shoppingProvider);
    final joinCtrl = TextEditingController();
    String? inviteCode = shopping.cart?.shareInviteCode;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: Text(s.sharedFamilyCart),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (shopping.cart != null && !shopping.cart!.isSharedMember) ...[
                ElevatedButton(
                  onPressed: () async {
                    try {
                      final code = await ref.read(shoppingProvider.notifier).shareCart();
                      setModalState(() => inviteCode = code);
                    } catch (e) {
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                      }
                    }
                  },
                  child: const Text('Generate family invite code'),
                ),
                if (inviteCode != null && inviteCode!.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  SelectableText(
                    'Invite code: $inviteCode',
                    style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 18),
                  ),
                ],
                const Divider(height: 24),
              ],
              TextField(
                controller: joinCtrl,
                decoration: const InputDecoration(labelText: 'Join with invite code (FAM-...)'),
              ),
              const SizedBox(height: 10),
              OutlinedButton(
                onPressed: () async {
                  if (joinCtrl.text.trim().isEmpty) return;
                  try {
                    await ref.read(shoppingProvider.notifier).joinSharedCart(joinCtrl.text);
                    if (ctx.mounted) Navigator.pop(ctx);
                  } catch (e) {
                    if (mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  }
                },
                child: const Text('Join shared cart'),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
          ],
        ),
      ),
    );
    joinCtrl.dispose();
  }

  Future<void> _finishShopping() async {
    final s = ref.read(settingsProvider).strings;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.finishShopping),
        content: Text(
          'Lock your cart and get your cashier code?\n\n${s.noPaymentNotice}',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep shopping')),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(s.finishShopping)),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => _finishing = true);
    try {
      await ref.read(shoppingProvider.notifier).finishCart();
      if (mounted) context.go('/checkout-code');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _finishing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;
    final shopping = ref.watch(shoppingProvider);
    final cart = shopping.cart;

    return Scaffold(
      appBar: AppBar(
        title: Text(s.tabCart),
        actions: [
          IconButton(
            icon: const Icon(Icons.group_add_outlined),
            tooltip: s.sharedFamilyCart,
            onPressed: _sharedCartDialog,
          ),
          IconButton(
            icon: const Icon(Icons.account_balance_wallet_outlined),
            tooltip: s.setBudget,
            onPressed: cart == null ? null : _setBudgetDialog,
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
            child: (cart == null || cart.items.isEmpty) && shopping.pendingOfflineActions.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.shopping_cart_outlined, size: 56, color: SmartCartColors.slateText),
                          const SizedBox(height: 12),
                          const Text('Your cart is empty', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 8),
                          ElevatedButton.icon(
                            onPressed: () => context.go('/scan'),
                            icon: const Icon(Icons.qr_code_scanner_rounded),
                            label: Text(s.scanBarcodes),
                          ),
                        ],
                      ),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (cart?.budgetSummary != null && cart!.budgetSummary!.limit > 0)
                        _BudgetCard(summary: cart.budgetSummary!),
                      if (cart != null)
                        ...cart.items.map((item) {
                          final pendingQty = shopping.pendingOfflineActions
                              .where((op) => op.barcode == item.barcode)
                              .fold<int>(0, (sum, op) => sum + op.quantity);
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            child: ListTile(
                              title: Text(item.name, style: const TextStyle(fontWeight: FontWeight.w800)),
                              subtitle: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${MoneyFormatter.formatKes(item.lockedPrice)} each'
                                    '${item.addedByName != null ? ' • Added by ${item.addedByName}' : ''}',
                                  ),
                                  if (pendingQty > 0)
                                    PendingOfflineSyncBadge(
                                      strings: s,
                                      queuedQuantity: pendingQty,
                                    ),
                                ],
                              ),
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  IconButton(
                                    icon: const Icon(Icons.remove_circle_outline_rounded),
                                    tooltip: 'Decrease quantity for ${item.name}',
                                    onPressed: item.isOwnItem
                                        ? () => ref
                                            .read(shoppingProvider.notifier)
                                            .updateItemQuantity(item.id, item.quantity - 1)
                                        : null,
                                  ),
                                  Text('${item.quantity}', style: const TextStyle(fontWeight: FontWeight.w800)),
                                  IconButton(
                                    icon: const Icon(Icons.add_circle_outline_rounded),
                                    tooltip: 'Increase quantity for ${item.name}',
                                    onPressed: item.isOwnItem
                                        ? () => ref
                                            .read(shoppingProvider.notifier)
                                            .updateItemQuantity(item.id, item.quantity + 1)
                                        : null,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    MoneyFormatter.formatKes(item.effectiveTotal),
                                    style: const TextStyle(fontWeight: FontWeight.w900),
                                  ),
                                ],
                              ),
                            ),
                          );
                        }),
                      ...shopping.pendingOfflineActions
                          .where(
                            (op) =>
                                cart == null ||
                                !cart.items.any((it) => it.barcode == op.barcode),
                          )
                          .map(
                            (pending) => Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              child: ListTile(
                                leading: const Icon(Icons.qr_code_2_rounded, color: SmartCartColors.warning),
                                title: Text(pending.barcode, style: const TextStyle(fontWeight: FontWeight.w800)),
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
                      if (cart != null && cart.items.isNotEmpty) ...[
                        const SizedBox(height: 8),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _couponCtrl,
                                      textCapitalization: TextCapitalization.characters,
                                      decoration: InputDecoration(labelText: s.applyCoupon),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  ElevatedButton(
                                    onPressed: () async {
                                      try {
                                        await ref.read(shoppingProvider.notifier).applyCoupon(_couponCtrl.text);
                                        _couponCtrl.clear();
                                      } catch (e) {
                                        if (mounted) {
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(SnackBar(content: Text(e.toString())));
                                        }
                                      }
                                    },
                                    child: const Text('Apply'),
                                  ),
                                ],
                              ),
                              if (cart.appliedCouponCode != null && cart.appliedCouponCode!.isNotEmpty) ...[
                                const SizedBox(height: 8),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      'Coupon: ${cart.appliedCouponCode} (-${MoneyFormatter.formatKes(cart.couponDiscountKes)})',
                                      style: const TextStyle(
                                        color: SmartCartColors.tealDeep,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    TextButton(
                                      onPressed: () => ref.read(shoppingProvider.notifier).removeCoupon(),
                                      child: const Text('Remove'),
                                    ),
                                  ],
                                ),
                              ],
                              const SizedBox(height: 6),
                              Text(
                                s.couponTillNotice,
                                style: const TextStyle(fontSize: 12, color: SmartCartColors.slateText),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            children: [
                              _SummaryRow(label: 'Subtotal', value: MoneyFormatter.formatKes(cart.subtotal)),
                              if (cart.promoDiscountTotal > 0)
                                _SummaryRow(
                                  label: 'Store promotions',
                                  value: '-${MoneyFormatter.formatKes(cart.promoDiscountTotal)}',
                                ),
                              if (cart.couponDiscountKes > 0)
                                _SummaryRow(
                                  label: 'Coupon discount',
                                  value: '-${MoneyFormatter.formatKes(cart.couponDiscountKes)}',
                                ),
                              const Divider(),
                              _SummaryRow(
                                label: shopping.pendingOfflineCount > 0
                                    ? 'Total (${s.estimatedUntilSynced})'
                                    : 'Server total',
                                value: MoneyFormatter.formatKes(cart.finalTotal),
                                bold: true,
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      NoPaymentNoticeCard(strings: s),
                      const SizedBox(height: 16),
                      ElevatedButton.icon(
                        onPressed: _finishing ? null : _finishShopping,
                        style: ElevatedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 16),
                        ),
                        icon: const Icon(Icons.qr_code_2_rounded),
                        label: Text(s.finishShopping),
                      ),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _BudgetCard extends StatelessWidget {
  const _BudgetCard({required this.summary});

  final BudgetSummary summary;

  @override
  Widget build(BuildContext context) {
    final isOver = summary.status == 'over';
    final isNear = summary.status == 'near';
    final color = isOver
        ? SmartCartColors.danger
        : isNear
            ? SmartCartColors.warning
            : SmartCartColors.tealDeep;
    final label = isOver
        ? 'Over budget (${MoneyFormatter.formatKes(summary.spent)} / ${MoneyFormatter.formatKes(summary.limit)})'
        : isNear
            ? 'Near budget (${summary.percentUsed.toStringAsFixed(0)}% used)'
            : 'Within budget (${MoneyFormatter.formatKes(summary.remaining)} left)';

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  isOver ? Icons.warning_amber_rounded : Icons.check_circle_outline_rounded,
                  color: color,
                  size: 18,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w800)),
                ),
              ],
            ),
            const SizedBox(height: 8),
            LinearProgressIndicator(
              value: (summary.percentUsed / 100).clamp(0.0, 1.0),
              color: color,
            ),
          ],
        ),
      ),
    );
  }
}

class _SummaryRow extends StatelessWidget {
  const _SummaryRow({required this.label, required this.value, this.bold = false});

  final String label;
  final String value;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(
      fontWeight: bold ? FontWeight.w900 : FontWeight.w600,
      fontSize: bold ? 17 : 14,
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [Text(label, style: style), Text(value, style: style)],
      ),
    );
  }
}
