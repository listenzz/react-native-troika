#import "RNAudioPlayerInstance.h"
#import "RNAudioSessionManager.h"
#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#include <math.h>

static void *kItemStatusContext = &kItemStatusContext;
static void *kItemLoadedRangesContext = &kItemLoadedRangesContext;
static void *kPlayerTimeControlContext = &kPlayerTimeControlContext;

@implementation RNAudioPlayerInstance {
	NSString *_playerId;
	__weak RNAudioSessionManager *_sessionManager;
	RNAudioPlayerStatusCallback _statusCallback;

	AVPlayer *_player;
	AVPlayerItem *_currentItem;
	id _timeObserverToken;
	BOOL _observingPlayer;
	BOOL _observingItem;
	BOOL _released;

	// Configuration
	BOOL _loop;
	double _volume;
	BOOL _muted;
	double _rate;
	BOOL _preservesPitch;
	double _progressIntervalMs;
	NSString *_audioFocusPolicy;
	BOOL _playInBackground;

	// State
	NSString *_state;
	BOOL _isLoaded;
	BOOL _isPlaying;
	BOOL _isBuffering;
	BOOL _isSeeking;
	double _currentTime;
	double _duration;
	double _bufferedTime;
	BOOL _didJustFinish;
	NSString *_errorCode;
	NSString *_errorMessage;

	BOOL _desiredPlaying;
	BOOL _pausedByBackground;
	BOOL _pausedByInterruption;
	BOOL _hasPendingSeek;
	double _pendingSeekSeconds;
	NSUInteger _seekToken;
}

- (instancetype)initWithPlayerId:(NSString *)playerId
				  sessionManager:(RNAudioSessionManager *)sessionManager
						 options:(NSDictionary *)options
				  statusCallback:(RNAudioPlayerStatusCallback)statusCallback {
	if (self = [super init]) {
		_playerId = [playerId copy];
		_sessionManager = sessionManager;
		_statusCallback = [statusCallback copy];

		_loop = RNAudioOptionBool(options, @"loop", NO);
		_volume = fmax(0.0, fmin(1.0, RNAudioOptionDouble(options, @"volume", 1.0)));
		_muted = RNAudioOptionBool(options, @"muted", NO);
		_rate = fmax(0.25, fmin(4.0, RNAudioOptionDouble(options, @"rate", 1.0)));
		_preservesPitch = RNAudioOptionBool(options, @"preservesPitch", YES);
		_progressIntervalMs = fmax(50.0, fmin(60000.0, RNAudioOptionDouble(options, @"progressIntervalMs", 250.0)));
		_audioFocusPolicy = [RNAudioOptionString(options, @"audioFocusPolicy") copy] ?: @"inherit";
		_playInBackground = RNAudioOptionBool(options, @"playInBackground", NO);

		_state = @"idle";
		_errorCode = @"";
		_errorMessage = @"";
	}
	return self;
}

- (void)dealloc {
	[self releasePlayer];
}

- (NSString *)playerId {
	return _playerId;
}

- (BOOL)isPlaying {
	return _isPlaying;
}

- (BOOL)isLoaded {
	return _isLoaded;
}

- (double)currentTime {
	return _currentTime;
}

- (double)duration {
	return _duration;
}

- (double)rate {
	return _rate;
}

- (BOOL)playInBackground {
	return _playInBackground;
}

- (NSString *)sessionOwnerKey {
	return [NSString stringWithFormat:@"player:%@", _playerId];
}

