#import "RNAudioModule.h"
#import "RNAudioNowPlayingManager.h"
#import "RNAudioPlayerInstance.h"
#import "RNAudioRecorderInstance.h"
#import "RNAudioSessionManager.h"
#import "RNAudioSoundPool.h"
#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#import <UIKit/UIKit.h>

@interface RNAudioModule () <RNAudioSessionDelegate>
@end

@implementation RNAudioModule {
	RNAudioSessionManager *_sessionManager;
	RNAudioSoundPool *_soundPool;
	RNAudioNowPlayingManager *_nowPlayingManager;
	NSMutableDictionary<NSString *, RNAudioPlayerInstance *> *_players;
	NSMutableDictionary<NSString *, RNAudioRecorderInstance *> *_recorders;
	BOOL _invalidated;
}

RCT_EXPORT_MODULE(RNAudio)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_sessionManager = [[RNAudioSessionManager alloc] init];
		_sessionManager.delegate = self;
		_soundPool = [[RNAudioSoundPool alloc] initWithSessionManager:_sessionManager];
		_players = [NSMutableDictionary dictionary];
		_recorders = [NSMutableDictionary dictionary];
		_invalidated = NO;

		__weak RNAudioModule *weakSelf = self;
		_nowPlayingManager = [[RNAudioNowPlayingManager alloc] initWithRemoteCommandCallback:^(NSString *playerId, NSString *command, double position, double interval) {
			__strong RNAudioModule *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_invalidated || !strongSelf->_eventEmitterCallback) {
				return;
			}
			[strongSelf emitOnRemoteCommand:@{
				@"playerId": playerId ?: @"",
				@"command": command ?: @"",
				@"position": @(position),
				@"interval": @(interval),
			}];
		}];

		NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
		[nc addObserver:self
			   selector:@selector(handleAppDidEnterBackground:)
				   name:UIApplicationDidEnterBackgroundNotification
				 object:nil];
		[nc addObserver:self
			   selector:@selector(handleAppWillEnterForeground:)
				   name:UIApplicationWillEnterForegroundNotification
				 object:nil];
	}
	return self;
}

