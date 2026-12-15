import 'package:flutter/material.dart';

import '../core/l10n/app_strings.dart';
import '../core/theme/smart_cart_theme.dart';
import '../core/utils/money_formatter.dart';
import '../models/models.dart';

class NoPaymentNoticeCard extends StatelessWidget {
  const NoPaymentNoticeCard({super.key, required this.strings});

  final AppStrings strings;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      label: strings.noPaymentNotice,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: SmartCartColors.navyDark,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: SmartCartColors.tealPrimary.withOpacity(0.5)),
        ),
        child: Row(
          children: [
            const Icon(Icons.verified_user_outlined, color: SmartCartColors.tealBright, size: 20),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                strings.noPaymentNotice,
                style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class OfflineQueueBanner extends StatelessWidget {
  const OfflineQueueBanner({
    super.key,
    required this.strings,
    required this.pendingCount,
    required this.isSyncing,
    required this.onSyncTap,
  });

  final AppStrings strings;
  final int pendingCount;
  final bool isSyncing;
  final VoidCallback onSyncTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      color: SmartCartColors.gold.withOpacity(0.22),
      child: Row(
        children: [
          const Icon(Icons.cloud_off_rounded, color: SmartCartColors.navyDark, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              '${strings.offlineBanner} ($pendingCount queued — ${strings.estimatedUntilSynced})',
              style: const TextStyle(
                color: SmartCartColors.navyDark,
                fontWeight: FontWeight.w700,
                fontSize: 12.5,
              ),
            ),
          ),
          TextButton(
            onPressed: isSyncing ? null : onSyncTap,
            child: Text(isSyncing ? '...' : strings.syncNow),
          ),
        ],
      ),
    );
  }
}

class PendingOfflineSyncBadge extends StatelessWidget {
  const PendingOfflineSyncBadge({
    super.key,
    required this.strings,
    this.queuedQuantity,
  });

  final AppStrings strings;
  final int? queuedQuantity;

  @override
  Widget build(BuildContext context) {
    final label = queuedQuantity != null && queuedQuantity! > 0
        ? '${strings.pendingOfflineSyncBadge} (+$queuedQuantity)'
        : strings.pendingOfflineSyncBadge;

    return Semantics(
      label: label,
      child: Container(
        margin: const EdgeInsets.only(top: 4),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: SmartCartColors.gold.withOpacity(0.24),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: SmartCartColors.warning.withOpacity(0.7)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.cloud_upload_outlined, color: SmartCartColors.navyDark, size: 14),
            const SizedBox(width: 5),
            Flexible(
              child: Text(
                label,
                style: const TextStyle(
                  color: SmartCartColors.navyDark,
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class RunningTotalBar extends StatelessWidget {
  const RunningTotalBar({
    super.key,
    required this.strings,
    required this.cart,
    required this.pendingOfflineCount,
    this.onViewCart,
  });

  final AppStrings strings;
  final Cart? cart;
  final int pendingOfflineCount;
  final VoidCallback? onViewCart;

  @override
  Widget build(BuildContext context) {
    final summary = cart?.budgetSummary;
    final budgetStatus = summary?.status ?? 'ok';

    Color statusColor;
    String statusText;
    IconData statusIcon;

    if (budgetStatus == 'over') {
      statusColor = SmartCartColors.danger;
      statusText = strings.budgetOver;
      statusIcon = Icons.warning_amber_rounded;
    } else if (budgetStatus == 'near') {
      statusColor = SmartCartColors.warning;
      statusText = strings.budgetNear;
      statusIcon = Icons.info_outline_rounded;
    } else {
      statusColor = SmartCartColors.tealDeep;
      statusText = strings.budgetOk;
      statusIcon = Icons.check_circle_outline_rounded;
    }

    final total = cart?.finalTotal ?? 0;
    final count = (cart?.totalItemCount ?? 0) + pendingOfflineCount;

    return Semantics(
      container: true,
      label: 'Running cart total ${MoneyFormatter.formatKes(total)}, $count items, $statusText',
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: const BoxDecoration(
          color: SmartCartColors.navyDark,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        child: SafeArea(
          top: false,
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        Text(
                          MoneyFormatter.formatKes(total),
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        if (pendingOfflineCount > 0) ...[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: SmartCartColors.gold,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              strings.estimatedUntilSynced,
                              style: const TextStyle(
                                color: SmartCartColors.navyDark,
                                fontSize: 10.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Text(
                          '$count items',
                          style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                        ),
                        if (summary != null && summary.limit > 0) ...[
                          const SizedBox(width: 10),
                          Icon(statusIcon, color: statusColor, size: 15),
                          const SizedBox(width: 4),
                          Text(
                            statusText,
                            style: TextStyle(
                              color: budgetStatus == 'ok' ? SmartCartColors.tealBright : statusColor,
                              fontWeight: FontWeight.w700,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
              if (onViewCart != null)
                ElevatedButton(
                  onPressed: onViewCart,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: SmartCartColors.tealBright,
                    foregroundColor: SmartCartColors.navyDark,
                  ),
                  child: Text(strings.tabCart),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