- (void)ensurePlayerCreated {
	if (_player != nil) {
		return;
	}
	_player = [[AVPlayer alloc] init];
	_player.actionAtItemEnd = AVPlayerActionAtItemEndNone;
	_player.volume = (float)_volume;
	_player.muted = _muted;
	_player.automaticallyWaitsToMinimizeStalling = YES;

	[_player addObserver:self
			  forKeyPath:@"timeControlStatus"
				 options:NSKeyValueObservingOptionNew
				 context:kPlayerTimeControlContext];
	_observingPlayer = YES;

	CMTime interval = CMTimeMakeWithSeconds(_progressIntervalMs / 1000.0, NSEC_PER_SEC);
	__weak RNAudioPlayerInstance *weakSelf = self;
	_timeObserverToken = [_player addPeriodicTimeObserverForInterval:interval
															   queue:dispatch_get_main_queue()
														  usingBlock:^(CMTime time) {
		__strong RNAudioPlayerInstance *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_released || strongSelf->_isSeeking) {
			return;
		}
		if (CMTIME_IS_NUMERIC(time)) {
			double sec = CMTimeGetSeconds(time);
			if (isfinite(sec) && sec >= 0.0) {
				strongSelf->_currentTime = sec;
				if (strongSelf->_isPlaying) {
					strongSelf->_didJustFinish = NO;
					[strongSelf emitStatus];
				}
			}
		}
	}];
}

- (void)detachCurrentItem {
	if (_currentItem != nil) {
		if (_observingItem) {
			@try {
				[_currentItem removeObserver:self forKeyPath:@"status" context:kItemStatusContext];
				[_currentItem removeObserver:self forKeyPath:@"loadedTimeRanges" context:kItemLoadedRangesContext];
			} @catch (NSException *ignored) {
			}
			_observingItem = NO;
		}
		[[NSNotificationCenter defaultCenter] removeObserver:self
														name:AVPlayerItemDidPlayToEndTimeNotification
													  object:_currentItem];
		[[NSNotificationCenter defaultCenter] removeObserver:self
														name:AVPlayerItemFailedToPlayToEndTimeNotification
													  object:_currentItem];
		_currentItem = nil;
	}
}

- (BOOL)loadSource:(NSDictionary *)source
		   options:(NSDictionary *)options
		requireUri:(BOOL)requireUri
			 error:(NSError **)error {
	if (_released) {
		if (error) {
			*error = RNAudioMakeError(@"ECANCELLED", @"AudioPlayer has been released");
		}
		return NO;
	}

	NSString *rawUri = RNAudioOptionString(source, @"uri");
	NSString *trimmedUri = [rawUri stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmedUri.length == 0) {
		if (requireUri) {
			NSError *emptyErr = RNAudioMakeError(@"EINVAL", @"Audio source URI is empty");
			if (error) {
				*error = emptyErr;
			}
			return NO;
		}
		return YES;
	}

	BOOL isBundled = RNAudioOptionBool(source, @"isBundledAsset", NO);
	BOOL isLocal = NO;
	NSError *resolveError = nil;
	NSURL *url = RNAudioResolveSourceURL(trimmedUri, isBundled, &isLocal, &resolveError);
	if (!url) {
		[_player pause];
		[self detachCurrentItem];
		if (_player != nil) {
			[_player replaceCurrentItemWithPlayerItem:nil];
		}
		_seekToken += 1;
		_state = @"error";
		_isLoaded = NO;
		_isPlaying = NO;
		_isBuffering = NO;
		_isSeeking = NO;
		_desiredPlaying = NO;
		_pausedByBackground = NO;
		_pausedByInterruption = NO;
		_hasPendingSeek = NO;
		_errorCode = RNAudioErrorCodeFromNSError(resolveError);
		_errorMessage = resolveError.localizedDescription ?: @"Invalid audio source";
		[_sessionManager deactivateOwner:[self sessionOwnerKey]];
		[self emitStatus];
		if (error) {
			*error = resolveError;
		}
		return NO;
	}

	[self ensurePlayerCreated];
	[_player pause];
	[self detachCurrentItem];
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];

	NSDictionary<NSString *, NSString *> *headers = RNAudioOptionHeaders(source, @"headers");
	NSMutableDictionary<NSString *, id> *assetOptions = [NSMutableDictionary dictionary];
	if (!isLocal && headers.count > 0) {
		assetOptions[@"AVURLAssetHTTPHeaderFieldsKey"] = headers;
	}
	AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:assetOptions.count > 0 ? assetOptions : nil];
	AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
	item.audioTimePitchAlgorithm = _preservesPitch
		? AVAudioTimePitchAlgorithmTimeDomain
		: AVAudioTimePitchAlgorithmVarispeed;

	_currentItem = item;
	[item addObserver:self forKeyPath:@"status" options:NSKeyValueObservingOptionNew context:kItemStatusContext];
	[item addObserver:self forKeyPath:@"loadedTimeRanges" options:NSKeyValueObservingOptionNew context:kItemLoadedRangesContext];
	_observingItem = YES;

	NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
	[nc addObserver:self
		   selector:@selector(handleItemDidPlayToEnd:)
			   name:AVPlayerItemDidPlayToEndTimeNotification
			 object:item];
	[nc addObserver:self
		   selector:@selector(handleItemFailedToPlayToEnd:)
			   name:AVPlayerItemFailedToPlayToEndTimeNotification
			 object:item];

	BOOL autoPlay = RNAudioOptionBool(options, @"autoPlay", NO);
	double initialPosition = fmax(0.0, RNAudioOptionDouble(options, @"initialPosition", 0.0));

	_seekToken += 1;
	_state = @"loading";
	_isLoaded = NO;
	_isPlaying = NO;
	_isBuffering = YES;
	_isSeeking = NO;
	_currentTime = initialPosition;
	_duration = 0.0;
	_bufferedTime = 0.0;
	_didJustFinish = NO;
	_errorCode = @"";
	_errorMessage = @"";
	_desiredPlaying = autoPlay;
	_pausedByBackground = NO;
	_pausedByInterruption = NO;
	_hasPendingSeek = initialPosition > 0.001;
	_pendingSeekSeconds = initialPosition;

	[_player replaceCurrentItemWithPlayerItem:item];
	[self emitStatus];
	return YES;
}

