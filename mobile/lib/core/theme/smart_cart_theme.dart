import 'package:flutter/material.dart';

class SmartCartColors {
  SmartCartColors._();

  static const Color navyDark = Color(0xFF0B1220);
  static const Color navySurface = Color(0xFF1E293B);
  static const Color navyCard = Color(0xFF162032);
  static const Color tealBright = Color(0xFF34D399);
  static const Color tealPrimary = Color(0xFF14B8A6);
  static const Color tealDeep = Color(0xFF059669);
  static const Color gold = Color(0xFFFBBF24);
  static const Color slateLight = Color(0xFFF8FAFC);
  static const Color slateBorder = Color(0xFFE2E8F0);
  static const Color slateText = Color(0xFF475569);
  static const Color danger = Color(0xFFDC2626);
  static const Color warning = Color(0xFFD97706);
}

class SmartCartTheme {
  SmartCartTheme._();

  static ThemeData light({bool highContrast = false}) {
    final colorScheme = highContrast
        ? const ColorScheme.light(
            primary: Color(0xFF047857),
            onPrimary: Colors.white,
            secondary: Color(0xFFB45309),
            onSecondary: Colors.white,
            surface: Colors.white,
            onSurface: Colors.black,
            error: Color(0xFFB91C1C),
            onError: Colors.white,
            outline: Colors.black,
          )
        : const ColorScheme.light(
            primary: SmartCartColors.tealDeep,
            onPrimary: Colors.white,
            secondary: SmartCartColors.gold,
            onSecondary: SmartCartColors.navyDark,
            surface: SmartCartColors.slateLight,
            onSurface: SmartCartColors.navyDark,
            error: SmartCartColors.danger,
            onError: Colors.white,
            outline: SmartCartColors.slateBorder,
          );

    return _buildTheme(
      colorScheme: colorScheme,
      scaffoldBg: highContrast ? Colors.white : SmartCartColors.slateLight,
      cardBg: Colors.white,
      borderColor: highContrast ? Colors.black : SmartCartColors.slateBorder,
      highContrast: highContrast,
    );
  }

  static ThemeData dark({bool highContrast = false}) {
    final colorScheme = highContrast
        ? const ColorScheme.dark(
            primary: SmartCartColors.tealBright,
            onPrimary: Colors.black,
            secondary: SmartCartColors.gold,
            onSecondary: Colors.black,
            surface: Colors.black,
            onSurface: Colors.white,
            error: Color(0xFFF87171),
            onError: Colors.black,
            outline: Colors.white,
          )
        : const ColorScheme.dark(
            primary: SmartCartColors.tealBright,
            onPrimary: SmartCartColors.navyDark,
            secondary: SmartCartColors.gold,
            onSecondary: SmartCartColors.navyDark,
            surface: SmartCartColors.navySurface,
            onSurface: Colors.white,
            error: Color(0xFFF87171),
            onError: SmartCartColors.navyDark,
            outline: Color(0xFF334155),
          );

    return _buildTheme(
      colorScheme: colorScheme,
      scaffoldBg: highContrast ? Colors.black : SmartCartColors.navyDark,
      cardBg: highContrast ? const Color(0xFF0F172A) : SmartCartColors.navySurface,
      borderColor: highContrast ? Colors.white : const Color(0xFF334155),
      highContrast: highContrast,
    );
  }

  static ThemeData _buildTheme({
    required ColorScheme colorScheme,
    required Color scaffoldBg,
    required Color cardBg,
    required Color borderColor,
    required bool highContrast,
  }) {
    final borderWidth = highContrast ? 2.0 : 1.0;

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: scaffoldBg,
      materialTapTargetSize: MaterialTapTargetSize.padded,
      visualDensity: VisualDensity.standard,
      appBarTheme: AppBarTheme(
        backgroundColor: colorScheme.brightness == Brightness.dark
            ? SmartCartColors.navyDark
            : Colors.white,
        foregroundColor: colorScheme.onSurface,
        elevation: 0,
        centerTitle: false,
      ),
      cardTheme: CardThemeData(
        color: cardBg,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: borderColor, width: borderWidth),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          minimumSize: const Size(48, 48),
          backgroundColor: colorScheme.primary,
          foregroundColor: colorScheme.onPrimary,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(48, 48),
          side: BorderSide(color: borderColor, width: borderWidth),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          minimumSize: const Size(48, 48),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          minimumSize: const Size(48, 48),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: cardBg,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: borderColor, width: borderWidth),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: borderColor, width: borderWidth),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.primary, width: 2.0),
        ),
      ),
    );
  }
}
