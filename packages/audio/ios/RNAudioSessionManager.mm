#import "RNAudioSessionManager.h"
#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#import <os/lock.h>

@interface RNAudioOwnerEntry : NSObject
@property (nonatomic, assign) RNAudioOwnerRole role;
@property (nonatomic, copy) NSString *focusPolicy;
@end

@implementation RNAudioOwnerEntry
@end

@implementation RNAudioSessionManager {
	BOOL _playsInSilentMode;
	NSString *_interruptionMode;
	BOOL _staysActiveInBackground;
	BOOL _playThroughEarpiece;
	BOOL _allowsBluetooth;
	BOOL _autoResumeAfterInterruption;
	BOOL _disableAudioSessionManagement;

	os_unfair_lock _sessionLock;
	NSMutableDictionary<NSString *, RNAudioOwnerEntry *> *_owners;
	BOOL _didActivateSession;
	BOOL _shouldNotifyOthersOnDeactivate;
	BOOL _invalidated;
}

- (instancetype)init {
	if (self = [super init]) {
		_playsInSilentMode = YES;
		_interruptionMode = @"doNotMix";
		_staysActiveInBackground = NO;
		_playThroughEarpiece = NO;
		_allowsBluetooth = YES;
		_autoResumeAfterInterruption = NO;
		_disableAudioSessionManagement = NO;
		_sessionLock = OS_UNFAIR_LOCK_INIT;
		_owners = [NSMutableDictionary dictionary];
		_didActivateSession = NO;
		_shouldNotifyOthersOnDeactivate = NO;
		_invalidated = NO;

		NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
		AVAudioSession *session = [AVAudioSession sharedInstance];
		[nc addObserver:self
			   selector:@selector(handleInterruption:)
				   name:AVAudioSessionInterruptionNotification
				 object:session];
		[nc addObserver:self
			   selector:@selector(handleRouteChange:)
				   name:AVAudioSessionRouteChangeNotification
				 object:session];
		[nc addObserver:self
			   selector:@selector(handleMediaServicesReset:)
				   name:AVAudioSessionMediaServicesWereResetNotification
				 object:session];
	}
	return self;
}

