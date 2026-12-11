import Foundation
import UIKit
import Flutter

@main
@objc class AppDelegate: FlutterAppDelegate {
    private var privacyCoverView: UIView?

    override func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        GeneratedPluginRegistrant.register(with: self)

        if let controller = window?.rootViewController as? FlutterViewController {
            let channel = FlutterMethodChannel(
                name: "com.smartcart.app/privacy",
                binaryMessenger: controller.binaryMessenger
            )
            channel.setMethodCallHandler { [weak self] call, result in
                if call.method == "setScreenSecure" {
                    let enabled = (call.arguments as? [String: Any])?["enabled"] as? Bool ?? false
                    self?.privacyProtectionEnabled = enabled
                    result(nil)
                } else {
                    result(FlutterMethodNotImplemented)
                }
            }
        }
        return super.application(application, didFinishLaunchingWithOptions: launchOptions)
    }

    private var privacyProtectionEnabled: Bool = false

    override func applicationWillResignActive(_ application: UIApplication) {
        super.applicationWillResignActive(application)
        guard privacyProtectionEnabled, let window = window else { return }
        if privacyCoverView == nil {
            let blurEffect = UIBlurEffect(style: .dark)
            let blurView = UIVisualEffectView(effect: blurEffect)
            blurView.frame = window.bounds
            blurView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            privacyCoverView = blurView
        }
        if let cover = privacyCoverView, cover.superview == nil {
            window.addSubview(cover)
        }
    }

    override func applicationDidBecomeActive(_ application: UIApplication) {
        super.applicationDidBecomeActive(application)
        privacyCoverView?.removeFromSuperview()
    }
}
