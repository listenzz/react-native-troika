#import "RNAudioSoundPool.h"
#import "RNAudioSessionManager.h"
#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#include <math.h>
#import <os/lock.h>

@interface RNAudioSoundEntry : NSObject
@property (nonatomic, strong) NSData *audioData;
@property (nonatomic, assign) NSInteger maxStreams;
@property (nonatomic, strong) NSMutableArray<AVAudioPlayer *> *players;
@property (nonatomic, strong) NSMutableDictionary<NSNumber *, AVAudioPlayer *> *streamMap;
@property (nonatomic, assign) NSUInteger roundRobinIndex;
@end

@implementation RNAudioSoundEntry
- (instancetype)init {
	if (self = [super init]) {
		_players = [NSMutableArray array];
		_streamMap = [NSMutableDictionary dictionary];
	}
	return self;
}
@end

@implementation RNAudioSoundPool {
	__weak RNAudioSessionManager *_sessionManager;
	os_unfair_lock _lock;
	NSMutableDictionary<NSString *, RNAudioSoundEntry *> *_entries;
	NSMutableDictionary<NSString *, NSNumber *> *_loadTokens;
	NSMutableDictionary<NSString *, NSURLSessionDataTask *> *_activeTasks;
	NSUInteger _nextLoadToken;
	NSInteger _streamCounter;
	BOOL _invalidated;
}

- (instancetype)initWithSessionManager:(RNAudioSessionManager *)sessionManager {
	if (self = [super init]) {
		_sessionManager = sessionManager;
		_lock = OS_UNFAIR_LOCK_INIT;
		_entries = [NSMutableDictionary dictionary];
		_loadTokens = [NSMutableDictionary dictionary];
		_activeTasks = [NSMutableDictionary dictionary];
		_nextLoadToken = 0;
		_streamCounter = 0;
		_invalidated = NO;
	}
	return self;
}

