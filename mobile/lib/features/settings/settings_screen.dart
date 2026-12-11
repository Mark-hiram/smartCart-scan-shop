import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/security/screen_privacy_service.dart';
import '../../core/theme/smart_cart_theme.dart';
import '../../providers/app_providers.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  @override
  void initState() {
    super.initState();
    ScreenPrivacyService.setSensitiveScreenProtected(true);
  }

  @override
  void dispose() {
    ScreenPrivacyService.setSensitiveScreenProtected(false);
    super.dispose();
  }

  Future<void> _exportData() async {
    try {
      final bundle = await ref.read(apiClientProvider).exportMyData();
      final pretty = const JsonEncoder.withIndent('  ').convert(bundle);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Your Smart Cart Data Export (JSON)'),
          content: SizedBox(
            width: double.maxFinite,
            height: 280,
            child: SingleChildScrollView(child: SelectableText(pretty)),
          ),
          actions: [
            TextButton(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: pretty));
                Navigator.pop(ctx);
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('JSON export copied to clipboard.')),
                );
              },
              child: const Text('Copy JSON'),
            ),
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
          ],
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _deleteAccount() async {
    final s = ref.read(settingsProvider).strings;
    final passCtrl = TextEditingController();
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.deleteMyAccount),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('This permanently deletes your shopper account and revokes active tokens.'),
            const SizedBox(height: 12),
            TextField(
              controller: passCtrl,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Confirm password'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: SmartCartColors.danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(s.deleteMyAccount),
          ),
        ],
      ),
    );
    if (confirm == true) {
      try {
        await ref.read(apiClientProvider).deleteMyAccount(password: passCtrl.text);
        ref.read(authStateProvider.notifier).forceSignOut();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    }
    passCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final settings = ref.watch(settingsProvider);
    final s = settings.strings;
    final user = ref.watch(authStateProvider).user;

    return Scaffold(
      appBar: AppBar(title: Text(s.tabSettings)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (user != null)
            Card(
              margin: const EdgeInsets.only(bottom: 14),
              child: ListTile(
                leading: const CircleAvatar(child: Icon(Icons.person_outline_rounded)),
                title: Text(user.name, style: const TextStyle(fontWeight: FontWeight.w800)),
                subtitle: Text('${user.email}\n${user.phone}'),
                isThreeLine: true,
              ),
            ),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(s.languageLabel, style: const TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'en', label: Text('English')),
                      ButtonSegment(value: 'sw', label: Text('Kiswahili')),
                    ],
                    selected: {settings.languageCode},
                    onSelectionChanged: (val) =>
                        ref.read(settingsProvider.notifier).setLanguage(val.first),
                  ),
                  const SizedBox(height: 14),
                  Text('${s.textScaleLabel} (${(settings.textScale * 100).round()}%)'),
                  Slider(
                    value: settings.textScale,
                    min: 0.85,
                    max: 1.5,
                    divisions: 13,
                    onChanged: (v) => ref.read(settingsProvider.notifier).setTextScale(v),
                  ),
                  SwitchListTile(
                    title: Text(s.highContrastLabel),
                    value: settings.highContrast,
                    onChanged: (v) => ref.read(settingsProvider.notifier).setHighContrast(v),
                  ),
                  SwitchListTile(
                    title: const Text('Dark theme'),
                    value: settings.darkMode,
                    onChanged: (v) => ref.read(settingsProvider.notifier).setDarkMode(v),
                  ),
                  SwitchListTile(
                    title: Text(s.biometricUnlockLabel),
                    value: settings.biometricEnabled,
                    onChanged: (v) async {
                      final ok = await ref.read(settingsProvider.notifier).setBiometricEnabled(v);
                      if (!ok && mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Biometrics not available or cancelled on this device.')),
                        );
                      }
                    },
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          OutlinedButton.icon(
            onPressed: _exportData,
            icon: const Icon(Icons.download_rounded),
            label: Text(s.downloadMyData),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _deleteAccount,
            style: OutlinedButton.styleFrom(foregroundColor: SmartCartColors.danger),
            icon: const Icon(Icons.delete_forever_outlined),
            label: Text(s.deleteMyAccount),
          ),
          const SizedBox(height: 14),
          ElevatedButton.icon(
            onPressed: () => ref.read(authStateProvider.notifier).signOut(),
            icon: const Icon(Icons.logout_rounded),
            label: Text(s.signOut),
          ),
        ],
      ),
    );
  }
}
