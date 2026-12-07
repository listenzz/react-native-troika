#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

extern NSString * const RNArchiveErrorDomain;
extern const NSUInteger RNArchiveStreamBufferSize;

typedef void (^RNArchiveProgressCallback)(
	NSString *taskId,
	NSString *operation,
	NSString *currentEntry,
	int64_t processedEntries,
	int64_t totalEntries,
	int64_t processedBytes,
	int64_t totalBytes,
	double progress
);

@interface RNArchiveTaskContext : NSObject

@property (nonatomic, copy, readonly) NSString *taskId;
@property (nonatomic, copy, readonly) NSString *operation;
@property (nonatomic, assign, readonly) BOOL emitProgress;
@property (nonatomic, assign, readonly) int64_t progressIntervalMs;

- (instancetype)initWithTaskId:(NSString *)taskId
					 operation:(NSString *)operation
				  emitProgress:(BOOL)emitProgress
			progressIntervalMs:(int64_t)progressIntervalMs
					onProgress:(nullable RNArchiveProgressCallback)onProgress;

- (void)updateOperation:(NSString *)operation;

- (void)cancel;
- (BOOL)isCancelled;
- (BOOL)checkCancelled:(NSError * _Nullable * _Nullable)error;

- (void)reportProgressForEntry:(NSString *)currentEntry
			  processedEntries:(int64_t)processedEntries
				  totalEntries:(int64_t)totalEntries
				processedBytes:(int64_t)processedBytes
					totalBytes:(int64_t)totalBytes
						 force:(BOOL)force;

@end

@interface RNArchiveSourceItem : NSObject

@property (nonatomic, copy) NSString *diskPath;
@property (nonatomic, copy) NSString *archivePath;
@property (nonatomic, assign) BOOL isDirectory;
@property (nonatomic, assign) int64_t fileSize;
@property (nonatomic, assign) double mtimeSeconds;

@end

NSError *RNArchiveMakeError(NSString *code, NSString *message);
NSString *RNArchiveErrorCodeFromNSError(NSError * _Nullable error);

NSString *RNArchiveTrimTrailingSlash(NSString *path);
NSString * _Nullable RNArchiveNormalizePath(NSString *rawPath, NSError * _Nullable * _Nullable error);

BOOL RNArchiveEnsureParentDirectory(NSString *filePath, BOOL createParents, NSError * _Nullable * _Nullable error);
NSString * _Nullable RNArchiveEnsureDestinationDirectory(NSString *dirPath, NSError * _Nullable * _Nullable error);

NSString *RNArchiveSiblingTempPath(NSString *destination);
FILE * _Nullable RNArchiveOpenOutputFileForWrite(NSString *writePath, BOOL overwrite, NSError * _Nullable * _Nullable error);
BOOL RNArchiveAtomicReplace(NSString *tempPath, NSString *destination, BOOL overwrite, NSError * _Nullable * _Nullable error);
void RNArchiveRemoveFileQuietly(NSString * _Nullable path);

BOOL RNArchivePathsReferToSameFile(NSString *pathA, NSString *pathB);
BOOL RNArchiveValidateDestinationForWrite(NSString *destination, BOOL overwrite, BOOL createParents, NSError * _Nullable * _Nullable error);

NSString * _Nullable RNArchiveValidateAndResolveExtractionPath(
	NSString *rawEntryPath,
	NSString *canonicalDestDir,
	BOOL isDirectory,
	NSString * _Nullable * _Nullable outNormalizedEntryPath,
	BOOL * _Nullable outSkipEmptyRoot,
	NSError * _Nullable * _Nullable error
);

BOOL RNArchiveCreateExtractionDirectory(
	NSString *resolvedDirPath,
	NSString *canonicalDestDir,
	NSError * _Nullable * _Nullable error
);

int RNArchiveOpenSafeExtractionFile(
	NSString *resolvedFilePath,
	NSString *canonicalDestDir,
	BOOL overwrite,
	NSError * _Nullable * _Nullable error
);

void RNArchiveSetFileMtime(NSString *path, double mtimeSeconds);

NSArray<RNArchiveSourceItem *> * _Nullable RNArchiveCollectSources(
	NSArray<NSString *> *rawSources,
	BOOL includeRootDir,
	NSString * _Nullable destinationPath,
	RNArchiveTaskContext * _Nullable ctx,
	int64_t * _Nullable outTotalBytes,
	NSError * _Nullable * _Nullable error
);

BOOL RNArchiveLooksLikeTarHeader(const uint8_t *block, size_t length);
NSString * _Nullable RNArchiveDetectFormat(NSString *rawPath, NSError * _Nullable * _Nullable error);

BOOL RNArchiveOptionBool(NSDictionary * _Nullable options, NSString *key, BOOL defaultValue);
int64_t RNArchiveOptionInt64(NSDictionary * _Nullable options, NSString *key, int64_t defaultValue);
NSString *RNArchiveOptionString(NSDictionary * _Nullable options, NSString *key, NSString *defaultValue);

NS_ASSUME_NONNULL_END
