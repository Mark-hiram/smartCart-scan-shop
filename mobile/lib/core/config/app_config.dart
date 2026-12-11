import 'package:flutter/foundation.dart';

class AppConfig {
  static const String currentAppVersion = '1.0.0';

  /// Base URL injected at build/run time via --dart-define=SMARTCART_BASE_URL=...
  /// Defaults to the production deployment.
  static const String configuredBaseUrl = String.fromEnvironment(
    'SMARTCART_BASE_URL',
    defaultValue: 'https://smart-scan-cart.onrender.com',
  );

  /// Opt-in flag only for local developer emulator testing over http://localhost or 10.0.2.2.
  static const bool allowLocalDevHttp = bool.fromEnvironment(
    'ALLOW_LOCAL_HTTP',
    defaultValue: false,
  );

  static String resolveSafeBaseUrl([String? overrideUrl]) {
    final raw = (overrideUrl ?? configuredBaseUrl).trim().replaceAll(RegExp(r'/+$'), '');
    final uri = Uri.tryParse(raw);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      throw ArgumentError('Invalid Smart Cart API base URL.');
    }
    final isLocalhost = uri.host == 'localhost' || uri.host == '127.0.0.1' || uri.host == '10.0.2.2';
    if (uri.scheme == 'https') {
      return uri.toString();
    }
    if (uri.scheme == 'http' && (allowLocalDevHttp || kDebugMode) && isLocalhost) {
      return uri.toString();
    }
    throw StateError('Only HTTPS API endpoints are permitted for Smart Cart.');
  }

  static bool isVersionSupported(String version, String minSupported) {
    final currentParts = version.split('.').map((p) => int.tryParse(p) ?? 0).toList();
    final minParts = minSupported.split('.').map((p) => int.tryParse(p) ?? 0).toList();
    final len = currentParts.length > minParts.length ? currentParts.length : minParts.length;
    for (var i = 0; i < len; i++) {
      final c = i < currentParts.length ? currentParts[i] : 0;
      final m = i < minParts.length ? minParts[i] : 0;
      if (c > m) return true;
      if (c < m) return false;
    }
    return true;
  }
}