- (BOOL)syncSessionActive:(BOOL)active error:(NSError **)error {
	if (active && !_muted && _volume > 0.001) {
		return [_sessionManager activateOwner:[self sessionOwnerKey]
										 role:RNAudioOwnerRolePlayback
								  focusPolicy:_audioFocusPolicy
										error:error];
	}
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	return YES;
}

- (BOOL)playWithError:(NSError **)error {
	if (_released) {
		if (error) {
			*error = RNAudioMakeError(@"ECANCELLED", @"AudioPlayer has been released");
		}
		return NO;
	}
	if (_currentItem == nil || [_state isEqualToString:@"error"]) {
		if (error) {
			*error = RNAudioMakeError(
				@"EINVAL",
				[_state isEqualToString:@"error"]
					? @"Cannot play an AudioPlayer in error state; call replace() first"
					: @"No audio source loaded"
			);
		}
		return NO;
	}

	if (!_isLoaded) {
		_desiredPlaying = YES;
		_pausedByBackground = NO;
		_pausedByInterruption = NO;
		_didJustFinish = NO;
		_state = @"loading";
		[self emitStatus];
		return YES;
	}

	NSError *sessionError = nil;
	if (![self syncSessionActive:YES error:&sessionError]) {
		if (error) {
			*error = sessionError ?: RNAudioMakeError(@"ESESSION", @"Failed to activate audio session");
		}
		return NO;
	}

	_desiredPlaying = YES;
	_pausedByBackground = NO;
	_pausedByInterruption = NO;
	_didJustFinish = NO;
	_errorCode = @"";
	_errorMessage = @"";

	if ([_state isEqualToString:@"ended"]) {
		AVPlayerItem *expectedItem = _currentItem;
		NSUInteger seekToken = ++_seekToken;
		_currentTime = 0.0;
		_state = @"playing";
		_isPlaying = YES;
		__weak RNAudioPlayerInstance *weakSelf = self;
		[_player seekToTime:kCMTimeZero
			toleranceBefore:kCMTimeZero
			 toleranceAfter:kCMTimeZero
		  completionHandler:^(BOOL finished) {
			dispatch_async(dispatch_get_main_queue(), ^{
				__strong RNAudioPlayerInstance *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_released
					|| strongSelf->_seekToken != seekToken
					|| strongSelf->_currentItem != expectedItem
					|| !strongSelf->_desiredPlaying) {
					return;
				}
				if (finished) {
					[strongSelf startAVPlayerAtCurrentRate];
				} else {
					strongSelf->_desiredPlaying = NO;
					strongSelf->_isPlaying = NO;
					strongSelf->_isBuffering = NO;
					strongSelf->_state = @"ended";
					[strongSelf syncSessionActive:NO error:nil];
					[strongSelf emitStatus];
				}
			});
		}];
		[self emitStatus];
		return YES;
	}

	[self startAVPlayerAtCurrentRate];
	_isPlaying = YES;
	_state = @"playing";
	[self emitStatus];
	return YES;
}

