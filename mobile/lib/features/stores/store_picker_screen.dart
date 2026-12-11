import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/smart_cart_theme.dart';
import '../../models/models.dart';
import '../../providers/app_providers.dart';

class StorePickerScreen extends ConsumerStatefulWidget {
  const StorePickerScreen({super.key});

  @override
  ConsumerState<StorePickerScreen> createState() => _StorePickerScreenState();
}

class _StorePickerScreenState extends ConsumerState<StorePickerScreen> {
  List<Supermarket> _supermarkets = [];
  List<Branch> _branches = [];
  Supermarket? _selectedSm;
  bool _loading = true;
  bool _locating = false;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    _loadStores();
  }

  Future<void> _loadStores({double? lat, double? lng}) async {
    setState(() {
      _loading = true;
      _statusMsg = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      final sms = await api.getSupermarkets();
      final activeSms = sms.where((s) => s.status == 'active').toList();
      final chosenSm = _selectedSm ?? (activeSms.isNotEmpty ? activeSms.first : null);
      final branches = await api.getBranches(
        supermarketId: chosenSm?.id,
        lat: lat,
        lng: lng,
      );
      if (mounted) {
        setState(() {
          _supermarkets = activeSms;
          _selectedSm = chosenSm;
          _branches = branches;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _statusMsg = e.toString();
        });
      }
    }
  }

  Future<void> _findNearestBranch() async {
    setState(() {
      _locating = true;
      _statusMsg = null;
    });
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        setState(() => _statusMsg = 'Location services are off. You can still choose a branch below.');
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        setState(() => _statusMsg = 'Location permission declined. Choose your branch manually below.');
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 10),
        ),
      );
      await _loadStores(lat: pos.latitude, lng: pos.longitude);
    } catch (_) {
      if (mounted) {
        setState(() => _statusMsg = 'Could not read current location. Choose your branch manually below.');
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _pickBranch(Branch branch) async {
    try {
      await ref.read(shoppingProvider.notifier).selectBranch(_selectedSm, branch);
      if (mounted) context.go('/scan');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(settingsProvider).strings;

    return Scaffold(
      appBar: AppBar(
        title: Text(s.selectStoreTitle),
        actions: [
          IconButton(
            icon: const Icon(Icons.settings_outlined),
            tooltip: s.tabSettings,
            onPressed: () => context.go('/settings'),
          ),
        ],
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      OutlinedButton.icon(
                        onPressed: _locating ? null : _findNearestBranch,
                        icon: _locating
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.my_location_rounded),
                        label: Text(s.findNearestBranch),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        s.locationDisclosure,
                        style: const TextStyle(fontSize: 12, color: SmartCartColors.slateText),
                      ),
                    ],
                  ),
                ),
              ),
              if (_statusMsg != null) ...[
                const SizedBox(height: 10),
                Text(_statusMsg!, style: const TextStyle(color: SmartCartColors.warning, fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 12),
              if (_supermarkets.isNotEmpty)
                DropdownButtonFormField<Supermarket>(
                  value: _selectedSm,
                  decoration: const InputDecoration(labelText: 'Supermarket chain'),
                  items: _supermarkets
                      .map((sm) => DropdownMenuItem(value: sm, child: Text('${sm.name} (${sm.city})')))
                      .toList(),
                  onChanged: (sm) {
                    setState(() => _selectedSm = sm);
                    _loadStores();
                  },
                ),
              const SizedBox(height: 14),
              Expanded(
                child: _loading
                    ? const Center(child: CircularProgressIndicator())
                    : _branches.isEmpty
                        ? const Center(child: Text('No active branches available right now.'))
                        : ListView.separated(
                            itemCount: _branches.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 10),
                            itemBuilder: (context, idx) {
                              final b = _branches[idx];
                              return Card(
                                child: ListTile(
                                  minVerticalPadding: 12,
                                  leading: const Icon(Icons.storefront_rounded, color: SmartCartColors.tealDeep),
                                  title: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w800)),
                                  subtitle: Text(
                                    '${b.city} • ${b.address}${b.distanceKm != null ? ' (${b.distanceKm!.toStringAsFixed(1)} km)' : ''}',
                                  ),
                                  trailing: const Icon(Icons.chevron_right_rounded),
                                  onTap: () => _pickBranch(b),
                                ),
                              );
                            },
                          ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
