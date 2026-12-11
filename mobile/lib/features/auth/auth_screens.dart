import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/security/screen_privacy_service.dart';
import '../../core/theme/smart_cart_theme.dart';
import '../../providers/app_providers.dart';
import '../../widgets/app_chrome.dart';
import '../../widgets/smart_cart_logo.dart';

class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  final _identifierCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    ScreenPrivacyService.setSensitiveScreenProtected(true);
  }

  @override
  void dispose() {
    ScreenPrivacyService.setSensitiveScreenProtected(false);
    _identifierCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authStateProvider.notifier).signIn(
            _identifierCtrl.text,
            _passwordCtrl.text,
          );
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;
    final auth = ref.watch(authStateProvider);

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          tooltip: 'Back',
          onPressed: () => context.go('/welcome'),
        ),
        title: Text(s.signIn),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Center(child: SmartCartLogo(size: 50, showTagline: true)),
              const SizedBox(height: 18),
              if (auth.sessionExpiredNotice)
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: SmartCartColors.gold.withOpacity(0.2),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Text(
                    'Your session expired or was signed out. Please sign in again.',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              if (_error != null)
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: SmartCartColors.danger.withOpacity(0.12),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: SmartCartColors.danger, fontWeight: FontWeight.w700),
                  ),
                ),
              TextField(
                controller: _identifierCtrl,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.next,
                decoration: const InputDecoration(
                  labelText: 'Email or phone (+254...)',
                  prefixIcon: Icon(Icons.person_outline_rounded),
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _passwordCtrl,
                obscureText: _obscure,
                onSubmitted: (_) => _busy ? null : _submit(),
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                    tooltip: 'Show or hide password',
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              ElevatedButton(
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2.5),
                      )
                    : Text(s.signIn),
              ),
              const SizedBox(height: 10),
              TextButton(
                onPressed: () => context.go('/forgot-password'),
                child: Text(s.forgotPassword),
              ),
              OutlinedButton(
                onPressed: () => context.go('/sign-up'),
                child: Text(s.signUp),
              ),
              const SizedBox(height: 16),
              NoPaymentNoticeCard(strings: s),
            ],
          ),
        ),
      ),
    );
  }
}

class SignUpScreen extends ConsumerStatefulWidget {
  const SignUpScreen({super.key});

  @override
  ConsumerState<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends ConsumerState<SignUpScreen> {
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  bool _acceptedTerms = false;
  bool _acceptedPrivacy = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    ScreenPrivacyService.setSensitiveScreenProtected(true);
  }