- (void)dealloc {
	[[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeAudioSpecJSI>(params);
}

- (void)runOnMain:(dispatch_block_t)block {
	if ([NSThread isMainThread]) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

- (void)rejectWithError:(NSError *)error reject:(RCTPromiseRejectBlock)reject {
	NSString *code = RNAudioErrorCodeFromNSError(error);
	NSString *message = error.localizedDescription ?: @"Audio operation failed";
	reject(code, message, error);
}

#pragma mark - App Lifecycle

- (void)handleAppDidEnterBackground:(NSNotification *)notification {
	[self runOnMain:^{
		if (self->_invalidated) {
			return;
		}
		for (RNAudioPlayerInstance *player in self->_players.allValues) {
			[player handleAppDidEnterBackground];
		}
	}];
}

- (void)handleAppWillEnterForeground:(NSNotification *)notification {
	[self runOnMain:^{
		if (self->_invalidated) {
			return;
		}
		for (RNAudioPlayerInstance *player in self->_players.allValues) {
			[player handleAppWillEnterForeground];
		}
	}];
}

#pragma mark - RNAudioSessionDelegate

- (void)audioSessionDidReceiveInterruption:(NSString *)type
							  shouldResume:(BOOL)shouldResume
									reason:(NSString *)reason {
	if (_invalidated) {
		return;
	}
	if ([type isEqualToString:@"began"]) {
		for (RNAudioPlayerInstance *player in _players.allValues) {
			[player handleInterruptionBegan];
		}
		for (RNAudioRecorderInstance *recorder in _recorders.allValues) {
			[recorder handleInterruptionBegan];
		}
	} else if ([type isEqualToString:@"ended"]) {
		BOOL autoResume = _sessionManager.autoResumeAfterInterruption;
		for (RNAudioPlayerInstance *player in _players.allValues) {
			[player handleInterruptionEndedWithShouldResume:shouldResume autoResume:autoResume];
		}
	}
	if (self->_eventEmitterCallback) {
		[self emitOnAudioInterruption:@{
			@"type": type ?: @"began",
			@"shouldResume": @(shouldResume),
			@"reason": reason ?: @"interruption",
		}];
	}
}

- (void)audioSessionDidChangeRouteWithReason:(NSString *)reason
								   routeInfo:(NSDictionary<NSString *, id> *)routeInfo {
	if (_invalidated || !self->_eventEmitterCallback) {
		return;
	}
	[self emitOnAudioRouteChange:@{
		@"reason": reason ?: @"unknown",
		@"type": routeInfo[@"type"] ?: @"unknown",
		@"name": routeInfo[@"name"] ?: @"",
		@"isBluetooth": routeInfo[@"isBluetooth"] ?: @(NO),
		@"isHeadphones": routeInfo[@"isHeadphones"] ?: @(NO),
		@"isEarpiece": routeInfo[@"isEarpiece"] ?: @(NO),
		@"isSpeaker": routeInfo[@"isSpeaker"] ?: @(NO),
	}];
}

- (void)audioSessionDidBecomeNoisy {
	if (_invalidated) {
		return;
	}
	for (RNAudioPlayerInstance *player in _players.allValues) {
		[player handleBecomingNoisy];
	}
}

#pragma mark - Session, Route & Permissions

- (void)configureSession:(NSDictionary *)config
				 resolve:(RCTPromiseResolveBlock)resolve
				  reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copied = [config isKindOfClass:[NSDictionary class]] ? [config copy] : @{};
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		NSError *error = nil;
		[self->_sessionManager configureWithDictionary:copied error:&error];
		if (error) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (void)getSessionConfig:(RCTPromiseResolveBlock)resolve
				  reject:(RCTPromiseRejectBlock)reject {
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		resolve([self->_sessionManager sessionConfigDictionary]);
	}];
}

- (void)getAudioRoute:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		resolve([self->_sessionManager currentRouteInfoDictionary]);
	}];
}

- (NSString *)currentMicPermissionString {
	if (@available(iOS 17.0, *)) {
		AVAudioApplicationRecordPermission perm = [AVAudioApplication sharedInstance].recordPermission;
		if (perm == AVAudioApplicationRecordPermissionGranted) {
			return @"granted";
		}
		if (perm == AVAudioApplicationRecordPermissionDenied) {
			return @"denied";
		}
		return @"undetermined";
	}
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	AVAudioSessionRecordPermission perm = [[AVAudioSession sharedInstance] recordPermission];
	if (perm == AVAudioSessionRecordPermissionGranted) {
		return @"granted";
	}
	if (perm == AVAudioSessionRecordPermissionDenied) {
		return @"denied";
	}
#pragma clang diagnostic pop
	return @"undetermined";
}

- (void)getRecordingPermissionStatus:(RCTPromiseResolveBlock)resolve
							  reject:(RCTPromiseRejectBlock)reject {
	resolve([self currentMicPermissionString]);
}

- (void)requestRecordingPermission:(RCTPromiseResolveBlock)resolve
							reject:(RCTPromiseRejectBlock)reject {
	if (@available(iOS 17.0, *)) {
		[AVAudioApplication requestRecordPermissionWithCompletionHandler:^(BOOL granted) {
			resolve(granted ? @"granted" : @"denied");
		}];
		return;
	}
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	[[AVAudioSession sharedInstance] requestRecordPermission:^(BOOL granted) {
		resolve(granted ? @"granted" : @"denied");
	}];
#pragma clang diagnostic pop
}

