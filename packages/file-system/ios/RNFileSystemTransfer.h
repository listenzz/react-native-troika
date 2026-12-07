#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNFileSystemProgressBlock)(NSString *taskId,
										  NSString *direction,
										  int64_t bytesTransferred,
										  int64_t totalBytes,
										  double progress);
typedef void (^RNFileSystemResolveBlock)(NSDictionary<NSString *, id> *result);
typedef void (^RNFileSystemRejectBlock)(NSString *code, NSString *message, NSError * _Nullable error);
typedef void (^RNFileSystemFinishBlock)(NSString *taskId);

@protocol RNFileSystemCancellableTask <NSObject>
- (void)cancel;
@end

@interface RNFileSystemDownloadTask : NSObject <RNFileSystemCancellableTask>

- (instancetype)initWithTaskId:(NSString *)taskId
					   options:(NSDictionary<NSString *, id> *)options
					onProgress:(nullable RNFileSystemProgressBlock)onProgress
					   resolve:(RNFileSystemResolveBlock)resolve
						reject:(RNFileSystemRejectBlock)reject
					  onFinish:(RNFileSystemFinishBlock)onFinish;

- (void)start;

@end

@interface RNFileSystemUploadTask : NSObject <RNFileSystemCancellableTask>

- (instancetype)initWithTaskId:(NSString *)taskId
					   options:(NSDictionary<NSString *, id> *)options
					onProgress:(nullable RNFileSystemProgressBlock)onProgress
					   resolve:(RNFileSystemResolveBlock)resolve
						reject:(RNFileSystemRejectBlock)reject
					  onFinish:(RNFileSystemFinishBlock)onFinish;

- (void)start;

@end

NS_ASSUME_NONNULL_END
