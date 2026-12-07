#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

extern NSString *const RNShareErrorDomain;
extern NSString *const RNShareErrorCodeKey;

NSError *RNShareMakeError(NSString *code, NSString *message);
NSString *RNShareErrorCodeFromError(NSError * _Nullable error);

NSURL * _Nullable RNShareResolveFileURL(NSString *rawPath, NSError **error);
NSString *RNShareSanitizeFilename(NSString * _Nullable rawFilename, NSString *fallbackName);
NSString * _Nullable RNShareUTIFromMimeTypeOrURL(NSString * _Nullable mimeType, NSURL * _Nullable fileURL);

NSString *RNShareCreateSessionId(void);
void RNShareSweepStaleStagingDirsExcluding(NSString * _Nullable excludeSessionId);
BOOL RNShareClearStagingCacheExcluding(NSString * _Nullable activeSessionId, NSError **error);

NSURL * _Nullable RNShareStageFileURL(
	NSURL *sourceURL,
	NSString *targetFilename,
	NSString *sessionId,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSError **error
);

NSURL * _Nullable RNSharePreparePreviewFileURL(
	NSURL *sourceURL,
	NSString * _Nullable mimeType,
	NSString * _Nullable customFilename,
	NSString *sessionId,
	NSError **error
);

BOOL RNShareCanPreviewFileURL(NSURL *sourceURL, NSString * _Nullable mimeType);

NS_ASSUME_NONNULL_END
