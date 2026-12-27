import AVFoundation
import Darwin
import Accelerate
import Foundation
import ImageIO
import VideoToolbox

private struct Overlay: Decodable {
    let start: Double
    let end: Double
    let path: String?
}

private func failure(_ message: String) -> NSError {
    NSError(domain: "CaptionComposite", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

private struct CaptionPatch {
    let pixels: Data
    let x: Int
    let y: Int
    let width: Int
    let height: Int

    func blend(into address: UnsafeMutableRawPointer, stride: Int) throws {
        var destination = vImage_Buffer(data: address.advanced(by: y * stride + x * 4),
                                       height: UInt(height), width: UInt(width), rowBytes: stride)
        var background = destination
        let status = pixels.withUnsafeBytes { data in
            var overlay = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: data.baseAddress!),
                                       height: UInt(height), width: UInt(width), rowBytes: width * 4)
            return vImagePremultipliedAlphaBlend_BGRA8888(&overlay, &background, &destination,
                                                        vImage_Flags(kvImageDoNotTile))
        }
        guard status == kvImageNoError else { throw failure("Subtitle blend failed: \(status)") }
    }
}

private func subtitleTexture(_ path: String, colorSpace: CGColorSpace,
                             width: Int, height: Int) throws -> CaptionPatch? {
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          image.width == width, image.height == height,
          let bitmap = CGContext(data: nil, width: image.width, height: image.height,
                                 bitsPerComponent: 8, bytesPerRow: image.width * 4,
                                 space: colorSpace,
                                 bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
          let data = bitmap.data else { throw failure("Unreadable caption texture") }
    bitmap.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    let pixels = data.assumingMemoryBound(to: UInt32.self)
    var left = image.width, right = -1, top = image.height, bottom = -1
    for row in 0..<image.height {
        let line = pixels.advanced(by: row*image.width)
        var first = 0
        while first < image.width && line[first] == 0 { first += 1 }
        if first == image.width { continue }
        var last = image.width-1
        while line[last] == 0 { last -= 1 }
        left = min(left,first)
        right = max(right,last)
        top = min(top,row)
        bottom = row
    }
    guard right >= left else { return nil }
    let patchWidth = right-left+1, patchHeight = bottom-top+1
    var patch = Data(count: patchWidth*patchHeight*4)
    patch.withUnsafeMutableBytes { bytes in
        for row in 0..<patchHeight {
            memcpy(bytes.baseAddress!.advanced(by: row*patchWidth*4),
                   data.advanced(by: ((top+row)*image.width+left)*4), patchWidth*4)
        }
    }
    return CaptionPatch(pixels: patch, x: left, y: top, width: patchWidth, height: patchHeight)
}

@main
struct CaptionCompositeHelper {
    static func main() async throws {
        let args = CommandLine.arguments
        guard args.count == 9, let bitrate = Int(args[4]), bitrate > 0,
              let width = Int(args[5]), let height = Int(args[6]), width > 0, height > 0,
              let fps = Double(args[7]), fps > 0, let count = Int(args[8]), count > 0 else {
            throw failure("Usage: CaptionCompositeHelper input.fifo overlays.json output.mp4 bitrate width height fps frames")
        }
        let overlays = try JSONDecoder().decode([Overlay].self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
        let input = try FileHandle(forReadingFrom: URL(fileURLWithPath: args[1]))
        defer { try? input.close() }
        let attributes: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferMetalCompatibilityKey as String: true,
            kCVPixelBufferIOSurfacePropertiesKey as String: [:],
        ]
        let writer = try AVAssetWriter(outputURL: URL(fileURLWithPath: args[3]), fileType: .mp4)
        let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width, AVVideoHeightKey: height,
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
            ],
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: bitrate],
            AVVideoEncoderSpecificationKey: [
                kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder as String: true,
            ],
        ])
        let buffers = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: video,
            sourcePixelBufferAttributes: attributes.merging([
                kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
            ]) { _, value in value })
        writer.add(video)
        guard writer.startWriting() else {
            throw writer.error ?? failure("Could not start video pipeline")
        }
        writer.startSession(atSourceTime: .zero)
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        var index = 0
        var lastPath: String?
        var caption: CaptionPatch?
        let frameBytes = width*height*4
        let scratch = UnsafeMutableRawPointer.allocate(byteCount: frameBytes, alignment: 64)
        defer { scratch.deallocate() }
        for frame in 0..<count {
            try autoreleasepool {
                let timestamp = CMTime(seconds: Double(frame)/fps, preferredTimescale: 60000)
                while !video.isReadyForMoreMediaData {
                    guard writer.status == .writing else { throw writer.error ?? failure("Encoder stopped") }
                    usleep(500)
                }
                while index < overlays.count && overlays[index].end <= timestamp.seconds { index += 1 }
                let path = index < overlays.count && overlays[index].start <= timestamp.seconds ? overlays[index].path : nil
                if lastPath != path {
                    lastPath = path
                    caption = try path.flatMap { try subtitleTexture($0, colorSpace: colorSpace, width: width, height: height) }
                }
                var pixelBuffer: CVPixelBuffer?
                guard let pool = buffers.pixelBufferPool,
                      CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBuffer) == kCVReturnSuccess,
                      let output = pixelBuffer else { throw failure("Could not allocate composition buffer") }
                CVPixelBufferLockBaseAddress(output, [])
                let stride = CVPixelBufferGetBytesPerRow(output)
                guard let address = CVPixelBufferGetBaseAddress(output) else {
                    CVPixelBufferUnlockBaseAddress(output, [])
                    throw failure("Missing pixel buffer storage")
                }
                do {
                    let target = stride == width*4 ? address : scratch
                    var offset = 0
                    while offset < frameBytes {
                        let n = Darwin.read(input.fileDescriptor, target.advanced(by: offset), frameBytes-offset)
                        if n < 0 && errno == EINTR { continue }
                        guard n > 0 else { throw failure("Timeline frame \(frame) was truncated") }
                        offset += n
                    }
                    if stride != width*4 {
                        for row in 0..<height {
                            memcpy(address.advanced(by:row*stride),scratch.advanced(by:row*width*4),width*4)
                        }
                    }
                    try caption?.blend(into: address, stride: stride)
                } catch {
                    CVPixelBufferUnlockBaseAddress(output, [])
                    throw error
                }
                CVPixelBufferUnlockBaseAddress(output, [])
                guard buffers.append(output, withPresentationTime: timestamp) else {
                    throw writer.error ?? failure("Could not encode frame")
                }
            }
        }
        writer.endSession(atSourceTime: CMTime(seconds: Double(count)/fps, preferredTimescale: 60000))
        video.markAsFinished()
        await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? failure("Video did not finish") }
    }
}
