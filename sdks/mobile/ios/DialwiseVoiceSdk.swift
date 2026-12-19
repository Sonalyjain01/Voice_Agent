import Foundation

/// Dialwise iOS Swift SDK (v0.1.0 - Local Unpublished Package).
/// Authenticate using short-lived session tokens minted by your own backend.
public final class DialwiseVoiceClient {
    private let baseURL: URL
    private let sessionId: String
    private let sessionToken: String

    public init(baseURL: URL, sessionId: String, sessionToken: String) {
        self.baseURL = baseURL
        self.sessionId = sessionId
        self.sessionToken = sessionToken
    }

    public func sendMessage(_ text: String) async throws -> String {
        let endpoint = baseURL.appendingPathComponent("api/v1/voice/sessions/\(sessionId)/message")
        var req = URLRequest(url: endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(sessionToken)", forHTTPHeaderField: "Authorization")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["text": text])
        let (data, _) = try await URLSession.shared.data(for: req)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return (json?["reply"] as? String) ?? ""
    }
}
