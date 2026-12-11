import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

abstract class TokenStorage {
  Future<String?> readToken();
  Future<void> writeToken(String token);
  Future<void> clearToken();
  Future<String> getOrCreateDeviceId();
  Future<String?> readPreference(String key);
  Future<void> writePreference(String key, String value);
}

class SecureTokenStorage implements TokenStorage {
  SecureTokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
            );

  final FlutterSecureStorage _storage;

  static const String _tokenKey = 'smartcart_mobile_bearer_token';
  static const String _deviceIdKey = 'smartcart_device_id';
  static const String _prefPrefix = 'smartcart_pref_';

  @override
  Future<String?> readToken() => _storage.read(key: _tokenKey);

  @override
  Future<void> writeToken(String token) => _storage.write(key: _tokenKey, value: token);

  @override
  Future<void> clearToken() => _storage.delete(key: _tokenKey);

  @override
  Future<String> getOrCreateDeviceId() async {
    final existing = await _storage.read(key: _deviceIdKey);
    if (existing != null && existing.length >= 8) {
      return existing;
    }
    final rnd = Random.secure();
    final suffix = List.generate(12, (_) => rnd.nextInt(36).toRadixString(36)).join();
    final created = 'scdev-$suffix';
    await _storage.write(key: _deviceIdKey, value: created);
    return created;
  }

  @override
  Future<String?> readPreference(String key) => _storage.read(key: '$_prefPrefix$key');

  @override
  Future<void> writePreference(String key, String value) =>
      _storage.write(key: '$_prefPrefix$key', value: value);
}