- (void)loadSoundId:(NSString *)soundId
			 source:(NSDictionary *)source
			options:(NSDictionary *)options
		 completion:(void (^)(NSError * _Nullable error))completion {
	NSString *rawUri = RNAudioOptionString(source, @"uri");
	BOOL isBundled = RNAudioOptionBool(source, @"isBundledAsset", NO);
	NSInteger maxStreams = MAX(1, MIN(16, RNAudioOptionInteger(options, @"maxStreams", 4)));

	BOOL isLocal = NO;
	NSError *resolveError = nil;
	NSURL *url = RNAudioResolveSourceURL(rawUri, isBundled, &isLocal, &resolveError);
	if (!url) {
		completion(resolveError ?: RNAudioMakeError(@"EINVAL", @"Invalid sound effect source"));
		return;
	}

	if (!isLocal && !isBundled) {
		completion(RNAudioMakeError(@"EINVAL", @"SoundEffect only supports bundled assets or local files"));
		return;
	}

	os_unfair_lock_lock(&_lock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_lock);
		completion(RNAudioMakeError(@"ECANCELLED", @"Audio module invalidated"));
		return;
	}
	NSURLSessionDataTask *prevTask = _activeTasks[soundId];
	if (prevTask) {
		[prevTask cancel];
		[_activeTasks removeObjectForKey:soundId];
	}
	_nextLoadToken += 1;
	NSUInteger loadToken = _nextLoadToken;
	_loadTokens[soundId] = @(loadToken);
	os_unfair_lock_unlock(&_lock);

	__weak RNAudioSoundPool *weakSelf = self;
	void (^finishWithData)(NSData *, NSError *) = ^(NSData *data, NSError *loadError) {
		__strong RNAudioSoundPool *strongSelf = weakSelf;
		if (!strongSelf) {
			completion(RNAudioMakeError(@"ECANCELLED", @"Audio module invalidated"));
			return;
		}
		if (loadError || data.length == 0) {
			os_unfair_lock_lock(&strongSelf->_lock);
			if ([strongSelf->_loadTokens[soundId] unsignedIntegerValue] == loadToken) {
				[strongSelf->_loadTokens removeObjectForKey:soundId];
				[strongSelf->_activeTasks removeObjectForKey:soundId];
			}
			os_unfair_lock_unlock(&strongSelf->_lock);
			completion(loadError ?: RNAudioMakeError(@"EIO", @"Failed to read sound effect data"));
			return;
		}

		NSError *playerError = nil;
		AVAudioPlayer *initialPlayer = [[AVAudioPlayer alloc] initWithData:data error:&playerError];
		if (!initialPlayer) {
			os_unfair_lock_lock(&strongSelf->_lock);
			if ([strongSelf->_loadTokens[soundId] unsignedIntegerValue] == loadToken) {
				[strongSelf->_loadTokens removeObjectForKey:soundId];
				[strongSelf->_activeTasks removeObjectForKey:soundId];
			}
			os_unfair_lock_unlock(&strongSelf->_lock);
			completion(RNAudioMakeError(@"EDECODER", playerError.localizedDescription ?: @"Unsupported sound effect format"));
			return;
		}
		initialPlayer.enableRate = YES;
		[initialPlayer prepareToPlay];

		RNAudioSoundEntry *entry = [[RNAudioSoundEntry alloc] init];
		entry.audioData = data;
		entry.maxStreams = maxStreams;
		[entry.players addObject:initialPlayer];

		os_unfair_lock_lock(&strongSelf->_lock);
		BOOL cancelled = strongSelf->_invalidated
			|| [strongSelf->_loadTokens[soundId] unsignedIntegerValue] != loadToken;
		if (!cancelled) {
			[strongSelf->_loadTokens removeObjectForKey:soundId];
			[strongSelf->_activeTasks removeObjectForKey:soundId];
			RNAudioSoundEntry *existing = strongSelf->_entries[soundId];
			if (existing) {
				for (AVAudioPlayer *p in existing.players) {
					[p stop];
				}
			}
			strongSelf->_entries[soundId] = entry;
		}
		os_unfair_lock_unlock(&strongSelf->_lock);

		if (cancelled) {
			[initialPlayer stop];
			completion(RNAudioMakeError(@"ECANCELLED", @"Sound effect load cancelled"));
			return;
		}
		completion(nil);
	};

	if (isLocal) {
		dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
			NSError *readError = nil;
			NSData *data = [NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:&readError];
			finishWithData(data, readError ? RNAudioMakeError(RNAudioErrorCodeFromNSError(readError), readError.localizedDescription) : nil);
		});
	} else {
		// Metro dev-server bundled asset fetched once and cached in memory
		NSURLSessionDataTask *task = [[NSURLSession sharedSession] dataTaskWithURL:url
																 completionHandler:^(NSData *data, NSURLResponse *response, NSError *netError) {
			if (netError) {
				NSString *code = ([netError.domain isEqualToString:NSURLErrorDomain] && netError.code == NSURLErrorCancelled)
					? @"ECANCELLED"
					: @"ENETWORK";
				finishWithData(nil, RNAudioMakeError(code, netError.localizedDescription));
				return;
			}
			if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
				NSInteger statusCode = ((NSHTTPURLResponse *)response).statusCode;
				if (statusCode < 200 || statusCode >= 300) {
					finishWithData(nil, RNAudioMakeError(@"ENETWORK", [NSString stringWithFormat:@"HTTP %ld loading bundled sound asset", (long)statusCode]));
					return;
				}
			}
			finishWithData(data, nil);
		}];
		os_unfair_lock_lock(&_lock);
		if (_invalidated || [_loadTokens[soundId] unsignedIntegerValue] != loadToken) {
			os_unfair_lock_unlock(&_lock);
			completion(RNAudioMakeError(@"ECANCELLED", @"Sound effect load cancelled"));
			return;
		}
		_activeTasks[soundId] = task;
		os_unfair_lock_unlock(&_lock);
		[task resume];
	}
}

