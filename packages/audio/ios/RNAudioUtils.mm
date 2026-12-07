#import "RNAudioUtils.h"

#import <AVFoundation/AVFoundation.h>
#include <math.h>

NSString *const RNAudioErrorDomain = @"com.sdcx.audio";
NSString *const RNAudioErrorCodeKey = @"RNAudioErrorCode";

NSError *RNAudioMakeError(NSString *code, NSString *message) {
	return [NSError errorWithDomain:RNAudioErrorDomain
							   code:-1
						   userInfo:@{
							   NSLocalizedDescriptionKey: message ?: @"Audio error",
							   RNAudioErrorCodeKey: code ?: @"EFAILED",
						   }];
}

NSString *RNAudioErrorCodeFromNSError(NSError * _Nullable error) {
	if (!error) {
		return @"EFAILED";
	}
	NSString *explicitCode = error.userInfo[RNAudioErrorCodeKey];
	if ([explicitCode isKindOfClass:[NSString class]] && explicitCode.length > 0) {
		return explicitCode;
	}
	if ([error.domain isEqualToString:NSURLErrorDomain]) {
		switch (error.code) {
			case NSURLErrorFileDoesNotExist:
				return @"ENOENT";
			case NSURLErrorCancelled:
				return @"ECANCELLED";
			case NSURLErrorNoPermissionsToReadFile:
				return @"EPERMISSION";
			default:
				return @"ENETWORK";
		}
	}
	if ([error.domain isEqualToString:NSCocoaErrorDomain]) {
		if (error.code == NSFileReadNoSuchFileError || error.code == NSFileNoSuchFileError) {
			return @"ENOENT";
		}
		if (error.code == NSFileReadNoPermissionError || error.code == NSFileWriteNoPermissionError) {
			return @"EPERMISSION";
		}
		return @"EIO";
	}
	if ([error.domain isEqualToString:AVFoundationErrorDomain]) {
		switch (error.code) {
			case AVErrorFileFormatNotRecognized:
			case AVErrorInvalidSourceMedia:
			case AVErrorDecoderNotFound:
			case AVErrorDecoderTemporarilyUnavailable:
			case AVErrorFailedToParse:
				return @"EDECODER";
			case AVErrorNoDataCaptured:
			case AVErrorSessionNotRunning:
			case AVErrorSessionConfigurationChanged:
				return @"ESESSION";
			case AVErrorServerIncorrectlyConfigured:
			case AVErrorContentIsUnavailable:
				return @"ENETWORK";
			default:
				return @"EFAILED";
		}
	}
	return @"EFAILED";
}

BOOL RNAudioOptionBool(NSDictionary * _Nullable dict, NSString *key, BOOL fallback) {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return fallback;
	}
	id val = dict[key];
	if (val == nil || val == [NSNull null]) {
		return fallback;
	}
	if ([val respondsToSelector:@selector(boolValue)]) {
		return [val boolValue];
	}
	return fallback;
}

double RNAudioOptionDouble(NSDictionary * _Nullable dict, NSString *key, double fallback) {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return fallback;
	}
	id val = dict[key];
	if (val == nil || val == [NSNull null]) {
		return fallback;
	}
	if ([val respondsToSelector:@selector(doubleValue)]) {
		double d = [val doubleValue];
		return isfinite(d) ? d : fallback;
	}
	return fallback;
}

NSInteger RNAudioOptionInteger(NSDictionary * _Nullable dict, NSString *key, NSInteger fallback) {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return fallback;
	}
	id val = dict[key];
	if (val == nil || val == [NSNull null]) {
		return fallback;
	}
	if ([val respondsToSelector:@selector(integerValue)]) {
		return [val integerValue];
	}
	return fallback;
}

NSString * _Nullable RNAudioOptionString(NSDictionary * _Nullable dict, NSString *key) {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return nil;
	}
	id val = dict[key];
	if ([val isKindOfClass:[NSString class]]) {
		return (NSString *)val;
	}
	return nil;
}

NSDictionary<NSString *, NSString *> * _Nullable RNAudioOptionHeaders(NSDictionary * _Nullable dict, NSString *key) {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return nil;
	}
	id raw = dict[key];
	if (![raw isKindOfClass:[NSDictionary class]]) {
		return nil;
	}
	NSMutableDictionary<NSString *, NSString *> *headers = [NSMutableDictionary dictionary];
	for (id k in (NSDictionary *)raw) {
		id v = ((NSDictionary *)raw)[k];
		if ([k isKindOfClass:[NSString class]] && ((NSString *)k).length > 0 && v != nil && v != [NSNull null]) {
			headers[(NSString *)k] = [NSString stringWithFormat:@"%@", v];
		}
	}
	return headers.count > 0 ? headers : nil;
}