- (void)startAVPlayerAtCurrentRate {
	if (!_player) {
		return;
	}
	_player.volume = (float)_volume;
	_player.muted = _muted;
	if (@available(iOS 16.0, *)) {
		_player.defaultRate = (float)_rate;
		[_player play];
	} else {
		_player.rate = (float)_rate;
	}
}

- (void)pause {
	if (_released) {
		return;
	}
	_desiredPlaying = NO;
	_pausedByBackground = NO;
	_pausedByInterruption = NO;
	[_player pause];
	_isPlaying = NO;
	if (_isLoaded && ![_state isEqualToString:@"ended"] && ![_state isEqualToString:@"error"]) {
		_state = @"paused";
	}
	[self syncSessionActive:NO error:nil];
	[self emitStatus];
}

- (void)stop {
	if (_released) {
		return;
	}
	_desiredPlaying = NO;
	_pausedByBackground = NO;
	_pausedByInterruption = NO;
	_didJustFinish = NO;
	_hasPendingSeek = NO;
	_isSeeking = NO;
	_seekToken += 1;
	[_player pause];
	_isPlaying = NO;
	_currentTime = 0.0;
	if (_player && _currentItem && _isLoaded) {
		[_player seekToTime:kCMTimeZero toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero];
	}
	if (_isLoaded) {
		_state = @"ready";
	} else if (_currentItem != nil && ![_state isEqualToString:@"error"]) {
		_state = @"loading";
	} else if (![_state isEqualToString:@"error"]) {
		_state = @"idle";
	}
	[self syncSessionActive:NO error:nil];
	[self emitStatus];
}