- (void)dealloc {
	[[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (BOOL)autoResumeAfterInterruption {
	return _autoResumeAfterInterruption;
}

- (BOOL)staysActiveInBackground {
	return _staysActiveInBackground;
}

- (BOOL)disableAudioSessionManagement {
	os_unfair_lock_lock(&_sessionLock);
	BOOL disabled = _disableAudioSessionManagement;
	os_unfair_lock_unlock(&_sessionLock);
	return disabled;
}

- (void)configureWithDictionary:(NSDictionary *)config error:(NSError **)error {
	if (![config isKindOfClass:[NSDictionary class]]) {
		return;
	}

	BOOL prevDisabled = _disableAudioSessionManagement;

	if (config[@"playsInSilentMode"] != nil && config[@"playsInSilentMode"] != [NSNull null]) {
		_playsInSilentMode = [config[@"playsInSilentMode"] boolValue];
	}
	NSString *mode = RNAudioOptionString(config, @"interruptionMode");
	if ([mode isEqualToString:@"doNotMix"] || [mode isEqualToString:@"duckOthers"] || [mode isEqualToString:@"mixWithOthers"]) {
		_interruptionMode = [mode copy];
	}
	if (config[@"staysActiveInBackground"] != nil && config[@"staysActiveInBackground"] != [NSNull null]) {
		_staysActiveInBackground = [config[@"staysActiveInBackground"] boolValue];
	}
	if (config[@"playThroughEarpiece"] != nil && config[@"playThroughEarpiece"] != [NSNull null]) {
		_playThroughEarpiece = [config[@"playThroughEarpiece"] boolValue];
	}
	if (config[@"allowsBluetooth"] != nil && config[@"allowsBluetooth"] != [NSNull null]) {
		_allowsBluetooth = [config[@"allowsBluetooth"] boolValue];
	}
	if (config[@"autoResumeAfterInterruption"] != nil && config[@"autoResumeAfterInterruption"] != [NSNull null]) {
		_autoResumeAfterInterruption = [config[@"autoResumeAfterInterruption"] boolValue];
	}

	BOOL nextDisabled = prevDisabled;
	if (config[@"disableAudioSessionManagement"] != nil && config[@"disableAudioSessionManagement"] != [NSNull null]) {
		nextDisabled = [config[@"disableAudioSessionManagement"] boolValue];
	}

	os_unfair_lock_lock(&_sessionLock);
	_disableAudioSessionManagement = nextDisabled;
	BOOL shouldDeactivateOnDisable = (!prevDisabled && nextDisabled && _didActivateSession);
	BOOL notifyOthers = _shouldNotifyOthersOnDeactivate;
	if (shouldDeactivateOnDisable) {
		_didActivateSession = NO;
		_shouldNotifyOthersOnDeactivate = NO;
	}
	BOOL shouldReconcile = !nextDisabled && (_owners.count > 0 || _didActivateSession);
	os_unfair_lock_unlock(&_sessionLock);

	if (shouldDeactivateOnDisable) {
		AVAudioSession *session = [AVAudioSession sharedInstance];
		AVAudioSessionSetActiveOptions opts = notifyOthers
			? AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation
			: 0;
		[session setActive:NO withOptions:opts error:nil];
		return;
	}

	if (shouldReconcile) {
		[self reconcileSessionWithError:error];
	}
}

- (NSDictionary<NSString *, id> *)sessionConfigDictionary {
	return @{
		@"playsInSilentMode": @(_playsInSilentMode),
		@"interruptionMode": _interruptionMode ?: @"doNotMix",
		@"staysActiveInBackground": @(_staysActiveInBackground),
		@"playThroughEarpiece": @(_playThroughEarpiece),
		@"allowsBluetooth": @(_allowsBluetooth),
		@"autoResumeAfterInterruption": @(_autoResumeAfterInterruption),
		@"disableAudioSessionManagement": @(self.disableAudioSessionManagement),
	};
}

- (NSDictionary<NSString *, id> *)currentRouteInfoDictionary {
	AVAudioSession *session = [AVAudioSession sharedInstance];
	AVAudioSessionRouteDescription *route = session.currentRoute;
	AVAudioSessionPortDescription *output = route.outputs.firstObject;

	NSString *routeType = @"unknown";
	NSString *routeName = output.portName ?: @"";
	BOOL isBluetooth = NO;
	BOOL isHeadphones = NO;
	BOOL isEarpiece = NO;
	BOOL isSpeaker = NO;

	if (output != nil) {
		AVAudioSessionPort portType = output.portType;
		if ([portType isEqualToString:AVAudioSessionPortBuiltInSpeaker]) {
			routeType = @"speaker";
			isSpeaker = YES;
		} else if ([portType isEqualToString:AVAudioSessionPortBuiltInReceiver]) {
			routeType = @"earpiece";
			isEarpiece = YES;
		} else if ([portType isEqualToString:AVAudioSessionPortHeadphones] ||
				   [portType isEqualToString:AVAudioSessionPortHeadsetMic] ||
				   [portType isEqualToString:AVAudioSessionPortLineOut]) {
			routeType = @"headphones";
			isHeadphones = YES;
		} else if ([portType isEqualToString:AVAudioSessionPortBluetoothA2DP] ||
				   [portType isEqualToString:AVAudioSessionPortBluetoothHFP] ||
				   [portType isEqualToString:AVAudioSessionPortBluetoothLE]) {
			routeType = @"bluetooth";
			isBluetooth = YES;
		} else if ([portType isEqualToString:AVAudioSessionPortAirPlay]) {
			routeType = @"airplay";
		} else if ([portType isEqualToString:AVAudioSessionPortUSBAudio]) {
			routeType = @"usb";
		}
	}

	return @{
		@"type": routeType,
		@"name": routeName,
		@"isBluetooth": @(isBluetooth),
		@"isHeadphones": @(isHeadphones),
		@"isEarpiece": @(isEarpiece),
		@"isSpeaker": @(isSpeaker),
	};
}

- (BOOL)activateOwner:(NSString *)ownerId
				 role:(RNAudioOwnerRole)role
		  focusPolicy:(NSString *)focusPolicy
				error:(NSError **)error {
	if (ownerId.length == 0) {
		return YES;
	}
	os_unfair_lock_lock(&_sessionLock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_sessionLock);
		return YES;
	}
	RNAudioOwnerEntry *previous = _owners[ownerId];
	RNAudioOwnerEntry *entry = [[RNAudioOwnerEntry alloc] init];
	entry.role = role;
	entry.focusPolicy = focusPolicy.length > 0 ? focusPolicy : @"inherit";
	_owners[ownerId] = entry;
	BOOL disabled = _disableAudioSessionManagement;
	os_unfair_lock_unlock(&_sessionLock);

	if (disabled) {
		return YES;
	}
	BOOL ok = [self reconcileSessionWithError:error];
	if (!ok) {
		os_unfair_lock_lock(&_sessionLock);
		if (previous != nil) {
			_owners[ownerId] = previous;
		} else {
			[_owners removeObjectForKey:ownerId];
		}
		os_unfair_lock_unlock(&_sessionLock);
	}
	return ok;
}

- (void)deactivateOwner:(NSString *)ownerId {
	if (ownerId.length == 0) {
		return;
	}
	os_unfair_lock_lock(&_sessionLock);
	if (_owners[ownerId] == nil) {
		os_unfair_lock_unlock(&_sessionLock);
		return;
	}
	[_owners removeObjectForKey:ownerId];
	BOOL disabled = _disableAudioSessionManagement;
	os_unfair_lock_unlock(&_sessionLock);

	if (disabled) {
		return;
	}
	[self reconcileSessionWithError:nil];
}

- (void)removeInterruptedOwner:(NSString *)ownerId {
	if (ownerId.length == 0) {
		return;
	}
	os_unfair_lock_lock(&_sessionLock);
	[_owners removeObjectForKey:ownerId];
	os_unfair_lock_unlock(&_sessionLock);
}

- (void)ensureAmbientForSoundEffect {
	os_unfair_lock_lock(&_sessionLock);
	BOOL skip = _invalidated || _disableAudioSessionManagement || _didActivateSession;
	if (skip) {
		os_unfair_lock_unlock(&_sessionLock);
		return;
	}
	AVAudioSession *session = [AVAudioSession sharedInstance];
	if (![session.category isEqualToString:AVAudioSessionCategoryAmbient] || !_didActivateSession) {
		[session setCategory:AVAudioSessionCategoryAmbient error:nil];
		if ([session setActive:YES error:nil]) {
			_didActivateSession = YES;
			_shouldNotifyOthersOnDeactivate = NO;
		}
	}
	os_unfair_lock_unlock(&_sessionLock);
}

- (void)invalidate {
	os_unfair_lock_lock(&_sessionLock);
	_invalidated = YES;
	[_owners removeAllObjects];
	BOOL shouldDeactivate = !_disableAudioSessionManagement && _didActivateSession;
	BOOL notifyOthers = _shouldNotifyOthersOnDeactivate;
	_didActivateSession = NO;
	_shouldNotifyOthersOnDeactivate = NO;
	os_unfair_lock_unlock(&_sessionLock);

	[[NSNotificationCenter defaultCenter] removeObserver:self];
	if (shouldDeactivate) {
		AVAudioSession *session = [AVAudioSession sharedInstance];
		AVAudioSessionSetActiveOptions options = notifyOthers
			? AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation
			: 0;
		[session setActive:NO withOptions:options error:nil];
	}
}

- (BOOL)reconcileSessionWithError:(NSError **)error {
	os_unfair_lock_lock(&_sessionLock);
	if (_invalidated || _disableAudioSessionManagement) {
		os_unfair_lock_unlock(&_sessionLock);
		return YES;
	}

	AVAudioSession *session = [AVAudioSession sharedInstance];

	BOOL hasRecord = NO;
	BOOL hasPlayback = NO;
	// Priority: exclusive (3) > duck (2) > mix (1)
	NSInteger effectivePlaybackPriority = 0;

	for (RNAudioOwnerEntry *entry in _owners.allValues) {
		if (entry.role == RNAudioOwnerRoleRecord) {
			hasRecord = YES;
		} else if (entry.role == RNAudioOwnerRolePlayback) {
			hasPlayback = YES;
			NSString *policy = entry.focusPolicy;
			if ([policy isEqualToString:@"inherit"] || policy.length == 0) {
				if ([_interruptionMode isEqualToString:@"mixWithOthers"]) {
					policy = @"mix";
				} else if ([_interruptionMode isEqualToString:@"duckOthers"]) {
					policy = @"duck";
				} else {
					policy = @"exclusive";
				}
			}
			NSInteger p = 3;
			if ([policy isEqualToString:@"mix"]) {
				p = 1;
			} else if ([policy isEqualToString:@"duck"]) {
				p = 2;
			}
			if (p > effectivePlaybackPriority) {
				effectivePlaybackPriority = p;
			}
		}
	}

	if (!hasRecord && !hasPlayback) {
		if (_didActivateSession && !_staysActiveInBackground) {
			AVAudioSessionSetActiveOptions options = _shouldNotifyOthersOnDeactivate
				? AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation
				: 0;
			[session setActive:NO withOptions:options error:nil];
			_didActivateSession = NO;
			_shouldNotifyOthersOnDeactivate = NO;
		}
		os_unfair_lock_unlock(&_sessionLock);
		return YES;
	}

	AVAudioSessionCategory category = AVAudioSessionCategoryPlayback;
	AVAudioSessionMode mode = AVAudioSessionModeDefault;
	AVAudioSessionCategoryOptions options = 0;
	BOOL notifyOthersOnDeactivate = NO;

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	AVAudioSessionCategoryOptions bluetoothHfpOption = AVAudioSessionCategoryOptionAllowBluetooth;
#pragma clang diagnostic pop

	if (hasRecord) {
		category = AVAudioSessionCategoryPlayAndRecord;
		mode = _playThroughEarpiece ? AVAudioSessionModeVoiceChat : AVAudioSessionModeDefault;
		if (!_playThroughEarpiece) {
			options |= AVAudioSessionCategoryOptionDefaultToSpeaker;
		}
		if (_allowsBluetooth) {
			options |= bluetoothHfpOption | AVAudioSessionCategoryOptionAllowBluetoothA2DP;
		}
		notifyOthersOnDeactivate = YES;
	} else if (_playThroughEarpiece) {
		category = AVAudioSessionCategoryPlayAndRecord;
		mode = AVAudioSessionModeVoiceChat;
		if (_allowsBluetooth) {
			options |= bluetoothHfpOption | AVAudioSessionCategoryOptionAllowBluetoothA2DP;
		}
		if (effectivePlaybackPriority == 1) {
			options |= AVAudioSessionCategoryOptionMixWithOthers;
		} else if (effectivePlaybackPriority == 2) {
			options |= AVAudioSessionCategoryOptionDuckOthers;
			notifyOthersOnDeactivate = YES;
		} else {
			notifyOthersOnDeactivate = YES;
		}
	} else if (!_playsInSilentMode) {
		if (effectivePlaybackPriority == 1) {
			category = AVAudioSessionCategoryAmbient;
		} else {
			category = AVAudioSessionCategorySoloAmbient;
			notifyOthersOnDeactivate = YES;
		}
	} else {
		category = AVAudioSessionCategoryPlayback;
		if (effectivePlaybackPriority == 1) {
			options |= AVAudioSessionCategoryOptionMixWithOthers;
		} else if (effectivePlaybackPriority == 2) {
			options |= AVAudioSessionCategoryOptionDuckOthers;
			notifyOthersOnDeactivate = YES;
		} else {
			notifyOthersOnDeactivate = YES;
		}
	}

	NSError *sessionError = nil;
	BOOL ok = [session setCategory:category mode:mode options:options error:&sessionError];
	if (!ok) {
		os_unfair_lock_unlock(&_sessionLock);
		if (error) {
			*error = RNAudioMakeError(@"ESESSION", sessionError.localizedDescription ?: @"Failed to configure AVAudioSession");
		}
		return NO;
	}

	ok = [session setActive:YES error:&sessionError];
	if (!ok) {
		os_unfair_lock_unlock(&_sessionLock);
		if (error) {
			*error = RNAudioMakeError(@"ESESSION", sessionError.localizedDescription ?: @"Failed to activate AVAudioSession");
		}
		return NO;
	}

	if ([category isEqualToString:AVAudioSessionCategoryPlayAndRecord]) {
		AVAudioSessionPortOverride portOverride = _playThroughEarpiece
			? AVAudioSessionPortOverrideNone
			: AVAudioSessionPortOverrideSpeaker;
		// Only override to speaker when no external output route (headphones/bluetooth/usb/airplay/hdmi/carplay/line-out) is connected
		BOOL externalConnected = NO;
		for (AVAudioSessionPortDescription *output in session.currentRoute.outputs) {
			AVAudioSessionPort portType = output.portType;
			if (![portType isEqualToString:AVAudioSessionPortBuiltInSpeaker]
				&& ![portType isEqualToString:AVAudioSessionPortBuiltInReceiver]) {
				externalConnected = YES;
				break;
			}
		}
		if (_playThroughEarpiece || !externalConnected) {
			[session overrideOutputAudioPort:portOverride error:nil];
		}
	}

	_didActivateSession = YES;
	_shouldNotifyOthersOnDeactivate = notifyOthersOnDeactivate;
	os_unfair_lock_unlock(&_sessionLock);
	return YES;
}

#pragma mark - Notifications

- (void)handleInterruption:(NSNotification *)notification {
	NSDictionary *info = notification.userInfo;
	NSNumber *typeNum = info[AVAudioSessionInterruptionTypeKey];
	if (!typeNum) {
		return;
	}
	AVAudioSessionInterruptionType type = (AVAudioSessionInterruptionType)typeNum.unsignedIntegerValue;

	if (type == AVAudioSessionInterruptionTypeBegan) {
		if (@available(iOS 14.5, *)) {
			NSNumber *reasonNum = info[AVAudioSessionInterruptionReasonKey];
			if (reasonNum && (AVAudioSessionInterruptionReason)reasonNum.unsignedIntegerValue == AVAudioSessionInterruptionReasonAppWasSuspended) {
				return;
			}
		}
	}

	dispatch_async(dispatch_get_main_queue(), ^{
		os_unfair_lock_lock(&self->_sessionLock);
		BOOL isInvalidated = self->_invalidated;
		if (!isInvalidated && type == AVAudioSessionInterruptionTypeBegan) {
			self->_didActivateSession = NO;
			self->_shouldNotifyOthersOnDeactivate = NO;
		}
		os_unfair_lock_unlock(&self->_sessionLock);

		if (isInvalidated) {
			return;
		}
		if (type == AVAudioSessionInterruptionTypeBegan) {
			[self.delegate audioSessionDidReceiveInterruption:@"began"
												 shouldResume:NO
													   reason:@"interruption"];
		} else if (type == AVAudioSessionInterruptionTypeEnded) {
			AVAudioSessionInterruptionOptions opts = (AVAudioSessionInterruptionOptions)[info[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue];
			BOOL shouldResume = (opts & AVAudioSessionInterruptionOptionShouldResume) != 0;
			[self.delegate audioSessionDidReceiveInterruption:@"ended"
												 shouldResume:shouldResume
													   reason:@"interruption"];
		}
	});
}

- (void)handleRouteChange:(NSNotification *)notification {
	NSDictionary *info = notification.userInfo;
	AVAudioSessionRouteChangeReason rawReason = (AVAudioSessionRouteChangeReason)[info[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue];

	NSString *reasonStr = @"unknown";
	BOOL becameNoisy = NO;
	switch (rawReason) {
		case AVAudioSessionRouteChangeReasonNewDeviceAvailable:
			reasonStr = @"newDeviceAvailable";
			break;
		case AVAudioSessionRouteChangeReasonOldDeviceUnavailable:
			reasonStr = @"oldDeviceUnavailable";
			becameNoisy = YES;
			break;
		case AVAudioSessionRouteChangeReasonCategoryChange:
			reasonStr = @"categoryChange";
			break;
		case AVAudioSessionRouteChangeReasonOverride:
			reasonStr = @"override";
			break;
		default:
			reasonStr = @"unknown";
			break;
	}

	dispatch_async(dispatch_get_main_queue(), ^{
		os_unfair_lock_lock(&self->_sessionLock);
		BOOL isInvalidated = self->_invalidated;
		os_unfair_lock_unlock(&self->_sessionLock);
		if (isInvalidated) {
			return;
		}
		NSDictionary *routeInfo = [self currentRouteInfoDictionary];
		if (becameNoisy) {
			[self.delegate audioSessionDidBecomeNoisy];
		}
		[self.delegate audioSessionDidChangeRouteWithReason:reasonStr routeInfo:routeInfo];
	});
}

- (void)handleMediaServicesReset:(NSNotification *)notification {
	dispatch_async(dispatch_get_main_queue(), ^{
		os_unfair_lock_lock(&self->_sessionLock);
		BOOL isInvalidated = self->_invalidated;
		if (!isInvalidated) {
			self->_didActivateSession = NO;
			self->_shouldNotifyOthersOnDeactivate = NO;
		}
		os_unfair_lock_unlock(&self->_sessionLock);

		if (isInvalidated) {
			return;
		}
		[self.delegate audioSessionDidReceiveInterruption:@"began"
											 shouldResume:NO
												   reason:@"mediaServicesReset"];
	});
}

@end
