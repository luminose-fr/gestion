// swift-tools-version: 6.0
// L'app Mac de gestion (SPEC §17). Construite sur le Mac par `construire.sh`, jamais sur la VM.
import PackageDescription

let package = Package(
  name: "LuminoseMac",
  defaultLocalization: "fr",
  platforms: [.macOS(.v14)],
  targets: [
    .executableTarget(name: "LuminoseMac", path: "Sources/LuminoseMac"),
    .testTarget(name: "LuminoseMacTests", dependencies: ["LuminoseMac"], path: "Tests/LuminoseMacTests"),
  ]
)