- (NSInteger)playSoundId:(NSString *)soundId
				  volume:(double)volume
					rate:(double)rate
					loop:(BOOL)loop {
	RNAudioSessionManager *sessionManager = _sessionManager;
	[sessionManager ensureAmbientForSoundEffect];

	os_unfair_lock_lock(&_lock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_lock);
		return 0;
	}
	RNAudioSoundEntry *entry = _entries[soundId];
	if (!entry) {
		os_unfair_lock_unlock(&_lock);
		return 0;
	}

	AVAudioPlayer *chosen = nil;
	for (AVAudioPlayer *candidate in entry.players) {
		if (!candidate.isPlaying) {
			chosen = candidate;
			break;
		}
	}
	if (!chosen && (NSInteger)entry.players.count < entry.maxStreams) {
		AVAudioPlayer *extra = [[AVAudioPlayer alloc] initWithData:entry.audioData error:nil];
		if (extra) {
			extra.enableRate = YES;
			[extra prepareToPlay];
			[entry.players addObject:extra];
			chosen = extra;
		}
	}
	if (!chosen && entry.players.count > 0) {
		NSUInteger idx = entry.roundRobinIndex % entry.players.count;
		entry.roundRobinIndex = idx + 1;
		chosen = entry.players[idx];
		[chosen stop];
	}

	if (!chosen) {
		os_unfair_lock_unlock(&_lock);
		return 0;
	}

	_streamCounter += 1;
	NSInteger streamId = _streamCounter;

	// Clean stale mappings for this player instance
	NSMutableArray<NSNumber *> *staleKeys = [NSMutableArray array];
	for (NSNumber *key in entry.streamMap) {
		AVAudioPlayer *mapped = entry.streamMap[key];
		if (mapped == chosen || !mapped.isPlaying) {
			[staleKeys addObject:key];
		}
	}
	[entry.streamMap removeObjectsForKeys:staleKeys];

	chosen.volume = (float)fmax(0.0, fmin(1.0, volume));
	chosen.enableRate = YES;
	chosen.rate = (float)fmax(0.5, fmin(2.0, rate));
	chosen.numberOfLoops = loop ? -1 : 0;
	chosen.currentTime = 0;

	BOOL started = [chosen play];
	if (started) {
		entry.streamMap[@(streamId)] = chosen;
	}
	os_unfair_lock_unlock(&_lock);

	return started ? streamId : 0;
}

- (void)stopSoundId:(NSString *)soundId streamId:(NSInteger)streamId {
	os_unfair_lock_lock(&_lock);
	RNAudioSoundEntry *entry = _entries[soundId];
	if (!entry) {
		os_unfair_lock_unlock(&_lock);
		return;
	}
	if (streamId > 0) {
		AVAudioPlayer *player = entry.streamMap[@(streamId)];
		if (player) {
			[player stop];
			player.currentTime = 0;
			[entry.streamMap removeObjectForKey:@(streamId)];
		}
	} else {
		for (AVAudioPlayer *player in entry.players) {
			[player stop];
			player.currentTime = 0;
		}
		[entry.streamMap removeAllObjects];
	}
	os_unfair_lock_unlock(&_lock);
}

- (void)unloadSoundId:(NSString *)soundId {
	os_unfair_lock_lock(&_lock);
	[_loadTokens removeObjectForKey:soundId];
	NSURLSessionDataTask *task = _activeTasks[soundId];
	if (task) {
		[_activeTasks removeObjectForKey:soundId];
	}
	RNAudioSoundEntry *entry = _entries[soundId];
	if (entry) {
		for (AVAudioPlayer *player in entry.players) {
			[player stop];
		}
		[entry.players removeAllObjects];
		[entry.streamMap removeAllObjects];
		[_entries removeObjectForKey:soundId];
	}
	os_unfair_lock_unlock(&_lock);

	[task cancel];
}

- (void)unloadAll {
	os_unfair_lock_lock(&_lock);
	_invalidated = YES;
	[_loadTokens removeAllObjects];
	NSArray<NSURLSessionDataTask *> *tasksToCancel = _activeTasks.allValues;
	[_activeTasks removeAllObjects];
	for (RNAudioSoundEntry *entry in _entries.allValues) {
		for (AVAudioPlayer *player in entry.players) {
			[player stop];
		}
		[entry.players removeAllObjects];
		[entry.streamMap removeAllObjects];
	}
	[_entries removeAllObjects];
	os_unfair_lock_unlock(&_lock);

	for (NSURLSessionDataTask *task in tasksToCancel) {
		[task cancel];
	}
}

@end
