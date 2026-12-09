// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "FastSpeedKit",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
        .tvOS(.v17)
    ],
    products: [
        .library(name: "FastSpeedKit", targets: ["FastSpeedKit"])
    ],
    targets: [
        .target(name: "FastSpeedKit"),
        .testTarget(name: "FastSpeedKitTests", dependencies: ["FastSpeedKit"])
    ]
)