- (void)seekToSeconds:(double)seconds completion:(void (^)(void))completion {
	if (_released || _currentItem == nil || [_state isEqualToString:@"error"]) {
		if (completion) {
			completion();
		}
		return;
	}
	double clamped = fmax(0.0, seconds);
	if (_duration > 0.0) {
		clamped = fmin(clamped, _duration);
	}

	if (!_isLoaded || !_player) {
		_hasPendingSeek = YES;
		_pendingSeekSeconds = clamped;
		_currentTime = clamped;
		[self emitStatus];
		if (completion) {
			completion();
		}
		return;
	}

	NSUInteger seekToken = ++_seekToken;
	AVPlayerItem *expectedItem = _currentItem;
	_isSeeking = YES;
	_currentTime = clamped;
	_didJustFinish = NO;
	if ([_state isEqualToString:@"ended"] && clamped < _duration) {
		_state = _desiredPlaying ? @"playing" : @"paused";
	}
	[self emitStatus];

	CMTime target = CMTimeMakeWithSeconds(clamped, NSEC_PER_SEC);
	__weak RNAudioPlayerInstance *weakSelf = self;
	[_player seekToTime:target
		toleranceBefore:kCMTimeZero
		 toleranceAfter:kCMTimeZero
	  completionHandler:^(BOOL finished) {
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong RNAudioPlayerInstance *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_released) {
				if (completion) {
					completion();
				}
				return;
			}
			// Ignore stale/cancelled seek completions when superseded by a newer seek or source replace
			if (strongSelf->_seekToken != seekToken || strongSelf->_currentItem != expectedItem) {
				if (completion) {
					completion();
				}
				return;
			}
			strongSelf->_isSeeking = NO;
			if (strongSelf->_player) {
				if (finished) {
					CMTime cur = strongSelf->_player.currentTime;
					if (CMTIME_IS_NUMERIC(cur)) {
						double sec = CMTimeGetSeconds(cur);
						if (isfinite(sec) && sec >= 0.0) {
							strongSelf->_currentTime = sec;
						}
					}
					if (strongSelf->_desiredPlaying
						&& ![strongSelf->_state isEqualToString:@"loading"]
						&& strongSelf->_player.timeControlStatus == AVPlayerTimeControlStatusPaused) {
						[strongSelf startAVPlayerAtCurrentRate];
					}
				} else if (strongSelf->_desiredPlaying
					&& ![strongSelf->_state isEqualToString:@"loading"]
					&& strongSelf->_player.timeControlStatus == AVPlayerTimeControlStatusPaused) {
					strongSelf->_desiredPlaying = NO;
					strongSelf->_isPlaying = NO;
					strongSelf->_isBuffering = NO;
					strongSelf->_state = @"paused";
					[strongSelf syncSessionActive:NO error:nil];
				}
			}
			[strongSelf emitStatus];
			if (completion) {
				completion();
			}
		});
	}];
}

- (void)setVolume:(double)volume {
	if (_released) {
		return;
	}
	_volume = fmax(0.0, fmin(1.0, volume));
	if (_player) {
		_player.volume = (float)_volume;
	}
	if (_isPlaying || (_desiredPlaying && _isLoaded)) {
		[self syncSessionActive:YES error:nil];
	}
	[self emitStatus];
}

- (void)setMuted:(BOOL)muted {
	if (_released) {
		return;
	}
	_muted = muted;
	if (_player) {
		_player.muted = muted;
	}
	if (_isPlaying || (_desiredPlaying && _isLoaded)) {
		[self syncSessionActive:YES error:nil];
	}
	[self emitStatus];
}

- (void)setRate:(double)rate preservesPitch:(BOOL)preservesPitch {
	if (_released) {
		return;
	}
	_rate = fmax(0.25, fmin(4.0, rate));
	_preservesPitch = preservesPitch;
	if (_currentItem) {
		_currentItem.audioTimePitchAlgorithm = _preservesPitch
			? AVAudioTimePitchAlgorithmTimeDomain
			: AVAudioTimePitchAlgorithmVarispeed;
	}
	if (_player) {
		if (@available(iOS 16.0, *)) {
			_player.defaultRate = (float)_rate;
		}
		if (_isPlaying && _desiredPlaying) {
			_player.rate = (float)_rate;
		}
	}
	[self emitStatus];
}

- (void)setLoop:(BOOL)loop {
	if (_released) {
		return;
	}
	_loop = loop;
	[self emitStatus];
}

#pragma mark - App Lifecycle & Interruptions

- (void)handleAppDidEnterBackground {
	if (_released) {
		return;
	}
	BOOL allowBg = _playInBackground || _sessionManager.staysActiveInBackground;
	if (!allowBg && (_isPlaying || _desiredPlaying)) {
		_pausedByBackground = YES;
		_desiredPlaying = NO;
		[_player pause];
		_isPlaying = NO;
		if (_isLoaded) {
			_state = @"paused";
		}
		[self syncSessionActive:NO error:nil];
		[self emitStatus];
	}
}

- (void)handleAppWillEnterForeground {
	if (_released) {
		return;
	}
	if (_pausedByBackground) {
		_pausedByBackground = NO;
		[self playWithError:nil];
	}
}

