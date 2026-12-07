#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

BOOL RNMediaPickerValidateLibraryConfiguration(NSString * _Nullable albumName, NSError **error);

void RNMediaPickerEnsureLibraryPermission(
	NSString * _Nullable albumName,
	void (^completion)(NSError * _Nullable error)
);

void RNMediaPickerSaveFileToLibrary(
	NSURL *fileURL,
	NSString *mediaType,
	NSString * _Nullable albumName,
	NSString * _Nullable customFileName,
	void (^completion)(NSDictionary * _Nullable result, NSError * _Nullable error)
);

NS_ASSUME_NONNULL_END
