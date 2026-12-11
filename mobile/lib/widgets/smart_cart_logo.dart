import 'package:flutter/material.dart';

import '../core/theme/smart_cart_theme.dart';

class SmartCartLogo extends StatelessWidget {
  const SmartCartLogo({
    super.key,
    this.size = 44,
    this.showWordmark = true,
    this.showTagline = false,
    this.tagline = 'Scan. Know. Shop smart.',
    this.darkBackground = false,
  });

  final double size;
  final bool showWordmark;
  final bool showTagline;
  final String tagline;
  final bool darkBackground;

  @override
  Widget build(BuildContext context) {
    final isDark = darkBackground || Theme.of(context).brightness == Brightness.dark;
    final smartColor = isDark ? Colors.white : SmartCartColors.navyDark;
    final cartColor = isDark ? SmartCartColors.tealBright : SmartCartColors.tealDeep;
    final tagColor = isDark ? Colors.white70 : SmartCartColors.slateText;

    final iconWidget = Semantics(
      label: 'Smart Cart logo',
      image: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(size * 0.25),
        child: Image.asset(
          'assets/images/pwa-512x512.png',
          width: size,
          height: size,
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => _FallbackLogoMark(size: size),
        ),
      ),
    );

    if (!showWordmark) {
      return iconWidget;
    }

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        iconWidget,
        const SizedBox(width: 12),
        Flexible(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text.rich(
                TextSpan(
                  children: [
                    TextSpan(
                      text: 'Smart ',
                      style: TextStyle(
                        color: smartColor,
                        fontWeight: FontWeight.w900,
                        fontSize: size * 0.48,
                        letterSpacing: -0.5,
                      ),
                    ),
                    TextSpan(
                      text: 'Cart',
                      style: TextStyle(
                        color: cartColor,
                        fontWeight: FontWeight.w900,
                        fontSize: size * 0.48,
                        letterSpacing: -0.5,
                      ),
                    ),
                  ],
                ),
              ),
              if (showTagline)
                Text(
                  tagline,
                  style: TextStyle(
                    color: tagColor,
                    fontSize: (size * 0.23).clamp(11.0, 14.0),
                    fontWeight: FontWeight.w500,
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _FallbackLogoMark extends StatelessWidget {
  const _FallbackLogoMark({required this.size});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [SmartCartColors.navySurface, SmartCartColors.navyDark],
        ),
        borderRadius: BorderRadius.circular(size * 0.25),
      ),
      child: Icon(
        Icons.shopping_cart_outlined,
        color: SmartCartColors.tealBright,
        size: size * 0.56,
      ),
    );
  }
}
