import 'package:flutter_test/flutter_test.dart';
import 'package:smart_cart/core/utils/money_formatter.dart';

void main() {
  group('MoneyFormatter', () {
    test('formats KES amounts with exactly two decimal places', () {
      expect(MoneyFormatter.formatKes(0), 'KES 0.00');
      expect(MoneyFormatter.formatKes(150), 'KES 150.00');
      expect(MoneyFormatter.formatKes(1250.5), 'KES 1,250.50');
      expect(MoneyFormatter.formatKes(99999.99), 'KES 99,999.99');
    });

    test('handles null or non-finite inputs safely', () {
      expect(MoneyFormatter.formatKes(null), 'KES 0.00');
      expect(MoneyFormatter.formatKes(double.nan), 'KES 0.00');
      expect(MoneyFormatter.formatKes(double.infinity), 'KES 0.00');
    });
  });
}
