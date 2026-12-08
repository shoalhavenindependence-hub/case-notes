import Capacitor
import Foundation
import StoreKit

/// Buying Case Note Keeper Pro on iPhone with Apple's StoreKit 2 (auto-renewing monthly subscription).
/// StoreKit checks Apple's signature on every transaction on the phone; the app then sends the signed
/// transaction (jws) to the Carla script, which turns Pro on for this phone until the period ends.
@objc(ProPurchasePlugin)
public class ProPurchasePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ProPurchasePlugin"
    public let jsName = "ProPurchase"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "product", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "current", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise)
    ]

    private var updates: Task<Void, Never>?

    override public func load() {
        // Renewals, purchases approved later (Ask to Buy) and refunds arrive here.
        updates = Task.detached { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let t) = result {
                    await t.finish()
                    self?.notifyListeners("changed", data: ["productId": t.productID])
                }
            }
        }
    }

    deinit { updates?.cancel() }

    private func info(_ t: Transaction, jws: String) -> [String: Any] {
        var r: [String: Any] = ["jws": jws, "productId": t.productID, "transactionId": String(t.originalID)]
        if let e = t.expirationDate { r["expires"] = e.timeIntervalSince1970 * 1000 }
        return r
    }

    /// {id} -> {price: "A$1.99", name} or {} if the App Store doesn't know the product yet.
    @objc func product(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        Task {
            do {
                guard let p = try await Product.products(for: [id]).first else { call.resolve([:]); return }
                call.resolve(["price": p.displayPrice, "name": p.displayName])
            } catch {
                call.reject("The App Store isn't reachable: \(error.localizedDescription)")
            }
        }
    }

    /// {id} -> {status: "ok", jws, expires, ...} | {status: "cancelled"} | {status: "pending"}
    @objc func buy(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        Task {
            do {
                guard let p = try await Product.products(for: [id]).first else {
                    call.reject("Pro isn't available in the App Store yet. Please try again later.")
                    return
                }
                let result = try await p.purchase()
                switch result {
                case .success(let v):
                    switch v {
                    case .verified(let t):
                        await t.finish()
                        var r = self.info(t, jws: v.jwsRepresentation)
                        r["status"] = "ok"
                        call.resolve(r)
                    case .unverified(_, let err):
                        call.reject("Apple couldn't confirm the purchase: \(err.localizedDescription)")
                    }
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                case .pending:
                    call.resolve(["status": "pending"])
                @unknown default:
                    call.resolve(["status": "cancelled"])
                }
            } catch {
                call.reject("The purchase didn't go through: \(error.localizedDescription)")
            }
        }
    }

    private func latest(_ id: String) async -> [String: Any] {
        for await result in Transaction.currentEntitlements {
            if case .verified(let t) = result, t.productID == id, t.revocationDate == nil {
                return info(t, jws: result.jwsRepresentation)
            }
        }
        return [:]
    }

    /// {id} -> the active subscription's {jws, expires, ...}, or {} when there isn't one.
    @objc func current(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        Task { call.resolve(await self.latest(id)) }
    }

    /// Restore Purchases: asks Apple to sync this Apple ID's purchases, then returns current().
    @objc func restore(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        Task {
            do { try await AppStore.sync() } catch {
                if let e = error as? StoreKitError, case .userCancelled = e { call.resolve([:]); return }
            }
            call.resolve(await self.latest(id))
        }
    }
}
