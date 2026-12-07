#import "RNAudioRecorderInstance.h"
#import "RNAudioSessionManager.h"
#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#include <math.h>

@interface RNAudioRecorderInstance () <AVAudioRecorderDelegate>
@end

@implementation RNAudioRecorderInstance {
	NSString *_recorderId;
	__weak RNAudioSessionManager *_sessionManager;
	RNAudioRecorderStatusCallback _statusCallback;

	AVAudioRecorder *_recorder;
	dispatch_source_t _meteringTimer;
	BOOL _released;

	// Current configuration
	NSString *_format;
	double _sampleRate;
	NSInteger _channels;
	NSInteger _bitRate;
	BOOL _meteringEnabled;
	double _meteringIntervalMs;
	double _maxDuration;
	NSString *_outputPath;
	BOOL _isTempOutput;

	// State
	NSString *_state;
	BOOL _isRecording;
	BOOL _isPaused;
	double _duration;
	double _metering;
	double _peakMetering;
	double _normalizedLevel;
	NSString *_stopReason;
	NSString *_errorCode;
	NSString *_errorMessage;
	NSDictionary<NSString *, id> *_lastResult;
}

+ (NSDictionary<NSString *, id> *)idleStatusDictionaryForId:(NSString *)recorderId {
	return @{
		@"recorderId": recorderId ?: @"",
		@"state": @"idle",
		@"isRecording": @(NO),
		@"isPaused": @(NO),
		@"duration": @(0.0),
		@"metering": @(-160.0),
		@"peakMetering": @(-160.0),
		@"normalizedLevel": @(0.0),
		@"uri": @"",
		@"stopReason": @"",
		@"errorCode": @"",
		@"errorMessage": @"",
	};
}

- (instancetype)initWithRecorderId:(NSString *)recorderId
					sessionManager:(RNAudioSessionManager *)sessionManager
					statusCallback:(RNAudioRecorderStatusCallback)statusCallback {
	if (self = [super init]) {
		_recorderId = [recorderId copy];
		_sessionManager = sessionManager;
		_statusCallback = [statusCallback copy];
		_format = @"m4a";
		_sampleRate = 24000.0;
		_channels = 1;
		_bitRate = 64000;
		_meteringEnabled = YES;
		_meteringIntervalMs = 80.0;
		_maxDuration = 0.0;
		_state = @"idle";
		_metering = -160.0;
		_peakMetering = -160.0;
		_normalizedLevel = 0.0;
		_stopReason = @"";
		_errorCode = @"";
		_errorMessage = @"";
	}
	return self;
}

- (void)dealloc {
	[self releaseRecorder];
}

- (NSString *)recorderId {
	return _recorderId;
}

- (BOOL)isActive {
	return _isRecording || _isPaused;
}

- (NSString * _Nullable)activeOutputPath {
	return self.isActive ? _outputPath : nil;
}

- (NSString *)sessionOwnerKey {
	return [NSString stringWithFormat:@"recorder:%@", _recorderId];
}

