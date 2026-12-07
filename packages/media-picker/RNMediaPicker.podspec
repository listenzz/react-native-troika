require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "RNMediaPicker"
  s.version      = package["version"]
  s.summary      = package["description"]

  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/listenzz/react-native-troika.git", :tag => "#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm}"
  s.frameworks   = "UIKit", "Photos", "PhotosUI", "AVFoundation", "CoreMedia", "ImageIO", "UniformTypeIdentifiers"
  s.resource_bundles = {
    "RNMediaPickerPrivacy" => ["ios/PrivacyInfo.xcprivacy"]
  }
  install_modules_dependencies(s)
end
