import AVFoundation

/// Kaira-r shuddho Bangla voice (ElevenLabs, Eleven v3).
/// Bangla-r jonno model obosshoi eleven_v3 hote hobe —
/// Multilingual v2 / Flash v2.5-e Bangla nai.
///
/// Test-er jonno key app-e boshao. App publish korar age
/// nijer server diye call koro, key app-er bhetore rekho na.
final class KairaVoice {
    static let shared = KairaVoice()
    private var player: AVAudioPlayer?

    // MARK: - Ekhane tomar 2ta jinish boshao
    private let apiKey = "YOUR_ELEVENLABS_API_KEY"   // kauke pathaba na
    private let voiceId = "YOUR_VOICE_ID"            // female voice-er ID

    private let modelId = "eleven_v3"

    func speak(_ text: String) async {
        guard apiKey != "YOUR_ELEVENLABS_API_KEY",
              voiceId != "YOUR_VOICE_ID" else {
            print("Kaira voice: age apiKey ar voiceId boshao")
            return
        }

        let url = URL(string: "https://api.elevenlabs.io/v1/text-to-speech/\(voiceId)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(apiKey, forHTTPHeaderField: "xi-api-key")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("audio/mpeg", forHTTPHeaderField: "Accept")

        // Text obosshoi Bangla horofe hote hobe, roman Bangla hole
        // voice bhul porbe.
        let body: [String: Any] = [
            "text": text,
            "model_id": modelId,
            "voice_settings": [
                "stability": 0.5,
                "similarity_boost": 0.75
            ]
        ]
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)

        do {
            let (data, response) = try await URLSession.shared.data(for: request)

            if let http = response as? HTTPURLResponse, http.statusCode != 200 {
                let message = String(data: data, encoding: .utf8) ?? ""
                print("Kaira voice error \(http.statusCode): \(message)")
                return
            }

            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)

            player = try AVAudioPlayer(data: data)
            player?.play()
        } catch {
            print("Kaira voice error:", error)
        }
    }
}

// Use korba eibhabe:
//
// Task {
//     await KairaVoice.shared.speak("শুভ রাত্রি! আমি কাইরা।")
// }