- (NSDictionary<NSString *, id> *)startWithOptions:(NSDictionary *)options error:(NSError **)error {
	if (_released) {
		if (error) {
			*error = RNAudioMakeError(@"ECANCELLED", @"AudioRecorder has been released");
		}
		return nil;
	}
	if (_isRecording || _isPaused) {
		if (error) {
			*error = RNAudioMakeError(@"EBUSY", @"Recorder is already active");
		}
		return nil;
	}

	[self stopMeteringTimer];
	if (_recorder) {
		_recorder.delegate = nil;
		[_recorder stop];
		_recorder = nil;
	}

	NSString *rawFormat = RNAudioOptionString(options, @"format");
	NSString *nextFormat = [rawFormat isEqualToString:@"wav"] ? @"wav" : @"m4a";
	double defaultSampleRate = [nextFormat isEqualToString:@"wav"] ? 16000.0 : 24000.0;
	double nextSampleRate = fmax(8000.0, fmin(48000.0, RNAudioOptionDouble(options, @"sampleRate", defaultSampleRate)));
	NSInteger nextChannels = RNAudioOptionInteger(options, @"channels", 1) == 2 ? 2 : 1;
	NSInteger nextBitRate = MAX(16000, MIN(320000, RNAudioOptionInteger(options, @"bitRate", 64000)));
	BOOL nextMeteringEnabled = RNAudioOptionBool(options, @"meteringEnabled", YES);
	double nextMeteringIntervalMs = fmax(30.0, fmin(1000.0, RNAudioOptionDouble(options, @"meteringIntervalMs", 80.0)));
	double nextMaxDuration = fmax(0.0, RNAudioOptionDouble(options, @"maxDuration", 0.0));

	NSString *rawOutputPath = RNAudioOptionString(options, @"outputPath");
	NSString *nextOutputPath = nil;
	BOOL nextIsTempOutput = NO;
	if (rawOutputPath != nil) {
		NSError *pathErr = nil;
		nextOutputPath = RNAudioNormalizeOutputFilePath(rawOutputPath, &pathErr);
		if (!nextOutputPath) {
			if (error) {
				*error = pathErr ?: RNAudioMakeError(@"EINVAL", @"Invalid recording outputPath");
			}
			return nil;
		}
		NSString *parent = [nextOutputPath stringByDeletingLastPathComponent];
		if (parent.length > 0) {
			NSError *dirErr = nil;
			[[NSFileManager defaultManager] createDirectoryAtPath:parent
									  withIntermediateDirectories:YES
													   attributes:nil
															error:&dirErr];
			if (dirErr) {
				if (error) {
					*error = RNAudioMakeError(@"EIO", dirErr.localizedDescription ?: @"Failed to create output directory");
				}
				return nil;
			}
		}
	} else {
		nextOutputPath = RNAudioCreateTempRecordingPath(nextFormat);
		nextIsTempOutput = YES;
	}

	NSError *sessionError = nil;
	if (![_sessionManager activateOwner:[self sessionOwnerKey]
								   role:RNAudioOwnerRoleRecord
							focusPolicy:@"exclusive"
								  error:&sessionError]) {
		if (error) {
			*error = sessionError ?: RNAudioMakeError(@"ESESSION", @"Failed to activate recording audio session");
		}
		return nil;
	}

	NSDictionary<NSString *, id> *settings;
	if ([nextFormat isEqualToString:@"wav"]) {
		settings = @{
			AVFormatIDKey: @(kAudioFormatLinearPCM),
			AVSampleRateKey: @(nextSampleRate),
			AVNumberOfChannelsKey: @(nextChannels),
			AVLinearPCMBitDepthKey: @(16),
			AVLinearPCMIsBigEndianKey: @(NO),
			AVLinearPCMIsFloatKey: @(NO),
			AVEncoderAudioQualityKey: @(AVAudioQualityHigh),
		};
	} else {
		settings = @{
			AVFormatIDKey: @(kAudioFormatMPEG4AAC),
			AVSampleRateKey: @(nextSampleRate),
			AVNumberOfChannelsKey: @(nextChannels),
			AVEncoderBitRateKey: @(nextBitRate),
			AVEncoderAudioQualityKey: @(AVAudioQualityHigh),
		};
	}

	BOOL existedBefore = [[NSFileManager defaultManager] fileExistsAtPath:nextOutputPath];
	NSURL *fileURL = [NSURL fileURLWithPath:nextOutputPath];
	NSError *recorderError = nil;
	AVAudioRecorder *recorder = [[AVAudioRecorder alloc] initWithURL:fileURL settings:settings error:&recorderError];
	BOOL startFailed = (!recorder || recorderError != nil);
	if (!startFailed) {
		recorder.delegate = self;
		recorder.meteringEnabled = nextMeteringEnabled;
		if (![recorder prepareToRecord] || ![recorder record]) {
			recorder.delegate = nil;
			[recorder stop];
			startFailed = YES;
		}
	}
	if (startFailed) {
		[_sessionManager deactivateOwner:[self sessionOwnerKey]];
		if (!existedBefore || nextIsTempOutput) {
			[[NSFileManager defaultManager] removeItemAtPath:nextOutputPath error:nil];
		}
		NSString *errCode = recorderError ? RNAudioErrorCodeFromNSError(recorderError) : @"EFAILED";
		NSString *errMessage = recorderError.localizedDescription ?: @"Failed to start audio recording";
		_outputPath = nil;
		_isTempOutput = NO;
		_lastResult = nil;
		_duration = 0.0;
		_metering = -160.0;
		_peakMetering = -160.0;
		_normalizedLevel = 0.0;
		_stopReason = @"";
		_state = @"error";
		_isRecording = NO;
		_isPaused = NO;
		_errorCode = errCode;
		_errorMessage = errMessage;
		[self emitStatus];
		if (error) {
			*error = RNAudioMakeError(errCode, errMessage);
		}
		return nil;
	}

	_format = nextFormat;
	_sampleRate = nextSampleRate;
	_channels = nextChannels;
	_bitRate = nextBitRate;
	_meteringEnabled = nextMeteringEnabled;
	_meteringIntervalMs = nextMeteringIntervalMs;
	_maxDuration = nextMaxDuration;
	_outputPath = nextOutputPath;
	_isTempOutput = nextIsTempOutput;
	_recorder = recorder;
	_lastResult = nil;

	_state = @"recording";
	_isRecording = YES;
	_isPaused = NO;
	_duration = 0.0;
	_metering = -160.0;
	_peakMetering = -160.0;
	_normalizedLevel = 0.0;
	_stopReason = @"";
	_errorCode = @"";
	_errorMessage = @"";
	[self startMeteringTimer];
	[self emitStatus];

	return @{ @"uri": fileURL.absoluteString ?: @"" };
}