- (void)clearTempRecordings:(RCTPromiseResolveBlock)resolve
					 reject:(RCTPromiseRejectBlock)reject {
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		NSMutableSet<NSString *> *protectedPaths = [NSMutableSet set];
		for (RNAudioRecorderInstance *rec in self->_recorders.allValues) {
			NSString *activePath = rec.activeOutputPath;
			if (activePath.length > 0) {
				[protectedPaths addObject:[activePath stringByStandardizingPath]];
			}
		}
		NSSet<NSString *> *protectedSnapshot = [protectedPaths copy];
		dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
			NSString *dir = RNAudioTempRecordingsDirectory();
			NSFileManager *fm = [NSFileManager defaultManager];
			NSArray<NSString *> *items = [fm contentsOfDirectoryAtPath:dir error:nil];
			for (NSString *name in items) {
				NSString *fullPath = [[dir stringByAppendingPathComponent:name] stringByStandardizingPath];
				if ([protectedSnapshot containsObject:fullPath]) {
					continue;
				}
				[fm removeItemAtPath:fullPath error:nil];
			}
			resolve(nil);
		});
	}];
}

#pragma mark - AudioPlayer

- (void)createPlayer:(NSString *)playerId
			  source:(NSDictionary *)source
			 options:(NSDictionary *)options
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	NSDictionary *srcCopy = [source isKindOfClass:[NSDictionary class]] ? [source copy] : @{};
	NSDictionary *optCopy = [options isKindOfClass:[NSDictionary class]] ? [options copy] : @{};

	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *existing = self->_players[pid];
		if (existing) {
			[existing releasePlayer];
			[self->_nowPlayingManager clearIfOwnedByPlayerId:pid];
			[self->_players removeObjectForKey:pid];
		}

		__weak RNAudioModule *weakSelf = self;
		__block __weak RNAudioPlayerInstance *weakPlayer = nil;
		RNAudioPlayerInstance *player = [[RNAudioPlayerInstance alloc]
			initWithPlayerId:pid
			  sessionManager:self->_sessionManager
					 options:optCopy
			  statusCallback:^(NSDictionary<NSString *, id> *status) {
				__strong RNAudioModule *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_invalidated) {
					return;
				}
				__strong RNAudioPlayerInstance *strongPlayer = weakPlayer;
				if (strongPlayer) {
					[strongSelf->_nowPlayingManager syncWithPlayer:strongPlayer];
				}
				if (strongSelf->_eventEmitterCallback) {
					[strongSelf emitOnPlayerStatus:status];
				}
			}];
		weakPlayer = player;
		self->_players[pid] = player;

		NSString *uri = RNAudioOptionString(srcCopy, @"uri");
		if (uri.length > 0) {
			NSError *loadError = nil;
			if (![player loadSource:srcCopy options:optCopy requireUri:NO error:&loadError]) {
				[self rejectWithError:loadError reject:reject];
				return;
			}
		}
		resolve(nil);
	}];
}

- (void)replacePlayerSource:(NSString *)playerId
					 source:(NSDictionary *)source
					options:(NSDictionary *)options
					resolve:(RCTPromiseResolveBlock)resolve
					 reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	NSDictionary *srcCopy = [source isKindOfClass:[NSDictionary class]] ? [source copy] : @{};
	NSDictionary *optCopy = [options isKindOfClass:[NSDictionary class]] ? [options copy] : @{};

	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		NSError *error = nil;
		if (![player loadSource:srcCopy options:optCopy requireUri:YES error:&error]) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (void)playPlayer:(NSString *)playerId
		   resolve:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		NSError *error = nil;
		if (![player playWithError:&error]) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (void)pausePlayer:(NSString *)playerId
			resolve:(RCTPromiseResolveBlock)resolve
			 reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player pause];
		resolve(nil);
	}];
}

- (void)stopPlayer:(NSString *)playerId
		   resolve:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player stop];
		resolve(nil);
	}];
}

- (void)seekPlayer:(NSString *)playerId
		   seconds:(double)seconds
		   resolve:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player seekToSeconds:seconds completion:^{
			resolve(nil);
		}];
	}];
}

- (void)setPlayerVolume:(NSString *)playerId
				 volume:(double)volume
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player setVolume:volume];
		resolve(nil);
	}];
}