- (void)handleInterruptionBegan {
	if (_released) {
		return;
	}
	if (_isPlaying || _desiredPlaying) {
		_pausedByInterruption = YES;
		_desiredPlaying = NO;
		[_player pause];
		_isPlaying = NO;
		if (_isLoaded) {
			_state = @"paused";
		}
		[_sessionManager removeInterruptedOwner:[self sessionOwnerKey]];
		[self emitStatus];
	} else {
		[_sessionManager removeInterruptedOwner:[self sessionOwnerKey]];
	}
}

- (void)handleInterruptionEndedWithShouldResume:(BOOL)shouldResume autoResume:(BOOL)autoResume {
	if (_released) {
		return;
	}
	if (_pausedByInterruption) {
		_pausedByInterruption = NO;
		if (shouldResume && autoResume) {
			[self playWithError:nil];
		}
	}
}

- (void)handleBecomingNoisy {
	if (_released) {
		return;
	}
	if (_isPlaying || _desiredPlaying) {
		[self pause];
	}
}

#pragma mark - KVO & Notifications

- (void)observeValueForKeyPath:(NSString *)keyPath
					  ofObject:(id)object
						change:(NSDictionary<NSKeyValueChangeKey, id> *)change
					   context:(void *)context {
	if (context == kItemStatusContext) {
		dispatch_async(dispatch_get_main_queue(), ^{
			if (self->_released || object != self->_currentItem) {
				return;
			}
			[self handleItemStatusChanged];
		});
	} else if (context == kItemLoadedRangesContext) {
		dispatch_async(dispatch_get_main_queue(), ^{
			if (self->_released || object != self->_currentItem) {
				return;
			}
			[self updateBufferedTime];
		});
	} else if (context == kPlayerTimeControlContext) {
		dispatch_async(dispatch_get_main_queue(), ^{
			if (self->_released || object != self->_player) {
				return;
			}
			[self handleTimeControlStatusChanged];
		});
	} else {
		[super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
	}
}

- (void)finishLoadedState {
	if (_desiredPlaying) {
		NSError *playError = nil;
		if (![self playWithError:&playError]) {
			_desiredPlaying = NO;
			_isPlaying = NO;
			_isBuffering = NO;
			_state = @"ready";
			if (playError) {
				_errorCode = RNAudioErrorCodeFromNSError(playError);
				_errorMessage = playError.localizedDescription ?: @"Failed to start playback";
			}
			[self emitStatus];
		}
	} else if ([_state isEqualToString:@"loading"]) {
		_state = @"ready";
		[self emitStatus];
	}
}

- (void)handleItemStatusChanged {
	if (!_currentItem) {
		return;
	}
	if (_currentItem.status == AVPlayerItemStatusReadyToPlay) {
		CMTime dur = _currentItem.duration;
		if (CMTIME_IS_NUMERIC(dur)) {
			double sec = CMTimeGetSeconds(dur);
			_duration = (isfinite(sec) && sec > 0.0) ? sec : 0.0;
		} else {
			_duration = 0.0;
		}
		_isLoaded = YES;
		_isBuffering = NO;
		_errorCode = @"";
		_errorMessage = @"";
		[self updateBufferedTimeSilent];

		if (_hasPendingSeek) {
			double target = _pendingSeekSeconds;
			_hasPendingSeek = NO;
			AVPlayerItem *expectedItem = _currentItem;
			__weak RNAudioPlayerInstance *weakSelf = self;
			[self seekToSeconds:target completion:^{
				__strong RNAudioPlayerInstance *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_released || strongSelf->_currentItem != expectedItem) {
					return;
				}
				[strongSelf finishLoadedState];
			}];
			return;
		}

		[self finishLoadedState];
	} else if (_currentItem.status == AVPlayerItemStatusFailed) {
		NSError *err = _currentItem.error;
		_seekToken += 1;
		_state = @"error";
		_isLoaded = NO;
		_isPlaying = NO;
		_isBuffering = NO;
		_isSeeking = NO;
		_desiredPlaying = NO;
		_pausedByBackground = NO;
		_pausedByInterruption = NO;
		_hasPendingSeek = NO;
		_errorCode = RNAudioErrorCodeFromNSError(err);
		_errorMessage = err.localizedDescription ?: @"Failed to load audio item";
		[self syncSessionActive:NO error:nil];
		[self emitStatus];
	}
}

