#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

FOUNDATION_EXPORT NSString * const RNFileSystemErrorDomain;

FOUNDATION_EXPORT NSError *RNFileSystemMakeError(NSString *code, NSString *message);
FOUNDATION_EXPORT NSString *RNFileSystemErrorCodeFromNSError(NSError *error);

FOUNDATION_EXPORT uint64_t RNFileSystemMonotonicMs(void);
FOUNDATION_EXPORT BOOL RNFileSystemOptionBool(NSDictionary *options, NSString *key, BOOL defaultValue);
FOUNDATION_EXPORT double RNFileSystemOptionDouble(NSDictionary *options, NSString *key, double defaultValue);
FOUNDATION_EXPORT NSString *RNFileSystemOptionString(NSDictionary *options, NSString *key, NSString *defaultValue);
FOUNDATION_EXPORT BOOL RNFileSystemValidateHttpURL(NSString *urlString, NSURL * _Nullable * _Nullable outURL, NSError **error);

FOUNDATION_EXPORT NSString * _Nullable RNFileSystemNormalizePath(NSString *rawPath, NSError **error);
FOUNDATION_EXPORT NSString *RNFileSystemTrimTrailingSlash(NSString *path);
FOUNDATION_EXPORT BOOL RNFileSystemIsExistingDirectory(NSString *path);
FOUNDATION_EXPORT BOOL RNFileSystemPathIsInsideOrEqual(NSString *parentPath, NSString *candidatePath);
FOUNDATION_EXPORT int64_t RNFileSystemFileSize(NSString *path);
FOUNDATION_EXPORT int64_t RNFileSystemParseContentRangeTotal(NSString * _Nullable contentRangeHeader);

FOUNDATION_EXPORT BOOL RNFileSystemEnsureParentDirectory(NSString *filePath, NSError **error);
FOUNDATION_EXPORT NSString *RNFileSystemSiblingTempPath(NSString *targetPath, NSString *suffix);
FOUNDATION_EXPORT BOOL RNFileSystemWriteDataWithSync(NSData *data, NSString *filePath, NSError **error);
FOUNDATION_EXPORT BOOL RNFileSystemAtomicReplace(NSString *tempPath, NSString *destinationPath, BOOL overwrite, NSError **error);

FOUNDATION_EXPORT NSDictionary<NSString *, id> * _Nullable RNFileSystemBuildStatDictionary(NSString *path, NSError **error);
FOUNDATION_EXPORT NSDictionary<NSString *, id> * _Nullable RNFileSystemBuildDirEntryStatDictionary(NSString *path);
FOUNDATION_EXPORT NSString * _Nullable RNFileSystemHashFile(NSString *path, NSString *algorithm, NSError **error);
FOUNDATION_EXPORT NSNumber * _Nullable RNFileSystemConcatFiles(NSArray<NSString *> *sources,
															   NSString *destination,
															   NSString *separator,
															   BOOL overwrite,
															   BOOL createParentDirectories,
															   NSError **error);
FOUNDATION_EXPORT NSString * _Nullable RNFileSystemResolveAssetPath(NSString *assetPath, NSError **error);
FOUNDATION_EXPORT NSString * _Nullable RNFileSystemDecodeData(NSData *data, NSString *encoding, NSError **error);
FOUNDATION_EXPORT NSData * _Nullable RNFileSystemEncodeString(NSString *contents, NSString *encoding, NSError **error);
FOUNDATION_EXPORT NSDictionary<NSString *, NSString *> *RNFileSystemLowercaseHeaders(NSDictionary * _Nullable headers);
FOUNDATION_EXPORT NSString *RNFileSystemLossyUTF8String(NSData *data);
FOUNDATION_EXPORT NSString *RNFileSystemSHA256String(NSString *input);
FOUNDATION_EXPORT BOOL RNFileSystemWriteMultipartFile(NSString *sourcePath,
													  NSString *outputPath,
													  NSString *boundary,
													  NSString *fieldName,
													  NSString *fileName,
													  NSString *mimeType,
													  NSDictionary * _Nullable fields,
													  NSError **error);

NS_ASSUME_NONNULL_END
