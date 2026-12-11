import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/config/app_config.dart';
import '../../core/theme/smart_cart_theme.dart';
import '../../providers/app_providers.dart';
import '../../widgets/app_chrome.dart';
import '../../widgets/smart_cart_logo.dart';

class AppGateScreen extends ConsumerWidget {
  const AppGateScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(settingsProvider).strings;
    final cfg = ref.watch(appConfigProvider).valueOrNull;
    final blockedVersion = ref.watch(appVersionBlockedProvider);

    return Scaffold(
      backgroundColor: SmartCartColors.navyDark,
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const SmartCartLogo(size: 64, showTagline: true, darkBackground: true),
                const SizedBox(height: 28),
                Icon(
                  blockedVersion ? Icons.system_update_rounded : Icons.engineering_rounded,
                  color: SmartCartColors.gold,
                  size: 54,
                ),
                const SizedBox(height: 16),
                Text(
                  blockedVersion ? s.updateRequiredTitle : s.maintenanceTitle,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 22,
                    fontWeight: FontWeight.w800,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 12),
                Text(
                  blockedVersion
                      ? '${s.updateRequiredBody}\n(Installed: ${AppConfig.currentAppVersion}, Required: ${cfg?.minSupportedAppVersion ?? ''})'
                      : (cfg?.maintenanceMessage ?? ''),
                  style: const TextStyle(color: Colors.white70, fontSize: 15),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 24),
                ElevatedButton.icon(
                  onPressed: () => ref.invalidate(appConfigProvider),
                  icon: const Icon(Icons.refresh_rounded),
                  label: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class WelcomeScreen extends ConsumerStatefulWidget {
  const WelcomeScreen({super.key});

  @override
  ConsumerState<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends ConsumerState<WelcomeScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    )..forward();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final settings = ref.watch(settingsProvider);
    final s = settings.strings;
    final disableAnim = MediaQuery.disableAnimationsOf(context);
    final effectiveProgress = disableAnim ? const AlwaysStoppedAnimation<double>(1.0) : _controller;

    final highlights = [
      (Icons.qr_code_scanner_rounded, s.scanBarcodes),
      (Icons.calculate_outlined, s.seeRunningTotal),
      (Icons.stars_rounded, s.earnLoyaltyPoints),
    ];

    return Scaffold(
      backgroundColor: SmartCartColors.navyDark,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Align(
                alignment: Alignment.centerRight,
                child: SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'en', label: Text('EN')),
                    ButtonSegment(value: 'sw', label: Text('SW')),
                  ],
                  selected: {settings.languageCode},
                  onSelectionChanged: (val) =>
                      ref.read(settingsProvider.notifier).setLanguage(val.first),
                ),
              ),
              const Spacer(),
              AnimatedBuilder(
                animation: effectiveProgress,
                builder: (context, child) {
                  final logoT = Curves.easeOutBack.transform(
                    (effectiveProgress.value * 1.8).clamp(0.0, 1.0),
                  );
                  return Transform.translate(
                    offset: Offset(0, (1 - logoT) * -28),
                    child: Opacity(opacity: logoT.clamp(0.0, 1.0), child: child),
                  );
                },
                child: SmartCartLogo(
                  size: 62,
                  showTagline: true,
                  tagline: s.tagline,
                  darkBackground: true,
                ),
              ),
              const SizedBox(height: 24),
              AnimatedBuilder(
                animation: effectiveProgress,
                builder: (context, child) {
                  final textT = Curves.easeOut.transform(
                    ((effectiveProgress.value - 0.2) * 2.0).clamp(0.0, 1.0),
                  );
                  return Transform.translate(
                    offset: Offset(0, (1 - textT) * 18),
                    child: Opacity(opacity: textT, child: child),
                  );
                },
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      s.welcomeHeadline,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 26,
                        fontWeight: FontWeight.w900,
                        height: 1.18,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      s.welcomeSubtitle,
                      style: const TextStyle(
                        color: Colors.white70,
                        fontSize: 14.5,
                        height: 1.45,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 22),
              ...List.generate(highlights.length, (i) {
                final item = highlights[i];
                final start = 0.35 + (i * 0.12);
                return AnimatedBuilder(
                  animation: effectiveProgress,
                  builder: (context, child) {
                    final t = Curves.easeOut.transform(
                      ((effectiveProgress.value - start) / (1 - start)).clamp(0.0, 1.0),
                    );
                    return Transform.translate(
                      offset: Offset(0, (1 - t) * 14),
                      child: Opacity(opacity: t, child: child),
                    );
                  },
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    decoration: BoxDecoration(
                      color: SmartCartColors.navySurface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: Colors.white12),
                    ),
                    child: Row(
                      children: [
                        Icon(item.$1, color: SmartCartColors.tealBright, size: 22),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            item.$2,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 15,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }),
              const SizedBox(height: 10),
              NoPaymentNoticeCard(strings: s),
              const Spacer(),
              ElevatedButton.icon(
                onPressed: () => context.go('/sign-in'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: SmartCartColors.tealBright,
                  foregroundColor: SmartCartColors.navyDark,
                  padding: const EdgeInsets.symmetric(vertical: 16),
                ),
                icon: const Icon(Icons.arrow_forward_rounded),
                label: Text(s.getStarted),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () => context.go('/sign-up'),
                child: Text(
                  s.signUp,
                  style: const TextStyle(color: SmartCartColors.gold, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