- (void)handleTimeControlStatusChanged {
	if (!_player || !_isLoaded) {
		return;
	}
	AVPlayerTimeControlStatus tcs = _player.timeControlStatus;
	BOOL changed = NO;
	if (tcs == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate) {
		if (!_isBuffering) {
			_isBuffering = YES;
			changed = YES;
		}
	} else if (tcs == AVPlayerTimeControlStatusPlaying) {
		if (_isBuffering || !_isPlaying || ![_state isEqualToString:@"playing"]) {
			_isBuffering = NO;
			_isPlaying = YES;
			_state = @"playing";
			changed = YES;
		}
	} else if (tcs == AVPlayerTimeControlStatusPaused) {
		if (_isPlaying) {
			_isPlaying = NO;
			if (![_state isEqualToString:@"ended"] && ![_state isEqualToString:@"error"] && ![_state isEqualToString:@"ready"]) {
				_state = @"paused";
			}
			changed = YES;
		}
		if (_isBuffering) {
			_isBuffering = NO;
			changed = YES;
		}
	}
	if (changed) {
		[self emitStatus];
	}
}

- (void)updateBufferedTimeSilent {
	if (!_currentItem) {
		return;
	}
	NSArray<NSValue *> *ranges = _currentItem.loadedTimeRanges;
	if (ranges.count == 0) {
		return;
	}
	double matchedEnd = -1.0;
	double maxEnd = 0.0;
	for (NSValue *val in ranges) {
		CMTimeRange range = val.CMTimeRangeValue;
		CMTime start = range.start;
		CMTime end = CMTimeRangeGetEnd(range);
		if (!CMTIME_IS_NUMERIC(start) || !CMTIME_IS_NUMERIC(end)) {
			continue;
		}
		double startSec = CMTimeGetSeconds(start);
		double endSec = CMTimeGetSeconds(end);
		if (!isfinite(startSec) || !isfinite(endSec) || endSec < 0.0) {
			continue;
		}
		if (endSec > maxEnd) {
			maxEnd = endSec;
		}
		if (_currentTime >= startSec - 0.5 && _currentTime <= endSec + 0.5 && endSec > matchedEnd) {
			matchedEnd = endSec;
		}
	}
	double nextBuffered = matchedEnd >= 0.0 ? matchedEnd : maxEnd;
	if (isfinite(nextBuffered) && nextBuffered >= 0.0) {
		_bufferedTime = nextBuffered;
	}
}

- (void)updateBufferedTime {
	double prev = _bufferedTime;
	[self updateBufferedTimeSilent];
	if (fabs(_bufferedTime - prev) >= 0.25) {
		[self emitStatus];
	}
}

