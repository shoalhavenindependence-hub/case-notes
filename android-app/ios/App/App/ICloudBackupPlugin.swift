import Capacitor
import Foundation

/// Automatic iCloud backup for the iPhone app. No sign-in: it uses the iCloud account already on the phone.
/// Writes two files to iCloud Drive › Case Note Keeper (visible in the Files app):
///   "Case Note Keeper backup.json"  everything the app needs to restore notes on a new iPhone
///   "All case notes.csv"            a spreadsheet of every note, to open in Numbers or Excel
///   "<Client>.csv"                  one spreadsheet per client (like the Google Drive backup)
@objc(ICloudBackupPlugin)
public class ICloudBackupPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ICloudBackupPlugin"
    public let jsName = "ICloudBackup"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveReport", returnType: CAPPluginReturnPromise)
    ]

    static let containerID = "iCloud.com.shoalhavenindependence.casenotes"
    static let backupName = "Case Note Keeper backup.json"
    static let sheetName = "All case notes.csv"
    static let offMessage = "Not backing up to iCloud. To turn it on, open the Settings app, tap your name, then iCloud, and turn on iCloud Drive."

    private let queue = DispatchQueue(label: "casenotes.icloud-backup")

    /// The app's Documents folder in iCloud Drive, or nil when iCloud Drive is off.
    private func folder() -> URL? {
        let fm = FileManager.default
        guard fm.ubiquityIdentityToken != nil,
              let root = fm.url(forUbiquityContainerIdentifier: Self.containerID) else { return nil }
        let docs = root.appendingPathComponent("Documents", isDirectory: true)
        try? fm.createDirectory(at: docs, withIntermediateDirectories: true)
        return docs
    }

    private func write(_ text: String, to url: URL) throws {
        var coordError: NSError?
        var writeError: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &coordError) { u in
            do { try Data(text.utf8).write(to: u, options: .atomic) } catch { writeError = error }
        }
        if let e = coordError { throw e }
        if let e = writeError { throw e }
    }

    @objc func save(_ call: CAPPluginCall) {
        let json = call.getString("json") ?? ""
        let csv = call.getString("csv") ?? ""
        let sheets = call.getArray("sheets", JSObject.self) ?? []
        queue.async {
            guard let dir = self.folder() else { call.reject(Self.offMessage); return }
            do {
                if !json.isEmpty { try self.write(json, to: dir.appendingPathComponent(Self.backupName)) }
                if !csv.isEmpty { try self.write(csv, to: dir.appendingPathComponent(Self.sheetName)) }
                // Per-client spreadsheets; remove ones for clients that no longer have notes.
                var keep = Set<String>([Self.sheetName])
                for sheet in sheets {
                    guard let name = sheet["name"] as? String, let text = sheet["csv"] as? String else { continue }
                    var safe = name.components(separatedBy: CharacterSet(charactersIn: "/\\:*?\"<>|\n\r\t")).joined(separator: "-")
                        .trimmingCharacters(in: .whitespacesAndNewlines)
                    while safe.hasPrefix(".") { safe.removeFirst() }
                    if safe.isEmpty { safe = "Client" }
                    var file = safe + ".csv"
                    var i = 2
                    while keep.contains(file) { file = safe + " (\(i)).csv"; i += 1 }
                    keep.insert(file)
                    try self.write(text, to: dir.appendingPathComponent(file))
                }
                if !sheets.isEmpty, let items = try? FileManager.default.contentsOfDirectory(atPath: dir.path) {
                    for item in items where item.hasSuffix(".csv") && !keep.contains(item) {
                        let url = dir.appendingPathComponent(item)
                        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forDeleting, error: nil) { u in
                            try? FileManager.default.removeItem(at: u)
                        }
                    }
                }
                call.resolve()
            } catch {
                call.reject("The iCloud backup didn't save: \(error.localizedDescription)")
            }
        }
    }

    /// Saves an incident report as a text file in iCloud Drive › Case Note Keeper › Incident reports.
    /// {name, text, old}: "old" is the file name of an earlier save of the same report, which is replaced. Returns {file}.
    @objc func saveReport(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? "Incident report"
        let text = call.getString("text") ?? ""
        let old = call.getString("old") ?? ""
        queue.async {
            guard let docs = self.folder() else { call.reject(Self.offMessage); return }
            let dir = docs.appendingPathComponent("Incident reports", isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                var safe = name.components(separatedBy: CharacterSet(charactersIn: "/\\:*?\"<>|\n\r\t")).joined(separator: "-")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                while safe.hasPrefix(".") { safe.removeFirst() }
                if safe.isEmpty { safe = "Incident report" }
                var file = safe + ".txt"
                var i = 2
                while file != old && FileManager.default.fileExists(atPath: dir.appendingPathComponent(file).path) {
                    file = safe + " (\(i)).txt"; i += 1
                }
                try self.write(text, to: dir.appendingPathComponent(file))
                if !old.isEmpty && old != file && !old.contains("/") {
                    let url = dir.appendingPathComponent(old)
                    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forDeleting, error: nil) { u in
                        try? FileManager.default.removeItem(at: u)
                    }
                }
                call.resolve(["file": file])
            } catch {
                call.reject("The report didn't save to iCloud Drive: \(error.localizedDescription).")
            }
        }
    }

    /// Returns {json} from the iCloud backup, downloading it first if this is a new iPhone. {} if there is none.
    @objc func load(_ call: CAPPluginCall) {
        queue.async {
            guard let dir = self.folder() else { call.resolve([:]); return }
            let fm = FileManager.default
            let url = dir.appendingPathComponent(Self.backupName)
            // On a new iPhone the file may still be only in iCloud: ask for it and wait up to 30 seconds.
            let deadline = Date().addingTimeInterval(30)
            while Date() < deadline {
                try? fm.startDownloadingUbiquitousItem(at: url)
                if fm.fileExists(atPath: url.path) {
                    let status = (try? url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]))?.ubiquitousItemDownloadingStatus
                    if status == nil || status == .current || status == .downloaded { break }
                }
                Thread.sleep(forTimeInterval: 0.5)
            }
            guard fm.fileExists(atPath: url.path) else { call.resolve([:]); return }
            var text: String?
            var coordError: NSError?
            NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &coordError) { u in
                text = try? String(contentsOf: u, encoding: .utf8)
            }
            if let t = text { call.resolve(["json": t]) } else { call.resolve([:]) }
        }
    }
}