- (void)setPlayerMuted:(NSString *)playerId
				 muted:(BOOL)muted
			   resolve:(RCTPromiseResolveBlock)resolve
				reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player setMuted:muted];
		resolve(nil);
	}];
}

- (void)setPlayerRate:(NSString *)playerId
				 rate:(double)rate
	   preservesPitch:(BOOL)preservesPitch
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player setRate:rate preservesPitch:preservesPitch];
		resolve(nil);
	}];
}

- (void)setPlayerLoop:(NSString *)playerId
				 loop:(BOOL)loop
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[player setLoop:loop];
		resolve(nil);
	}];
}

- (void)getPlayerStatus:(NSString *)playerId
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		resolve([player statusDictionary]);
	}];
}

- (void)releasePlayer:(NSString *)playerId
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		RNAudioPlayerInstance *player = self->_players[pid];
		if (player) {
			[self->_nowPlayingManager clearIfOwnedByPlayerId:pid];
			[player releasePlayer];
			[self->_players removeObjectForKey:pid];
		}
		resolve(nil);
	}];
}

#pragma mark - Now Playing

- (void)setNowPlaying:(NSString *)playerId
			 metadata:(NSDictionary *)metadata
			  options:(NSDictionary *)options
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	NSDictionary *metaCopy = [metadata isKindOfClass:[NSDictionary class]] ? [metadata copy] : @{};
	NSDictionary *optCopy = [options isKindOfClass:[NSDictionary class]] ? [options copy] : @{};
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioPlayerInstance *player = self->_players[pid];
		if (!player) {
			reject(@"ENOENT", @"AudioPlayer not found", nil);
			return;
		}
		[self->_nowPlayingManager setNowPlayingForPlayer:player metadata:metaCopy options:optCopy];
		resolve(nil);
	}];
}

- (void)clearNowPlaying:(NSString *)playerId
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	NSString *pid = [playerId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			resolve(nil);
			return;
		}
		if (pid.length > 0) {
			[self->_nowPlayingManager clearIfOwnedByPlayerId:pid];
		} else {
			[self->_nowPlayingManager clear];
		}
		resolve(nil);
	}];
}

#pragma mark - SoundEffect

- (void)loadSoundEffect:(NSString *)soundId
				 source:(NSDictionary *)source
				options:(NSDictionary *)options
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	[_soundPool loadSoundId:[soundId copy]
					 source:[source isKindOfClass:[NSDictionary class]] ? [source copy] : @{}
					options:[options isKindOfClass:[NSDictionary class]] ? [options copy] : @{}
				 completion:^(NSError * _Nullable error) {
		if (error) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (NSNumber *)playSoundEffect:(NSString *)soundId
					   volume:(double)volume
						 rate:(double)rate
						 loop:(BOOL)loop {
	NSInteger streamId = [_soundPool playSoundId:soundId volume:volume rate:rate loop:loop];
	return @((double)streamId);
}

- (NSNumber *)stopSoundEffect:(NSString *)soundId streamId:(double)streamId {
	[_soundPool stopSoundId:soundId streamId:(NSInteger)streamId];
	return @(YES);
}

- (void)unloadSoundEffect:(NSString *)soundId
				  resolve:(RCTPromiseResolveBlock)resolve
				   reject:(RCTPromiseRejectBlock)reject {
	[_soundPool unloadSoundId:soundId];
	resolve(nil);
}

#pragma mark - AudioRecorder

- (RNAudioRecorderInstance *)ensureRecorderForId:(NSString *)recorderId {
	RNAudioRecorderInstance *rec = _recorders[recorderId];
	if (!rec) {
		__weak RNAudioModule *weakSelf = self;
		rec = [[RNAudioRecorderInstance alloc]
			initWithRecorderId:recorderId
				sessionManager:_sessionManager
				statusCallback:^(NSDictionary<NSString *, id> *status) {
					__strong RNAudioModule *strongSelf = weakSelf;
					if (!strongSelf || strongSelf->_invalidated || !strongSelf->_eventEmitterCallback) {
						return;
					}
					[strongSelf emitOnRecorderStatus:status];
				}];
		_recorders[recorderId] = rec;
	}
	return rec;
}

- (BOOL)hasOtherActiveRecorderBesides:(NSString *)recorderId {
	for (NSString *key in _recorders) {
		if (![key isEqualToString:recorderId] && _recorders[key].isActive) {
			return YES;
		}
	}
	return NO;
}

- (void)startRecorder:(NSString *)recorderId
			  options:(NSDictionary *)options
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	NSDictionary *optCopy = [options isKindOfClass:[NSDictionary class]] ? [options copy] : @{};
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		if (![[self currentMicPermissionString] isEqualToString:@"granted"]) {
			reject(@"EPERMISSION", @"Microphone permission not granted", nil);
			return;
		}
		if ([self hasOtherActiveRecorderBesides:rid]) {
			reject(@"EBUSY", @"Another audio recorder is already active", nil);
			return;
		}
		RNAudioRecorderInstance *rec = [self ensureRecorderForId:rid];
		NSError *error = nil;
		NSDictionary *res = [rec startWithOptions:optCopy error:&error];
		if (!res || error) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(res);
	}];
}

