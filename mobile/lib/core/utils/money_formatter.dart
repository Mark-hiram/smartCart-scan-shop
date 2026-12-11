import 'package:intl/intl.dart';

/// Single authoritative currency formatting helper for Smart Cart.
/// Displays KES with two decimal places without performing independent cart pricing math.
class MoneyFormatter {
  MoneyFormatter._();

  static final NumberFormat _kesFormat = NumberFormat.currency(
    locale: 'en_KE',
    symbol: 'KES ',
    decimalDigits: 2,
  );

  static final NumberFormat _compactFormat = NumberFormat('#,##0.00', 'en_KE');

  static String formatKes(num? amount) {
    final safe = (amount ?? 0).isFinite ? (amount ?? 0).toDouble() : 0.0;
    return _kesFormat.format(safe);
  }

  static String formatNumber(num? amount) {
    final safe = (amount ?? 0).isFinite ? (amount ?? 0).toDouble() : 0.0;
    return _compactFormat.format(safe);
  }
}
