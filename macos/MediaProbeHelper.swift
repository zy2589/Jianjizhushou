import Foundation
import AVFoundation

@main struct MediaProbeHelper {
    static func main() async {
        guard CommandLine.arguments.count == 2 else { return }
        let url = URL(fileURLWithPath: CommandLine.arguments[1])
        let asset = AVURLAsset(url: url)
        do {
            let playable = try await asset.load(.isPlayable)
            let duration = try await asset.load(.duration).seconds
            let tracks = try await asset.loadTracks(withMediaType: .video)
            let result: [String: Any] = ["playable": playable, "duration": duration.isFinite ? duration : 0, "hasVideo": !tracks.isEmpty]
            let data = try JSONSerialization.data(withJSONObject: result)
            print(String(decoding: data, as: UTF8.self))
        } catch {
            print("{\"playable\":false,\"duration\":0,\"hasVideo\":false}")
        }
    }
}