- (void)handleItemDidPlayToEnd:(NSNotification *)notification {
	dispatch_async(dispatch_get_main_queue(), ^{
		if (self->_released || notification.object != self->_currentItem) {
			return;
		}
		if (self->_duration > 0.0) {
			self->_currentTime = self->_duration;
		}
		if (self->_loop && self->_desiredPlaying) {
			AVPlayerItem *expectedItem = self->_currentItem;
			NSUInteger seekToken = ++self->_seekToken;
			self->_didJustFinish = YES;
			[self emitStatus];
			self->_didJustFinish = NO;
			self->_currentTime = 0.0;
			__weak RNAudioPlayerInstance *weakSelf = self;
			[self->_player seekToTime:kCMTimeZero
					  toleranceBefore:kCMTimeZero
					   toleranceAfter:kCMTimeZero
					completionHandler:^(BOOL finished) {
				dispatch_async(dispatch_get_main_queue(), ^{
					__strong RNAudioPlayerInstance *strongSelf = weakSelf;
					if (!strongSelf || strongSelf->_released
						|| strongSelf->_seekToken != seekToken
						|| strongSelf->_currentItem != expectedItem
						|| !strongSelf->_desiredPlaying) {
						return;
					}
					if (finished) {
						[strongSelf startAVPlayerAtCurrentRate];
					} else {
						strongSelf->_desiredPlaying = NO;
						strongSelf->_isPlaying = NO;
						strongSelf->_isBuffering = NO;
						strongSelf->_state = @"ended";
						[strongSelf->_player pause];
						[strongSelf syncSessionActive:NO error:nil];
						[strongSelf emitStatus];
					}
				});
			}];
		} else {
			self->_desiredPlaying = NO;
			self->_isPlaying = NO;
			self->_isBuffering = NO;
			self->_state = @"ended";
			self->_didJustFinish = YES;
			[self->_player pause];
			[self syncSessionActive:NO error:nil];
			[self emitStatus];
		}
	});
}

- (void)handleItemFailedToPlayToEnd:(NSNotification *)notification {
	NSError *err = notification.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
	dispatch_async(dispatch_get_main_queue(), ^{
		if (self->_released || notification.object != self->_currentItem) {
			return;
		}
		self->_seekToken += 1;
		self->_isLoaded = NO;
		self->_desiredPlaying = NO;
		self->_pausedByBackground = NO;
		self->_pausedByInterruption = NO;
		self->_isPlaying = NO;
		self->_isBuffering = NO;
		self->_isSeeking = NO;
		self->_hasPendingSeek = NO;
		self->_state = @"error";
		self->_errorCode = RNAudioErrorCodeFromNSError(err);
		self->_errorMessage = err.localizedDescription ?: @"Playback interrupted by stream error";
		[self->_player pause];
		[self syncSessionActive:NO error:nil];
		[self emitStatus];
	});
}

#pragma mark - Status & Release

- (NSDictionary<NSString *, id> *)statusDictionary {
	return @{
		@"playerId": _playerId ?: @"",
		@"state": _state ?: @"idle",
		@"isLoaded": @(_isLoaded),
		@"isPlaying": @(_isPlaying),
		@"isBuffering": @(_isBuffering),
		@"isSeeking": @(_isSeeking),
		@"currentTime": @(_currentTime),
		@"duration": @(_duration),
		@"bufferedTime": @(_bufferedTime),
		@"volume": @(_volume),
		@"muted": @(_muted),
		@"rate": @(_rate),
		@"loop": @(_loop),
		@"didJustFinish": @(_didJustFinish),
		@"errorCode": _errorCode ?: @"",
		@"errorMessage": _errorMessage ?: @"",
	};
}

- (void)emitStatus {
	if (_released || !_statusCallback) {
		return;
	}
	_statusCallback([self statusDictionary]);
}

- (void)releasePlayer {
	if (_released) {
		return;
	}
	_released = YES;
	_desiredPlaying = NO;
	_isPlaying = NO;
	_seekToken += 1;

	if (_timeObserverToken != nil && _player != nil) {
		[_player removeTimeObserver:_timeObserverToken];
		_timeObserverToken = nil;
	}
	if (_observingPlayer && _player != nil) {
		@try {
			[_player removeObserver:self forKeyPath:@"timeControlStatus" context:kPlayerTimeControlContext];
		} @catch (NSException *ignored) {
		}
		_observingPlayer = NO;
	}
	[self detachCurrentItem];
	if (_player != nil) {
		[_player pause];
		[_player replaceCurrentItemWithPlayerItem:nil];
		_player = nil;
	}
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	_statusCallback = nil;
}

@end