  @override
  void dispose() {
    ScreenPrivacyService.setSensitiveScreenProtected(false);
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_acceptedTerms || !_acceptedPrivacy) {
      setState(() => _error = 'Please accept both the Terms of Use and Privacy Notice to continue.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authStateProvider.notifier).register(
            name: _nameCtrl.text,
            email: _emailCtrl.text,
            phone: _phoneCtrl.text,
            password: _passwordCtrl.text,
            acceptedTerms: _acceptedTerms,
            acceptedPrivacy: _acceptedPrivacy,
          );
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;
    final cfg = ref.watch(appConfigProvider).valueOrNull;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          tooltip: 'Back',
          onPressed: () => context.go('/sign-in'),
        ),
        title: Text(s.signUp),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Center(child: SmartCartLogo(size: 46)),
              const SizedBox(height: 14),
              if (_error != null)
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: SmartCartColors.danger.withOpacity(0.12),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: SmartCartColors.danger, fontWeight: FontWeight.w700),
                  ),
                ),
              TextField(
                controller: _nameCtrl,
                decoration: const InputDecoration(labelText: 'Full name'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email address'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'Kenyan phone (+2547XXXXXXXX)'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _passwordCtrl,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Password (min 8 chars, upper, lower, number, special)',
                ),
              ),
              const SizedBox(height: 12),
              CheckboxListTile(
                value: _acceptedTerms,
                onChanged: (v) => setState(() => _acceptedTerms = v == true),
                title: Text('${s.acceptLegalPrefix}${s.termsOfUse} (v${cfg?.termsVersion ?? '2026-04-01'})'),
                subtitle: Text(s.noPaymentNotice),
                controlAffinity: ListTileControlAffinity.leading,
              ),
              CheckboxListTile(
                value: _acceptedPrivacy,
                onChanged: (v) => setState(() => _acceptedPrivacy = v == true),
                title: Text('${s.acceptLegalPrefix}${s.privacyNotice} (v${cfg?.privacyVersion ?? '2026-04-01'})'),
                subtitle: const Text(
                  'Location is read only on tap; scanned barcodes, cart sync, and push tokens follow Kenya Data Protection Act rules.',
                ),
                controlAffinity: ListTileControlAffinity.leading,
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2.5),
                      )
                    : Text(s.signUp),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _identifierCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  int _mode = 0; // 0 = admin-assisted request (free), 1 = email OTP
  bool _otpSent = false;
  bool _busy = false;
  String? _statusMsg;

  @override
  void dispose() {
    _identifierCtrl.dispose();
    _nameCtrl.dispose();
    _noteCtrl.dispose();
    _otpCtrl.dispose();
    _newPassCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitAdminRequest() async {
    setState(() {
      _busy = true;
      _statusMsg = null;
    });
    try {
      final msg = await ref.read(apiClientProvider).requestAdminPasswordReset(
            identifier: _identifierCtrl.text,
            fullName: _nameCtrl.text,
            note: _noteCtrl.text,
          );
      setState(() => _statusMsg = msg);
    } catch (e) {
      setState(() => _statusMsg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendOtp() async {
    setState(() {
      _busy = true;
      _statusMsg = null;
    });
    try {
      final lang = ref.read(settingsProvider).languageCode;
      final msg = await ref.read(apiClientProvider).sendPasswordOtp(
            identifier: _identifierCtrl.text,
            language: lang,
          );
      setState(() {
        _otpSent = true;
        _statusMsg = msg;
      });
    } catch (e) {
      setState(() => _statusMsg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmOtpReset() async {
    setState(() {
      _busy = true;
      _statusMsg = null;
    });
    try {
      final msg = await ref.read(apiClientProvider).resetPasswordWithOtp(
            identifier: _identifierCtrl.text,
            code: _otpCtrl.text,
            newPassword: _newPassCtrl.text,
          );
      setState(() => _statusMsg = msg);
    } catch (e) {
      setState(() => _statusMsg = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          tooltip: 'Back',
          onPressed: () => context.go('/sign-in'),
        ),
        title: Text(s.forgotPassword),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SegmentedButton<int>(
                segments: const [
                  ButtonSegment(value: 0, label: Text('Admin Help (Free)')),
                  ButtonSegment(value: 1, label: Text('Email OTP')),
                ],
                selected: {_mode},
                onSelectionChanged: (v) => setState(() {
                  _mode = v.first;
                  _statusMsg = null;
                }),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _identifierCtrl,
                decoration: const InputDecoration(labelText: 'Email or phone (+254...)'),
              ),
              const SizedBox(height: 12),
              if (_mode == 0) ...[
                TextField(
                  controller: _nameCtrl,
                  decoration: const InputDecoration(labelText: 'Full name on account'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _noteCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'Optional note for support'),
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: _busy ? null : _submitAdminRequest,
                  child: const Text('Submit reset help request'),
                ),
              ] else ...[
                if (!_otpSent)
                  ElevatedButton(
                    onPressed: _busy ? null : _sendOtp,
                    child: const Text('Send email verification code'),
                  )
                else ...[
                  TextField(
                    controller: _otpCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: '6-digit email code'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _newPassCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'New strong password'),
                  ),
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: _busy ? null : _confirmOtpReset,
                    child: const Text('Set new password'),
                  ),
                ],
              ],
              if (_statusMsg != null) ...[
                const SizedBox(height: 16),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Text(_statusMsg!, style: const TextStyle(fontWeight: FontWeight.w600)),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class BiometricLockScreen extends ConsumerWidget {
  const BiometricLockScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(settingsProvider).strings;

    return Scaffold(
      backgroundColor: SmartCartColors.navyDark,
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const SmartCartLogo(size: 56, darkBackground: true),
                const SizedBox(height: 24),
                const Icon(Icons.fingerprint_rounded, color: SmartCartColors.tealBright, size: 64),
                const SizedBox(height: 16),
                Text(
                  s.biometricUnlockLabel,
                  style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 20),
                ElevatedButton.icon(
                  onPressed: () => ref.read(authStateProvider.notifier).unlockWithBiometrics(),
                  icon: const Icon(Icons.lock_open_rounded),
                  label: const Text('Unlock'),
                ),
                const SizedBox(height: 12),
                TextButton(
                  onPressed: () => ref.read(authStateProvider.notifier).signOut(),
                  child: Text(s.signOut, style: const TextStyle(color: Colors.white70)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
