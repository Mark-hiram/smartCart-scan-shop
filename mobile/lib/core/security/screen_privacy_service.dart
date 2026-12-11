import 'package:flutter/services.dart';

class ScreenPrivacyService {
  ScreenPrivacyService._();

  static const MethodChannel _channel = MethodChannel('com.smartcart.app/privacy');

  /// Enables or disables screenshot/app-switcher protection (Android FLAG_SECURE, iOS blur overlay)
  /// when viewing sensitive shopper account, export, or deletion screens.
  static Future<void> setSensitiveScreenProtected(bool enabled) async {
    try {
      await _channel.invokeMethod<void>('setScreenSecure', {'enabled': enabled});
    } on PlatformException {
      // Unsupported platform (e.g., unit tests / desktop)
    } on MissingPluginException {
      // Running in unit/widget tests
    }
  }
}