- (BOOL)pauseWithError:(NSError **)error {
	if (_released || !_recorder || !_isRecording) {
		if (error) {
			*error = RNAudioMakeError(@"EINVAL", @"Recorder is not currently recording");
		}
		return NO;
	}
	_duration = fmax(_duration, _recorder.currentTime);
	[_recorder pause];
	[self stopMeteringTimer];
	_isRecording = NO;
	_isPaused = YES;
	_state = @"paused";
	_metering = -160.0;
	_peakMetering = -160.0;
	_normalizedLevel = 0.0;
	[self emitStatus];
	return YES;
}

- (BOOL)resumeWithError:(NSError **)error {
	if (_released || !_recorder || !_isPaused) {
		if (error) {
			*error = RNAudioMakeError(@"EINVAL", @"Recorder is not paused");
		}
		return NO;
	}
	NSError *sessionError = nil;
	if (![_sessionManager activateOwner:[self sessionOwnerKey]
								   role:RNAudioOwnerRoleRecord
							focusPolicy:@"exclusive"
								  error:&sessionError]) {
		if (error) {
			*error = sessionError ?: RNAudioMakeError(@"ESESSION", @"Failed to reactivate recording audio session");
		}
		return NO;
	}
	BOOL resumed = [_recorder record];
	if (!resumed) {
		if (error) {
			*error = RNAudioMakeError(@"EFAILED", @"Failed to resume recording");
		}
		return NO;
	}
	_isRecording = YES;
	_isPaused = NO;
	_state = @"recording";
	[self startMeteringTimer];
	[self emitStatus];
	return YES;
}

