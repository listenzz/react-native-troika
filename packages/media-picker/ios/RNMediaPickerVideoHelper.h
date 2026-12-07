#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef struct RNMediaPickerVideoConfig {
	BOOL includeThumbnail;
	NSInteger thumbnailMaxSize;
} RNMediaPickerVideoConfig;

NSDictionary * _Nullable RNMediaPickerProcessVideoFile(
	NSURL *stagedFileURL,
	NSString *sessionDir,
	NSString * _Nullable assetId,
	RNMediaPickerVideoConfig config,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
);

NS_ASSUME_NONNULL_END
