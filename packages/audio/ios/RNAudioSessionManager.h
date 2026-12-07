#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, RNAudioOwnerRole) {
	RNAudioOwnerRolePlayback = 1,
	RNAudioOwnerRoleRecord = 2,
};

@protocol RNAudioSessionDelegate <NSObject>
- (void)audioSessionDidReceiveInterruption:(NSString *)type
							  shouldResume:(BOOL)shouldResume
									reason:(NSString *)reason;
- (void)audioSessionDidChangeRouteWithReason:(NSString *)reason
								   routeInfo:(NSDictionary<NSString *, id> *)routeInfo;
- (void)audioSessionDidBecomeNoisy;
@end

@interface RNAudioSessionManager : NSObject

@property (nonatomic, weak, nullable) id<RNAudioSessionDelegate> delegate;
@property (nonatomic, readonly) BOOL autoResumeAfterInterruption;
@property (nonatomic, readonly) BOOL staysActiveInBackground;
@property (nonatomic, readonly) BOOL disableAudioSessionManagement;

- (void)configureWithDictionary:(NSDictionary * _Nullable)config error:(NSError * _Nullable * _Nullable)error;
- (NSDictionary<NSString *, id> *)sessionConfigDictionary;
- (NSDictionary<NSString *, id> *)currentRouteInfoDictionary;

- (BOOL)activateOwner:(NSString *)ownerId
				 role:(RNAudioOwnerRole)role
		  focusPolicy:(NSString * _Nullable)focusPolicy
				error:(NSError * _Nullable * _Nullable)error;
- (void)deactivateOwner:(NSString *)ownerId;
- (void)removeInterruptedOwner:(NSString *)ownerId;
- (void)ensureAmbientForSoundEffect;
- (void)invalidate;

@end

NS_ASSUME_NONNULL_END
