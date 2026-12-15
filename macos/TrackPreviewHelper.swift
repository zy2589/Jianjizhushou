import Foundation
import AVFoundation

// Flatten an edit list into a self-contained QuickTime movie without encoding.
// A header-only reference movie cannot be decoded through WKWebView's HTTP URL.
private struct Request: Decodable { let input: String; let output: String; let audioInput: String; let ranges: [[Double]] }
@main struct TrackPreviewHelper {
    static func main() {
        do {
            guard CommandLine.arguments.count == 2 else { throw NSError(domain: "TrackPreview", code: 1) }
            let request = try JSONDecoder().decode(Request.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
            guard !request.ranges.isEmpty, request.ranges.count <= 4096,
                  request.input != request.output, !FileManager.default.fileExists(atPath: request.output) else {
                throw NSError(domain: "TrackPreview", code: 2)
            }
            let movie = AVMutableMovie()
            movie.defaultMediaDataStorage = AVMediaDataStorage(url: URL(fileURLWithPath: request.output), options: nil)
            let source = AVMutableMovie(url: URL(fileURLWithPath: request.input), options: nil)
            guard !source.tracks(withMediaType: .video).isEmpty else { throw NSError(domain: "TrackPreview", code: 3) }
            for track in source.tracks where track.mediaType != .video { source.removeTrack(track) }
            for range in request.ranges {
                guard range.count == 2, range.allSatisfy({ $0.isFinite }), range[0] >= 0,
                      range[1] > range[0], range[1] <= source.duration.seconds + 0.1 else {
                    throw NSError(domain: "TrackPreview", code: 4)
                }
                let start = CMTime(seconds: range[0], preferredTimescale: 60000)
                let end = CMTimeMinimum(CMTime(seconds: range[1], preferredTimescale: 60000), source.duration)
                try movie.insertTimeRange(CMTimeRange(start: start, end: end), of: source, at: movie.duration, copySampleData: true)
            }
            let audio = AVMutableMovie(url: URL(fileURLWithPath: request.audioInput), options: nil)
            guard let audioSource = audio.tracks(withMediaType: .audio).first,
                  let audioTrack = movie.addMutableTrack(withMediaType: .audio, copySettingsFrom: audioSource, options: nil) else {
                throw NSError(domain: "TrackPreview", code: 5)
            }
            let duration = CMTime(seconds: request.ranges.reduce(0) { $0 + $1[1] - $1[0] }, preferredTimescale: 60000)
            try audioTrack.insertTimeRange(CMTimeRange(start: .zero, duration: CMTimeMinimum(duration, audio.duration)), of: audioSource, at: .zero, copySampleData: true)
            try movie.writeHeader(to: URL(fileURLWithPath: request.output), fileType: .mov, options: .addMovieHeaderToDestination)
            let response: [String: Any] = ["duration": movie.duration.seconds, "reencoded": false]
            print(String(decoding: try JSONSerialization.data(withJSONObject: response), as: UTF8.self))
        } catch {
            FileHandle.standardError.write(Data("Native track preview assembly failed: \(error.localizedDescription)\n".utf8))
            exit(1)
        }
    }
}
