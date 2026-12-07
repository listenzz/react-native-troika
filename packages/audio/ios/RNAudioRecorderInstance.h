#import <Foundation/Foundation.h>

@class RNAudioSessionManager;

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNAudioRecorderStatusCallback)(NSDictionary<NSString *, id> *status);

@interface RNAudioRecorderInstance : NSObject

@property (nonatomic, readonly, copy) NSString *recorderId;
@property (nonatomic, readonly) BOOL isActive;
@property (nonatomic, readonly, copy, nullable) NSString *activeOutputPath;

+ (NSDictionary<NSString *, id> *)idleStatusDictionaryForId:(NSString *)recorderId;

- (instancetype)initWithRecorderId:(NSString *)recorderId
					sessionManager:(RNAudioSessionManager *)sessionManager
					statusCallback:(RNAudioRecorderStatusCallback)statusCallback;

- (NSDictionary<NSString *, id> * _Nullable)startWithOptions:(NSDictionary * _Nullable)options
													   error:(NSError * _Nullable * _Nullable)error;
- (BOOL)pauseWithError:(NSError * _Nullable * _Nullable)error;
- (BOOL)resumeWithError:(NSError * _Nullable * _Nullable)error;
- (NSDictionary<NSString *, id> * _Nullable)stopWithReason:(NSString *)stopReason
													 error:(NSError * _Nullable * _Nullable)error;
- (void)cancel;
- (void)handleInterruptionBegan;

- (NSDictionary<NSString *, id> *)statusDictionary;
- (void)releaseRecorder;

@end

NS_ASSUME_NONNULL_END
