#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNFileSystemBackgroundEventBlock)(NSString *eventType, NSDictionary<NSString *, id> *taskSnapshot);
typedef void (^RNFileSystemBackgroundResolveBlock)(id _Nullable result);
typedef void (^RNFileSystemBackgroundRejectBlock)(NSString *code, NSString *message, NSError * _Nullable error);

/**
 * Process-wide background URLSession transfer manager for @sdcx/file-system.
 *
 * Pure Objective-C public header so host AppDelegate (.m, .mm, or Swift bridging header)
 * can forward `application:handleEventsForBackgroundURLSession:completionHandler:`.
 */
@interface RNFileSystemBackgroundTransfer : NSObject

+ (instancetype)sharedManager;

/**
 * Forward from AppDelegate's `application:handleEventsForBackgroundURLSession:completionHandler:`.
 * Returns YES if the identifier belongs to @sdcx/file-system and was handled; NO otherwise.
 */
+ (BOOL)handleEventsForBackgroundURLSession:(NSString *)identifier
						  completionHandler:(void (^)(void))completionHandler;

/** Background NSURLSession identifier for standard (non-discretionary) transfers. */
+ (NSString *)defaultSessionIdentifier;

/** Background NSURLSession identifier for discretionary transfers. */
+ (NSString *)discretionarySessionIdentifier;

- (NSString *)addEventListener:(RNFileSystemBackgroundEventBlock)listener;
- (void)removeEventListener:(NSString *)token;

- (void)startDownloadWithTaskId:(NSString *)taskId
						options:(NSDictionary<NSString *, id> *)options
					 ownerToken:(nullable NSString *)ownerToken
						resolve:(RNFileSystemBackgroundResolveBlock)resolve
						 reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)startUploadWithTaskId:(NSString *)taskId
					  options:(NSDictionary<NSString *, id> *)options
				   ownerToken:(nullable NSString *)ownerToken
					  resolve:(RNFileSystemBackgroundResolveBlock)resolve
					   reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)cancelEphemeralTasksForOwner:(NSString *)ownerToken;

- (void)getTasksWithResolve:(RNFileSystemBackgroundResolveBlock)resolve
					 reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)getTaskWithId:(NSString *)taskId
			  resolve:(RNFileSystemBackgroundResolveBlock)resolve
			   reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)pauseTaskWithId:(NSString *)taskId
				resolve:(RNFileSystemBackgroundResolveBlock)resolve
				 reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)resumeTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)cancelTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)removeTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject;

- (void)clearFinishedTasksWithResolve:(RNFileSystemBackgroundResolveBlock)resolve
							   reject:(RNFileSystemBackgroundRejectBlock)reject;

@end

NS_ASSUME_NONNULL_END
