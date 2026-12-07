#import <Foundation/Foundation.h>
#import <filesystem/filesystem.h>
#import <React/RCTInvalidating.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNFileSystemModule : NativeFileSystemSpecBase <NativeFileSystemSpec, RCTInvalidating>

@end

NS_ASSUME_NONNULL_END
