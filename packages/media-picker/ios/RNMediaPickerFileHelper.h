#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

extern NSString *const RNMediaPickerErrorDomain;
extern NSString *const RNMediaPickerErrorCodeKey;

NSError *RNMediaPickerMakeError(NSString *code, NSString *message);
NSString *RNMediaPickerErrorCodeFromError(NSError * _Nullable error);
BOOL RNMediaPickerHasInfoPlistKey(NSString *key);

NSString *RNMediaPickerStringFromObject(id _Nullable value);
double RNMediaPickerDoubleFromObject(id _Nullable value, double fallback);
NSInteger RNMediaPickerIntegerFromObject(id _Nullable value, NSInteger fallback);
BOOL RNMediaPickerBoolFromObject(id _Nullable value, BOOL fallback);

NSString *RNMediaPickerCreateSessionId(void);
NSString * _Nullable RNMediaPickerEnsureSessionDir(NSString *sessionId, NSError **error);
void RNMediaPickerRemoveSessionDir(NSString *sessionId);
void RNMediaPickerSweepStaleCacheDirsExcluding(NSString * _Nullable activeSessionId);
BOOL RNMediaPickerClearCacheExcluding(NSString * _Nullable activeSessionId, NSError **error);

NSURL * _Nullable RNMediaPickerResolveExistingFileURL(NSString *rawPath, NSError **error);
NSString *RNMediaPickerSanitizeFilename(NSString * _Nullable rawName, NSString *fallbackName);
NSString *RNMediaPickerDeduplicateFilename(NSString *filename, NSMutableSet<NSString *> * _Nullable usedNames);
NSString *RNMediaPickerReserveUniqueFilename(
	NSString * _Nullable preferredName,
	NSString *fallbackName,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock
);
NSURL * _Nullable RNMediaPickerCopyFileIntoSession(
	NSURL *sourceURL,
	NSString *sessionDir,
	NSString *preferredName,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
);

unsigned long long RNMediaPickerFileSizeAtURL(NSURL *fileURL);
NSString *RNMediaPickerMimeTypeForURL(NSURL *fileURL, NSString * _Nullable explicitUTI);
NSString *RNMediaPickerExtensionForUTTypeIdentifier(NSString * _Nullable utiIdentifier, NSString *fallbackExt);
BOOL RNMediaPickerIsRecognizedMediaExtension(NSString * _Nullable pathExtension);
BOOL RNMediaPickerIsHeicUTType(NSString * _Nullable utiIdentifier, NSString * _Nullable pathExtension);
BOOL RNMediaPickerDetectMediaURL(
	NSURL *fileURL,
	BOOL * _Nullable outIsVideo,
	NSString * _Nullable * _Nullable outUTType,
	NSString * _Nullable * _Nullable outDefaultExt
);

NS_ASSUME_NONNULL_END
