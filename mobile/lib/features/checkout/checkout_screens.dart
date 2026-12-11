import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../core/utils/money_formatter.dart';
import '../../providers/app_providers.dart';
import '../../widgets/app_chrome.dart';
import '../../widgets/smart_cart_logo.dart';

class CheckoutCodeScreen extends ConsumerWidget {
  const CheckoutCodeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(settingsProvider).strings;
    final finish = ref.watch(shoppingProvider).lastFinishResult;
    final cart = finish?.cart ?? ref.watch(shoppingProvider).cart;
    final shortCode = cart?.shortCode ?? 'SC-0000';

    return Scaffold(
      backgroundColor: SmartCartColors.navyDark,
      appBar: AppBar(
        backgroundColor: SmartCartColors.navyDark,
        foregroundColor: Colors.white,
        title: const Text('Cashier Checkout Code'),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                Text(
                  s.showCodeToCashier,
                  style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 20),
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(24),
                  ),
                  child: Column(
                    children: [
                      QrImageView(
                        data: shortCode,
                        version: QrVersions.auto,
                        size: 200,
                      ),
                      const SizedBox(height: 12),
                      SelectableText(
                        shortCode,
                        style: const TextStyle(
                          color: SmartCartColors.navyDark,
                          fontSize: 34,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 3,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),
                Text(
                  '${cart?.totalItemCount ?? 0} items • ${MoneyFormatter.formatKes(cart?.finalTotal ?? 0)}',
                  style: const TextStyle(
                    color: SmartCartColors.tealBright,
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 16),
                NoPaymentNoticeCard(strings: s),
                const SizedBox(height: 24),
                ElevatedButton(
                  onPressed: () => context.go('/goodbye'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: SmartCartColors.tealBright,
                    foregroundColor: SmartCartColors.navyDark,
                    minimumSize: const Size(double.infinity, 52),
                  ),
                  child: const Text('Continue'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class GoodbyeScreen extends ConsumerWidget {
  const GoodbyeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(settingsProvider).strings;
    final finish = ref.watch(shoppingProvider).lastFinishResult;

    return Scaffold(
      backgroundColor: SmartCartColors.navyDark,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Center(
                child: SmartCartLogo(size: 56, showTagline: true, darkBackground: true),
              ),
              const SizedBox(height: 28),
              const Icon(Icons.check_circle_rounded, color: SmartCartColors.gold, size: 68),
              const SizedBox(height: 16),
              Text(
                s.goodbyeTitle,
                style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w900),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 20),
              Card(
                color: SmartCartColors.navySurface,
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    children: [
                      _MetricLine(
                        label: 'Items scanned',
                        value: '${finish?.summary.itemCount ?? 0}',
                      ),
                      _MetricLine(
                        label: 'Cart total (paid at till)',
                        value: MoneyFormatter.formatKes(finish?.summary.finalTotal ?? 0),
                      ),
                      _MetricLine(
                        label: 'Estimated loyalty points',
                        value: '+${finish?.summary.estimatedPoints ?? 0} pts',
                        accent: SmartCartColors.gold,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              NoPaymentNoticeCard(strings: s),
              const SizedBox(height: 24),
              ElevatedButton(
                onPressed: () {
                  ref.read(shoppingProvider.notifier).startNewTrip();
                  context.go('/scan');
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: SmartCartColors.tealBright,
                  foregroundColor: SmartCartColors.navyDark,
                ),
                child: const Text('Start a new trip'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MetricLine extends StatelessWidget {
  const _MetricLine({required this.label, required this.value, this.accent = Colors.white});

  final String label;
  final String value;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: Colors.white70, fontSize: 14)),
          Text(value, style: TextStyle(color: accent, fontWeight: FontWeight.w900, fontSize: 16)),
        ],
      ),
    );
  }
}
