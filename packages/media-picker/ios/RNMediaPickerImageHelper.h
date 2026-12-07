#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

typedef struct RNMediaPickerImageConfig {
	NSInteger maxWidth;
	NSInteger maxHeight;
	double quality;
	BOOL normalizeOrientation;
	BOOL convertHeicToJpeg;
} RNMediaPickerImageConfig;

NSDictionary * _Nullable RNMediaPickerProcessImageFile(
	NSURL *stagedFileURL,
	NSString *sessionDir,
	NSString * _Nullable assetId,
	RNMediaPickerImageConfig config,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
);

NSDictionary * _Nullable RNMediaPickerSaveCapturedImage(
	UIImage *image,
	NSDictionary * _Nullable mediaMetadata,
	NSString *sessionDir,
	RNMediaPickerImageConfig config,
	NSError **error
);

NS_ASSUME_NONNULL_END
