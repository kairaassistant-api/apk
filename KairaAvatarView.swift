import SwiftUI
import AVFoundation

/// Kaira free avatar animation — kono API khoroch nai.
/// Audio-r shobdo onujayi matha dulbe, halka nishshash-er moto
/// scale hobe, ar chokh pitpit korbe (blink chhobi thakle).
///
/// Lagbe:
/// 1. Assets-e Kaira-r chhobi, naam: kaira
/// 2. App bundle-e greeting MP3, naam: kaira-greeting-bangla.mp3
/// 3. Optional: chokh bondho chhobi, naam: kaira_blink
///    Optional: mukh khola chhobi, naam: kaira_talk
///    Ei 2ta na thakleo code cholbe, shudhu matha/nishshash animation hobe.
///
/// Sotti kotha: ekta sthir chhobi diye haat-er ongovongi hobe na.
/// Eta free-te shobcheye live lagar upay.
struct KairaAvatarView: View {
    @StateObject private var avatar = KairaAvatarPlayer()
    @State private var breathing = false

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.ignoresSafeArea()

            ZStack {
                Image("kaira")
                    .resizable()
                    .scaledToFill()

                if UIImage(named: "kaira_talk") != nil {
                    Image("kaira_talk")
                        .resizable()
                        .scaledToFill()
                        .opacity(avatar.isTalking ? Double(avatar.level) : 0)
                }

                if UIImage(named: "kaira_blink") != nil {
                    Image("kaira_blink")
                        .resizable()
                        .scaledToFill()
                        .opacity(avatar.isBlinking ? 1 : 0)
                }
            }
            .scaleEffect(breathing ? 1.015 : 1.0)
            .rotationEffect(.degrees(avatar.isTalking ? Double(avatar.level) * 1.2 - 0.6 : 0))
            .offset(y: avatar.isTalking ? CGFloat(avatar.level) * 4 : 0)
            .animation(.easeInOut(duration: 0.12), value: avatar.level)
            .animation(.easeInOut(duration: 0.08), value: avatar.isBlinking)
            .ignoresSafeArea()

            VStack(spacing: 12) {
                Text("শুভ রাত্রি! আমি কাইরা।")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .shadow(radius: 4)

                Button(avatar.isTalking ? "Bolche..." : "Kaira-ke bolao") {
                    avatar.playGreeting()
                }
                .buttonStyle(.borderedProminent)
                .disabled(avatar.isTalking)
            }
            .padding(.bottom, 32)
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 2.2).repeatForever(autoreverses: true)) {
                breathing = true
            }
            avatar.startBlinking()
        }
        .onDisappear {
            avatar.stop()
        }
    }
}

@MainActor
final class KairaAvatarPlayer: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published var level: Float = 0      // 0...1, shobder jore
    @Published var isTalking = false
    @Published var isBlinking = false

    private var player: AVAudioPlayer?
    private var meterTimer: Timer?
    private var blinkTask: Task<Void, Never>?

    func playGreeting() {
        guard let url = Bundle.main.url(forResource: "kaira-greeting-bangla", withExtension: "mp3") else {
            print("Kaira avatar: kaira-greeting-bangla.mp3 app-e add kora hoy nai")
            return
        }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
            player = try AVAudioPlayer(contentsOf: url)
            player?.delegate = self
            player?.isMeteringEnabled = true
            player?.prepareToPlay()
            player?.play()
            isTalking = true
            startMetering()
        } catch {
            print("Kaira avatar error:", error)
        }
    }

    func startBlinking() {
        blinkTask?.cancel()
        blinkTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: UInt64.random(in: 2_800_000_000...4_500_000_000))
                guard let self, !Task.isCancelled else { return }
                self.isBlinking = true
                try? await Task.sleep(nanoseconds: 140_000_000)
                self.isBlinking = false
            }
        }
    }

    func stop() {
        meterTimer?.invalidate()
        blinkTask?.cancel()
        player?.stop()
        level = 0
        isTalking = false
    }

    private func startMetering() {
        meterTimer?.invalidate()
        meterTimer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self, let player = self.player, player.isPlaying else { return }
                player.updateMeters()
                // -50 dB (chup) theke 0 dB (jore) ke 0...1 banano
                let power = player.averagePower(forChannel: 0)
                self.level = max(0, min(1, (power + 50) / 50))
            }
        }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            self.meterTimer?.invalidate()
            self.level = 0
            self.isTalking = false
        }
    }
}

// Use korba eibhabe:
//
// struct ContentView: View {
//     var body: some View {
//         KairaAvatarView()
//     }
// }