- (NSDictionary<NSString *, id> *)stopWithReason:(NSString *)stopReason error:(NSError **)error {
	if (_released) {
		if (error) {
			*error = RNAudioMakeError(@"ECANCELLED", @"AudioRecorder has been released");
		}
		return nil;
	}
	if (!_recorder) {
		if ([_state isEqualToString:@"stopped"] && _lastResult != nil) {
			// Idempotent stop after auto-stop (e.g. maxDuration / interrupted): preserve original result and stopReason
			return _lastResult;
		}
		if (error) {
			*error = RNAudioMakeError(@"EINVAL", @"Recorder has no active recording");
		}
		return nil;
	}

	[self stopMeteringTimer];
	if (_recorder.isRecording || _isPaused) {
		_duration = fmax(_duration, _recorder.currentTime);
	}
	_recorder.delegate = nil;
	[_recorder stop];
	_recorder = nil;

	BOOL interrupted = [stopReason isEqualToString:@"interrupted"];
	if (interrupted) {
		[_sessionManager removeInterruptedOwner:[self sessionOwnerKey]];
	} else {
		[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	}

	unsigned long long fileSize = 0;
	BOOL fileExists = NO;
	if (_outputPath.length > 0) {
		fileExists = [[NSFileManager defaultManager] fileExistsAtPath:_outputPath];
		if (fileExists) {
			NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:_outputPath error:nil];
			fileSize = [attrs fileSize];
		}
	}

	if (!fileExists || fileSize == 0) {
		if (_outputPath.length > 0 && _isTempOutput) {
			[[NSFileManager defaultManager] removeItemAtPath:_outputPath error:nil];
		}
		_outputPath = nil;
		_lastResult = nil;
		_isRecording = NO;
		_isPaused = NO;
		_duration = 0.0;
		_metering = -160.0;
		_peakMetering = -160.0;
		_normalizedLevel = 0.0;
		_stopReason = @"";
		_errorCode = @"EIO";
		_errorMessage = @"Recording was too short to capture valid audio data";
		_state = @"error";
		[self emitStatus];
		if (error) {
			*error = RNAudioMakeError(@"EIO", _errorMessage);
		}
		return nil;
	}

	_isRecording = NO;
	_isPaused = NO;
	_state = @"stopped";
	_metering = -160.0;
	_peakMetering = -160.0;
	_normalizedLevel = 0.0;
	_stopReason = stopReason.length > 0 ? stopReason : @"user";
	_errorCode = @"";
	_errorMessage = @"";

	NSURL *fileURL = [NSURL fileURLWithPath:_outputPath];
	_lastResult = @{
		@"uri": fileURL.absoluteString ?: @"",
		@"duration": @(_duration),
		@"fileSize": @((double)fileSize),
		@"format": _format ?: @"m4a",
		@"sampleRate": @(_sampleRate),
		@"channels": @(_channels),
		@"stopReason": _stopReason ?: @"user",
	};

	[self emitStatus];
	return _lastResult;
}

- (void)cancel {
	BOOL wasActive = (_recorder != nil) || _isRecording || _isPaused;
	[self stopMeteringTimer];
	if (_recorder) {
		_recorder.delegate = nil;
		[_recorder stop];
		_recorder = nil;
	}
	if (wasActive && _outputPath.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:_outputPath error:nil];
	}
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	_outputPath = nil;
	_isTempOutput = NO;
	_lastResult = nil;
	_isRecording = NO;
	_isPaused = NO;
	_duration = 0.0;
	_metering = -160.0;
	_peakMetering = -160.0;
	_normalizedLevel = 0.0;
	_stopReason = @"";
	_errorCode = @"";
	_errorMessage = @"";
	_state = @"idle";
	[self emitStatus];
}

- (void)handleInterruptionBegan {
	if (_released || !_recorder || (!_isRecording && !_isPaused)) {
		return;
	}
	[self stopWithReason:@"interrupted" error:nil];
}

#pragma mark - Metering Timer

