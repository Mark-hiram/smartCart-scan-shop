import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class RewardsScreen extends ConsumerStatefulWidget {
  const RewardsScreen({super.key});

  @override
  ConsumerState<RewardsScreen> createState() => _RewardsScreenState();
}

class _RewardsScreenState extends ConsumerState<RewardsScreen> {
  LoyaltySummary? _summary;
  List<RewardItem> _rewards = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = ref.read(apiClientProvider);
      final res = await Future.wait([api.getLoyaltyPoints(), api.getRewards()]);
      if (mounted) {
        setState(() {
          _summary = res[0] as LoyaltySummary;
          _rewards = res[1] as List<RewardItem>;
        });
      }
    } catch (_) {
      // ignore offline
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _redeem(RewardItem reward) async {
    final branchId = ref.read(shoppingProvider).selectedBranch?.id;
    final phone = ref.read(authStateProvider).user?.phone ?? '';
    if (branchId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a collection branch first.')),
      );
      return;
    }

    final availableSizes = reward.inStockSizes;
    if (reward.sizes.isNotEmpty && availableSizes.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('This reward is currently out of stock.')),
      );
      return;
    }

    String? selectedSize = availableSizes.isNotEmpty ? availableSizes.first : null;
    String? selectedColor = reward.colors.isNotEmpty ? reward.colors.first : null;

    if (availableSizes.length > 1 || reward.colors.length > 1) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => StatefulBuilder(
          builder: (ctx, setModalState) => AlertDialog(
            title: Text('Redeem ${reward.title}'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (availableSizes.isNotEmpty) ...[
                  const Text('Select size', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    children: availableSizes
                        .map(
                          (sz) => ChoiceChip(
                            label: Text(sz),
                            selected: selectedSize == sz,
                            onSelected: (_) => setModalState(() => selectedSize = sz),
                          ),
                        )
                        .toList(),
                  ),
                ],
                if (reward.colors.length > 1) ...[
                  const SizedBox(height: 12),
                  const Text('Select colour', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    children: reward.colors
                        .map(
                          (clr) => ChoiceChip(
                            label: Text(clr),
                            selected: selectedColor == clr,
                            onSelected: (_) => setModalState(() => selectedColor = clr),
                          ),
                        )
                        .toList(),
                  ),
                ],
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Confirm')),
            ],
          ),
        ),
      );
      if (confirmed != true) return;
    }

    try {
      await ref.read(apiClientProvider).redeemReward(
            rewardId: reward.id,
            branchId: branchId,
            contactPhone: phone,
            size: selectedSize,
            color: selectedColor,
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Redeemed ${reward.title} for branch collection!')),
        );
      }
      _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;

    return Scaffold(
      appBar: AppBar(
        title: Text(s.tabRewards),
        actions: [IconButton(icon: const Icon(Icons.refresh_rounded), tooltip: 'Refresh', onPressed: _load)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Card(
                  color: SmartCartColors.navyDark,
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Tier: ${(_summary?.tier ?? 'bronze').toUpperCase()}',
                          style: const TextStyle(color: SmartCartColors.gold, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${_summary?.totalPoints ?? 0} pts',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 32,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                const Text('Rewards Catalogue', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                ..._rewards.map(
                  (r) => Card(
                    margin: const EdgeInsets.only(bottom: 10),
                    child: ListTile(
                      title: Text(r.title, style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text('${r.description} • ${r.pointsCost} pts'),
                      trailing: ElevatedButton(
                        onPressed: (r.available && (_summary?.totalPoints ?? 0) >= r.pointsCost)
                            ? () => _redeem(r)
                            : null,
                        child: const Text('Redeem'),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                const Text('Points History', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                if ((_summary?.history ?? []).isEmpty) const Text('No loyalty activity yet.'),
                ...(_summary?.history ?? []).map(
                  (tx) => ListTile(
                    leading: const Icon(Icons.stars_rounded, color: SmartCartColors.tealDeep),
                    title: Text(tx.reason),
                    trailing: Text(
                      tx.points >= 0 ? '+${tx.points}' : '${tx.points}',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