BOOL RNAudioHasSchemePrefix(NSString * _Nullable value, NSString *schemePrefix) {
	if (value == nil || value.length < schemePrefix.length) {
		return NO;
	}
	NSRange range = [value rangeOfString:schemePrefix options:(NSCaseInsensitiveSearch | NSAnchoredSearch)];
	return range.location == 0 && range.length == schemePrefix.length;
}

static NSString * _Nullable RNAudioExtractURIScheme(NSString *trimmed) {
	NSRange colonRange = [trimmed rangeOfString:@":"];
	if (colonRange.location == NSNotFound || colonRange.location == 0) {
		return nil;
	}
	NSString *candidate = [trimmed substringToIndex:colonRange.location];
	unichar first = [candidate characterAtIndex:0];
	if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
		return nil;
	}
	for (NSUInteger i = 1; i < candidate.length; i++) {
		unichar c = [candidate characterAtIndex:i];
		BOOL valid = (c >= 'a' && c <= 'z')
			|| (c >= 'A' && c <= 'Z')
			|| (c >= '0' && c <= '9')
			|| c == '+' || c == '.' || c == '-';
		if (!valid) {
			return nil;
		}
	}
	return candidate.lowercaseString;
}

NSString * _Nullable RNAudioNormalizeFilePath(NSString * _Nullable rawPath) {
	if (rawPath == nil) {
		return nil;
	}
	NSString *trimmed = [rawPath stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmed.length == 0) {
		return nil;
	}
	if (RNAudioHasSchemePrefix(trimmed, @"file://")) {
		NSURL *url = [NSURL URLWithString:trimmed];
		if (url != nil && url.isFileURL && url.path.length > 0) {
			return url.path;
		}
		NSString *stripped = [trimmed substringFromIndex:7];
		NSString *decoded = [stripped stringByRemovingPercentEncoding];
		return decoded ?: stripped;
	}
	return trimmed;
}

NSString * _Nullable RNAudioNormalizeOutputFilePath(NSString * _Nullable rawPath, NSError **errorOut) {
	if (rawPath == nil) {
		return nil;
	}
	NSString *trimmed = [rawPath stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmed.length == 0) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"EINVAL", @"Recording outputPath is empty");
		}
		return nil;
	}
	NSString *scheme = RNAudioExtractURIScheme(trimmed);
	if (scheme != nil && ![scheme isEqualToString:@"file"]) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(
				@"EINVAL",
				[NSString stringWithFormat:@"Recording outputPath does not support URI scheme \"%@:\"", scheme]
			);
		}
		return nil;
	}
	NSString *normalized = RNAudioNormalizeFilePath(trimmed);
	if (normalized.length == 0) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"EINVAL", @"Invalid recording outputPath");
		}
		return nil;
	}
	BOOL isDir = NO;
	if ([[NSFileManager defaultManager] fileExistsAtPath:normalized isDirectory:&isDir] && isDir) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"EINVAL", [NSString stringWithFormat:@"Recording outputPath is a directory: %@", normalized]);
		}
		return nil;
	}
	return normalized;
}

static NSURL * _Nullable RNAudioResolveBundleResource(NSString *resourcePath) {
	NSString *clean = resourcePath;
	while ([clean hasPrefix:@"/"]) {
		clean = [clean substringFromIndex:1];
	}
	if (clean.length == 0) {
		return nil;
	}
	NSString *subdir = [clean stringByDeletingLastPathComponent];
	NSString *filename = [clean lastPathComponent];
	NSString *name = [filename stringByDeletingPathExtension];
	NSString *ext = [filename pathExtension];
	NSString *extArg = ext.length > 0 ? ext : nil;
	NSString *subdirArg = subdir.length > 0 ? subdir : nil;

	NSURL *url = [[NSBundle mainBundle] URLForResource:name withExtension:extArg subdirectory:subdirArg];
	if (!url && subdirArg != nil) {
		// Fallback to bundle root if asset was flattened into main bundle
		url = [[NSBundle mainBundle] URLForResource:name withExtension:extArg];
	}
	return url;
}