- (void)startMeteringTimer {
	[self stopMeteringTimer];
	uint64_t intervalNs = (uint64_t)(_meteringIntervalMs * NSEC_PER_MSEC);
	dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
	dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, intervalNs), intervalNs, NSEC_PER_MSEC * 5);
	__weak RNAudioRecorderInstance *weakSelf = self;
	dispatch_source_set_event_handler(timer, ^{
		__strong RNAudioRecorderInstance *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_released || !strongSelf->_isRecording || !strongSelf->_recorder) {
			return;
		}
		strongSelf->_duration = fmax(strongSelf->_duration, strongSelf->_recorder.currentTime);
		if (strongSelf->_meteringEnabled) {
			[strongSelf->_recorder updateMeters];
			float avg = [strongSelf->_recorder averagePowerForChannel:0];
			float peak = [strongSelf->_recorder peakPowerForChannel:0];
			if (strongSelf->_channels == 2) {
				float avg1 = [strongSelf->_recorder averagePowerForChannel:1];
				float peak1 = [strongSelf->_recorder peakPowerForChannel:1];
				if (isfinite(avg1)) {
					avg = isfinite(avg) ? fmaxf(avg, avg1) : avg1;
				}
				if (isfinite(peak1)) {
					peak = isfinite(peak) ? fmaxf(peak, peak1) : peak1;
				}
			}
			strongSelf->_metering = isfinite(avg) ? avg : -160.0;
			strongSelf->_peakMetering = isfinite(peak) ? peak : -160.0;
			strongSelf->_normalizedLevel = RNAudioNormalizeDecibels(avg);
		}
		if (strongSelf->_maxDuration > 0.0 && strongSelf->_duration >= strongSelf->_maxDuration) {
			[strongSelf stopWithReason:@"maxDuration" error:nil];
			return;
		}
		[strongSelf emitStatus];
	});
	_meteringTimer = timer;
	dispatch_resume(timer);
}

- (void)stopMeteringTimer {
	if (_meteringTimer) {
		dispatch_source_cancel(_meteringTimer);
		_meteringTimer = nil;
	}
}

- (void)failActiveRecordingWithCode:(NSString *)code message:(NSString *)message {
	[self stopMeteringTimer];
	if (_recorder) {
		_recorder.delegate = nil;
		[_recorder stop];
		_recorder = nil;
	}
	if (_isTempOutput && _outputPath.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:_outputPath error:nil];
	}
	_outputPath = nil;
	_isTempOutput = NO;
	_lastResult = nil;
	_duration = 0.0;
	_stopReason = @"";
	_isRecording = NO;
	_isPaused = NO;
	_state = @"error";
	_metering = -160.0;
	_peakMetering = -160.0;
	_normalizedLevel = 0.0;
	_errorCode = code ?: @"EFAILED";
	_errorMessage = message ?: @"Audio recording error";
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	[self emitStatus];
}

#pragma mark - AVAudioRecorderDelegate

- (void)audioRecorderDidFinishRecording:(AVAudioRecorder *)recorder successfully:(BOOL)flag {
	dispatch_async(dispatch_get_main_queue(), ^{
		if (self->_released || recorder != self->_recorder) {
			return;
		}
		if (flag) {
			[self stopWithReason:@"interrupted" error:nil];
		} else {
			[self failActiveRecordingWithCode:@"EIO" message:@"Audio recording stopped unexpectedly"];
		}
	});
}

- (void)audioRecorderEncodeErrorDidOccur:(AVAudioRecorder *)recorder error:(NSError *)error {
	dispatch_async(dispatch_get_main_queue(), ^{
		if (self->_released || recorder != self->_recorder) {
			return;
		}
		[self failActiveRecordingWithCode:@"EDECODER"
								  message:error.localizedDescription ?: @"Audio encoding error"];
	});
}

#pragma mark - Status & Release

- (NSDictionary<NSString *, id> *)statusDictionary {
	NSURL *fileURL = _outputPath.length > 0 ? [NSURL fileURLWithPath:_outputPath] : nil;
	return @{
		@"recorderId": _recorderId ?: @"",
		@"state": _state ?: @"idle",
		@"isRecording": @(_isRecording),
		@"isPaused": @(_isPaused),
		@"duration": @(_duration),
		@"metering": @(_metering),
		@"peakMetering": @(_peakMetering),
		@"normalizedLevel": @(_normalizedLevel),
		@"uri": fileURL.absoluteString ?: @"",
		@"stopReason": _stopReason ?: @"",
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

- (void)releaseRecorder {
	if (_released) {
		return;
	}
	_released = YES;
	BOOL wasActive = (_recorder != nil) || _isRecording || _isPaused;
	[self stopMeteringTimer];
	if (_recorder) {
		_recorder.delegate = nil;
		[_recorder stop];
		_recorder = nil;
	}
	if (wasActive && _isTempOutput && _outputPath.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:_outputPath error:nil];
	}
	[_sessionManager deactivateOwner:[self sessionOwnerKey]];
	_statusCallback = nil;
}

@end
