# Keep Google ML Kit barcode scanner and Flutter classes for R8 release builds
-keep class com.google.mlkit.** { *; }
-dontwarn com.google.mlkit.**
-keep class androidx.biometric.** { *; }
-keepattributes *Annotation*