NSURL * _Nullable RNAudioResolveSourceURL(
	NSString * _Nullable rawUri,
	BOOL isBundledAsset,
	BOOL * _Nullable isLocalOut,
	NSError * _Nullable * _Nullable errorOut
) {
	if (isLocalOut) {
		*isLocalOut = NO;
	}
	if (![rawUri isKindOfClass:[NSString class]]) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"EINVAL", @"Audio source URI is missing");
		}
		return nil;
	}
	NSString *trimmed = [rawUri stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmed.length == 0) {
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"EINVAL", @"Audio source URI is empty");
		}
		return nil;
	}

	if (RNAudioHasSchemePrefix(trimmed, @"http://") || RNAudioHasSchemePrefix(trimmed, @"https://")) {
		NSURL *url = [NSURL URLWithString:trimmed];
		if (!url) {
			NSString *encoded = [trimmed stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet URLFragmentAllowedCharacterSet]];
			url = encoded ? [NSURL URLWithString:encoded] : nil;
		}
		if (!url || !url.host.length) {
			if (errorOut) {
				*errorOut = RNAudioMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid audio URL: %@", trimmed]);
			}
			return nil;
		}
		if (isLocalOut) {
			*isLocalOut = NO;
		}
		return url;
	}

	if (RNAudioHasSchemePrefix(trimmed, @"asset://")) {
		NSString *assetPath = [trimmed substringFromIndex:8];
		while ([assetPath hasPrefix:@"/"]) {
			assetPath = [assetPath substringFromIndex:1];
		}
		if (assetPath.length == 0) {
			if (errorOut) {
				*errorOut = RNAudioMakeError(@"EINVAL", [NSString stringWithFormat:@"Empty asset path: %@", trimmed]);
			}
			return nil;
		}
		NSURL *bundleURL = RNAudioResolveBundleResource(assetPath);
		if (!bundleURL) {
			if (errorOut) {
				*errorOut = RNAudioMakeError(@"ENOENT", [NSString stringWithFormat:@"Bundled audio asset not found: %@", trimmed]);
			}
			return nil;
		}
		if (isLocalOut) {
			*isLocalOut = YES;
		}
		return bundleURL;
	}

	if (RNAudioHasSchemePrefix(trimmed, @"file://") || [trimmed hasPrefix:@"/"]) {
		NSString *path = RNAudioNormalizeFilePath(trimmed);
		if (!path.length) {
			if (errorOut) {
				*errorOut = RNAudioMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid file URI: %@", trimmed]);
			}
			return nil;
		}
		BOOL isDir = NO;
		BOOL exists = [[NSFileManager defaultManager] fileExistsAtPath:path isDirectory:&isDir];
		if (!exists || isDir) {
			if (errorOut) {
				*errorOut = RNAudioMakeError(@"ENOENT", [NSString stringWithFormat:@"Audio file not found: %@", path]);
			}
			return nil;
		}
		if (isLocalOut) {
			*isLocalOut = YES;
		}
		return [NSURL fileURLWithPath:path];
	}

	if (isBundledAsset || RNAudioExtractURIScheme(trimmed) == nil) {
		NSURL *bundleURL = RNAudioResolveBundleResource(trimmed);
		if (bundleURL) {
			if (isLocalOut) {
				*isLocalOut = YES;
			}
			return bundleURL;
		}
		if (errorOut) {
			*errorOut = RNAudioMakeError(@"ENOENT", [NSString stringWithFormat:@"Bundled audio resource not found: %@", trimmed]);
		}
		return nil;
	}

	if (errorOut) {
		*errorOut = RNAudioMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported audio source URI: %@", trimmed]);
	}
	return nil;
}

double RNAudioNormalizeDecibels(float decibels) {
	if (!isfinite(decibels) || decibels <= -60.0f) {
		return 0.0;
	}
	if (decibels >= 0.0f) {
		return 1.0;
	}
	double linear = (decibels + 60.0) / 60.0;
	double shaped = pow(linear, 1.35);
	return fmax(0.0, fmin(1.0, shaped));
}

NSString *RNAudioTempRecordingsDirectory(void) {
	NSArray<NSString *> *paths = NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES);
	NSString *cachesDir = paths.firstObject ?: NSTemporaryDirectory();
	NSString *audioDir = [cachesDir stringByAppendingPathComponent:@"sdcx_audio"];
	[[NSFileManager defaultManager] createDirectoryAtPath:audioDir
							  withIntermediateDirectories:YES
											   attributes:nil
													error:nil];
	return audioDir;
}

NSString *RNAudioCreateTempRecordingPath(NSString *extension) {
	NSString *dir = RNAudioTempRecordingsDirectory();
	long long ms = (long long)([[NSDate date] timeIntervalSince1970] * 1000.0);
	NSString *suffix = [[[NSUUID UUID] UUIDString] substringToIndex:6].lowercaseString;
	NSString *ext = extension.length > 0 ? extension : @"m4a";
	NSString *filename = [NSString stringWithFormat:@"rec_%lld_%@.%@", ms, suffix, ext];
	return [dir stringByAppendingPathComponent:filename];
}