- (void)pauseRecorder:(NSString *)recorderId
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (!rec) {
			reject(@"ENOENT", @"AudioRecorder not found", nil);
			return;
		}
		NSError *error = nil;
		if (![rec pauseWithError:&error]) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (void)resumeRecorder:(NSString *)recorderId
			   resolve:(RCTPromiseResolveBlock)resolve
				reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (!rec) {
			reject(@"ENOENT", @"AudioRecorder not found", nil);
			return;
		}
		NSError *error = nil;
		if (![rec resumeWithError:&error]) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(nil);
	}];
}

- (void)stopRecorder:(NSString *)recorderId
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (!rec) {
			reject(@"ENOENT", @"AudioRecorder not found", nil);
			return;
		}
		NSError *error = nil;
		NSDictionary *res = [rec stopWithReason:@"user" error:&error];
		if (!res || error) {
			[self rejectWithError:error reject:reject];
			return;
		}
		resolve(res);
	}];
}

- (void)cancelRecorder:(NSString *)recorderId
			   resolve:(RCTPromiseResolveBlock)resolve
				reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			resolve(nil);
			return;
		}
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (rec) {
			[rec cancel];
		}
		resolve(nil);
	}];
}

- (void)getRecorderStatus:(NSString *)recorderId
				  resolve:(RCTPromiseResolveBlock)resolve
				   reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		if (self->_invalidated) {
			reject(@"ECANCELLED", @"Audio module invalidated", nil);
			return;
		}
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (!rec) {
			resolve([RNAudioRecorderInstance idleStatusDictionaryForId:rid]);
			return;
		}
		resolve([rec statusDictionary]);
	}];
}

- (void)releaseRecorder:(NSString *)recorderId
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	NSString *rid = [recorderId copy];
	[self runOnMain:^{
		RNAudioRecorderInstance *rec = self->_recorders[rid];
		if (rec) {
			[rec releaseRecorder];
			[self->_recorders removeObjectForKey:rid];
		}
		resolve(nil);
	}];
}

#pragma mark - RCTInvalidating

- (void)invalidate {
	[self runOnMain:^{
		if (self->_invalidated) {
			return;
		}
		self->_invalidated = YES;
		[[NSNotificationCenter defaultCenter] removeObserver:self];

		[self->_nowPlayingManager invalidate];
		[self->_soundPool unloadAll];

		for (RNAudioPlayerInstance *player in self->_players.allValues) {
			[player releasePlayer];
		}
		[self->_players removeAllObjects];

		for (RNAudioRecorderInstance *rec in self->_recorders.allValues) {
			[rec releaseRecorder];
		}
		[self->_recorders removeAllObjects];

		[self->_sessionManager invalidate];
	}];
}

@end
