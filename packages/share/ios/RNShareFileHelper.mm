#import "RNShareFileHelper.h"

#import <QuickLook/QuickLook.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

NSString *const RNShareErrorDomain = @"com.sdcx.share";
NSString *const RNShareErrorCodeKey = @"RNShareErrorCode";

static NSString *const kRNShareStagingDirName = @"sdcx-share-staging";
static const long long kRNShareStagingTTLMs = 24LL * 60LL * 60LL * 1000LL;
static const NSUInteger kRNShareMaxRetainedSessions = 5;
static const NSUInteger kRNShareMaxFilenameLength = 200;

NSError *RNShareMakeError(NSString *code, NSString *message) {
	return [NSError errorWithDomain:RNShareErrorDomain
							   code:1
						   userInfo:@{
							   RNShareErrorCodeKey: code ?: @"EFAILED",
							   NSLocalizedDescriptionKey: message ?: @"Share operation failed",
						   }];
}

NSString *RNShareErrorCodeFromError(NSError * _Nullable error) {
	if (error == nil) {
		return @"EFAILED";
	}
	NSString *explicitCode = error.userInfo[RNShareErrorCodeKey];
	if ([explicitCode isKindOfClass:[NSString class]] && explicitCode.length > 0) {
		return explicitCode;
	}
	if ([error.domain isEqualToString:NSCocoaErrorDomain]) {
		if (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError) {
			return @"ENOENT";
		}
	}
	return @"EFAILED";
}

static NSString * _Nullable RNShareExtractURIScheme(NSString *input) {
	if (input.length == 0 || [input hasPrefix:@"/"]) {
		return nil;
	}
	unichar first = [input characterAtIndex:0];
	BOOL isAlpha = (first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z');
	if (!isAlpha) {
		return nil;
	}
	for (NSUInteger i = 1; i < input.length; i++) {
		unichar c = [input characterAtIndex:i];
		if (c == ':') {
			return [[input substringToIndex:i] lowercaseString];
		}
		BOOL valid = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '+' || c == '-' || c == '.';
		if (!valid) {
			return nil;
		}
	}
	return nil;
}

static NSString *RNShareTruncateSafe(NSString *input, NSUInteger maxLen) {
	if (input.length <= maxLen) {
		return input;
	}
	NSUInteger cut = maxLen;
	if (cut > 0 && CFStringIsSurrogateHighCharacter([input characterAtIndex:cut - 1])) {
		cut -= 1;
	}
	return [input substringToIndex:cut];
}

NSURL * _Nullable RNShareResolveFileURL(NSString *rawPath, NSError **error) {
	if (![rawPath isKindOfClass:[NSString class]]) {
		if (error != NULL) {
			*error = RNShareMakeError(@"EINVAL", @"File path must be a non-empty string.");
		}
		return nil;
	}
	NSString *trimmed = [rawPath stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmed.length == 0) {
		if (error != NULL) {
			*error = RNShareMakeError(@"EINVAL", @"File path must be a non-empty string.");
		}
		return nil;
	}

	NSFileManager *fm = [NSFileManager defaultManager];
	NSURL *fileURL = nil;
	NSString *scheme = RNShareExtractURIScheme(trimmed);

	if (scheme != nil) {
		if ([scheme isEqualToString:@"content"]) {
			if (error != NULL) {
				*error = RNShareMakeError(@"EINVAL", @"content:// URIs are not supported on iOS.");
			}
			return nil;
		}
		if (![scheme isEqualToString:@"file"]) {
			if (error != NULL) {
				*error = RNShareMakeError(
					@"EINVAL",
					[NSString stringWithFormat:@"Unsupported URI scheme \"%@:\" for local file path.", scheme]
				);
			}
			return nil;
		}

		NSURL *parsed = [NSURL URLWithString:trimmed];
		if (parsed != nil && parsed.isFileURL && parsed.path.length > 0 && [fm fileExistsAtPath:parsed.path]) {
			fileURL = parsed;
		} else {
			NSString *stripped = nil;
			if (trimmed.length >= 7 && [[trimmed substringToIndex:7].lowercaseString isEqualToString:@"file://"]) {
				stripped = [trimmed substringFromIndex:7];
			} else if (trimmed.length >= 5) {
				stripped = [trimmed substringFromIndex:5];
			}

			if (stripped.length > 0 && [fm fileExistsAtPath:stripped]) {
				fileURL = [NSURL fileURLWithPath:stripped];
			} else if (stripped.length > 0) {
				NSString *decoded = [stripped stringByRemovingPercentEncoding];
				if (decoded.length > 0 && [fm fileExistsAtPath:decoded]) {
					fileURL = [NSURL fileURLWithPath:decoded];
				} else if (parsed != nil && parsed.isFileURL && parsed.path.length > 0) {
					fileURL = parsed;
				} else {
					fileURL = [NSURL fileURLWithPath:(decoded.length > 0 ? decoded : stripped)];
				}
			}
		}
	} else {
		fileURL = [NSURL fileURLWithPath:rawPath];
	}

	if (fileURL == nil || !fileURL.isFileURL || fileURL.path.length == 0) {
		if (error != NULL) {
			*error = RNShareMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid file path: %@", rawPath]);
		}
		return nil;
	}

	BOOL isDirectory = NO;
	if (![fm fileExistsAtPath:fileURL.path isDirectory:&isDirectory]) {
		if (error != NULL) {
			*error = RNShareMakeError(@"ENOENT", [NSString stringWithFormat:@"File does not exist: %@", fileURL.path]);
		}
		return nil;
	}
	if (isDirectory) {
		if (error != NULL) {
			*error = RNShareMakeError(@"EINVAL", [NSString stringWithFormat:@"Path is a directory: %@", fileURL.path]);
		}
		return nil;
	}
	if (![fm isReadableFileAtPath:fileURL.path]) {
		if (error != NULL) {
			*error = RNShareMakeError(@"ENOENT", [NSString stringWithFormat:@"File is not readable: %@", fileURL.path]);
		}
		return nil;
	}

	return fileURL.URLByStandardizingPath;
}

static NSString *RNShareCleanFilenameSegment(NSString *input) {
	if (input.length == 0) {
		return @"";
	}
	NSMutableCharacterSet *forbidden = [[NSCharacterSet controlCharacterSet] mutableCopy];
	[forbidden addCharactersInString:@"/\\:*?\"<>|"];

	NSMutableString *cleaned = [NSMutableString stringWithCapacity:input.length];
	for (NSUInteger i = 0; i < input.length; i++) {
		unichar c = [input characterAtIndex:i];
		if ([forbidden characterIsMember:c]) {
			[cleaned appendString:@"_"];
		} else {
			[cleaned appendFormat:@"%C", c];
		}
	}

	NSMutableCharacterSet *edgeTrim = [[NSCharacterSet whitespaceAndNewlineCharacterSet] mutableCopy];
	[edgeTrim addCharactersInString:@"."];
	NSString *trimmed = [cleaned stringByTrimmingCharactersInSet:edgeTrim];

	if (trimmed.length > kRNShareMaxFilenameLength) {
		NSString *ext = trimmed.pathExtension;
		if (ext.length > 0 && ext.length < 24) {
			NSUInteger stemLimit = kRNShareMaxFilenameLength - ext.length - 1;
			NSString *stem = RNShareTruncateSafe(trimmed.stringByDeletingPathExtension, stemLimit);
			trimmed = stem.length > 0 ? [stem stringByAppendingPathExtension:ext] : RNShareTruncateSafe(trimmed, kRNShareMaxFilenameLength);
		} else {
			trimmed = RNShareTruncateSafe(trimmed, kRNShareMaxFilenameLength);
		}
	}
	return trimmed;
}

NSString *RNShareSanitizeFilename(NSString * _Nullable rawFilename, NSString *fallbackName) {
	NSString *safeFallback = RNShareCleanFilenameSegment(fallbackName);
	if (safeFallback.length == 0) {
		safeFallback = @"file";
	}
	if (rawFilename.length == 0) {
		return safeFallback;
	}
	NSString *sanitized = RNShareCleanFilenameSegment(rawFilename);
	if (sanitized.length == 0) {
		return safeFallback;
	}
	if (sanitized.pathExtension.length == 0 && safeFallback.pathExtension.length > 0) {
		sanitized = [sanitized stringByAppendingPathExtension:safeFallback.pathExtension];
	}
	return sanitized;
}

static BOOL RNShareIsTextLikeExtension(NSString *ext) {
	static NSSet<NSString *> *textExts = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		textExts = [NSSet setWithArray:@[
			@"log", @"ini", @"cfg", @"conf", @"yaml", @"yml", @"toml",
			@"md", @"markdown", @"jsonl", @"ndjson", @"sh", @"env", @"properties"
		]];
	});
	return ext.length > 0 && [textExts containsObject:ext.lowercaseString];
}

static NSString * _Nullable RNSharePreferredExtensionForMimeType(NSString * _Nullable mimeType) {
	if (mimeType.length == 0) {
		return nil;
	}
	NSString *normalized = [[mimeType componentsSeparatedByString:@";"].firstObject
		stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].lowercaseString;
	if (normalized.length == 0 || [normalized isEqualToString:@"*/*"] || [normalized isEqualToString:@"application/octet-stream"]) {
		return nil;
	}

	static NSDictionary<NSString *, NSString *> *explicitMap = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		explicitMap = @{
			@"text/plain": @"txt",
			@"text/markdown": @"txt",
			@"text/csv": @"csv",
			@"text/html": @"html",
			@"application/json": @"txt",
			@"application/pdf": @"pdf",
			@"image/jpeg": @"jpg",
			@"image/png": @"png",
			@"image/gif": @"gif",
			@"image/webp": @"webp",
			@"image/heic": @"heic",
		};
	});
	NSString *mapped = explicitMap[normalized];
	if (mapped != nil) {
		return mapped;
	}

	UTType *utType = [UTType typeWithMIMEType:normalized];
	if (utType != nil && utType.preferredFilenameExtension.length > 0) {
		return utType.preferredFilenameExtension;
	}
	return nil;
}

static NSString * _Nullable RNSharePreviewBridgedExtension(NSString * _Nullable currentExt, NSString * _Nullable mimeType) {
	NSString *bridgedExt = RNSharePreferredExtensionForMimeType(mimeType);
	if (bridgedExt.length == 0 && RNShareIsTextLikeExtension(currentExt ?: @"")) {
		bridgedExt = @"txt";
	}
	return bridgedExt.length > 0 ? bridgedExt : nil;
}

NSString * _Nullable RNShareUTIFromMimeTypeOrURL(NSString * _Nullable mimeType, NSURL * _Nullable fileURL) {
	if (mimeType.length > 0) {
		NSString *normalized = [[mimeType componentsSeparatedByString:@";"].firstObject
			stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]].lowercaseString;
		if (normalized.length > 0 && ![normalized isEqualToString:@"*/*"]) {
			UTType *utType = [UTType typeWithMIMEType:normalized];
			if (utType != nil) {
				return utType.identifier;
			}
		}
	}
	if (fileURL != nil && fileURL.pathExtension.length > 0) {
		UTType *utType = [UTType typeWithFilenameExtension:fileURL.pathExtension];
		if (utType != nil) {
			return utType.identifier;
		}
	}
	return nil;
}

static NSString *RNShareStagingRootPath(void) {
	return [NSTemporaryDirectory() stringByAppendingPathComponent:kRNShareStagingDirName];
}

static long long RNShareCurrentTimeMillis(void) {
	return (long long)floor([[NSDate date] timeIntervalSince1970] * 1000.0);
}

NSString *RNShareCreateSessionId(void) {
	long long nowMs = RNShareCurrentTimeMillis();
	NSString *shortUuid = [[[NSUUID UUID] UUIDString] substringToIndex:8].lowercaseString;
	return [NSString stringWithFormat:@"%lld_%@", nowMs, shortUuid];
}

void RNShareSweepStaleStagingDirsExcluding(NSString * _Nullable excludeSessionId) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSString *root = RNShareStagingRootPath();
	NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:root error:nil];
	if (entries.count == 0) {
		return;
	}

	long long nowMs = RNShareCurrentTimeMillis();
	NSMutableArray<NSDictionary *> *validSessions = [NSMutableArray array];

	for (NSString *entry in entries) {
		if (excludeSessionId.length > 0 && [entry isEqualToString:excludeSessionId]) {
			continue;
		}
		NSString *fullPath = [root stringByAppendingPathComponent:entry];
		NSRange sep = [entry rangeOfString:@"_"];
		if (sep.location == NSNotFound || sep.location == 0) {
			[fm removeItemAtPath:fullPath error:nil];
			continue;
		}
		long long ts = [[entry substringToIndex:sep.location] longLongValue];
		if (ts > 0 && ts < 1000000000000LL) {
			// Legacy seconds-based staging directory name.
			ts *= 1000LL;
		}
		if (ts <= 0 || (nowMs - ts) > kRNShareStagingTTLMs) {
			[fm removeItemAtPath:fullPath error:nil];
		} else {
			[validSessions addObject:@{ @"ts": @(ts), @"name": entry, @"path": fullPath }];
		}
	}

	if (validSessions.count > kRNShareMaxRetainedSessions) {
		[validSessions sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
			NSComparisonResult cmp = [b[@"ts"] compare:a[@"ts"]];
			if (cmp != NSOrderedSame) {
				return cmp;
			}
			return [b[@"name"] compare:a[@"name"]];
		}];
		for (NSUInteger i = kRNShareMaxRetainedSessions; i < validSessions.count; i++) {
			[fm removeItemAtPath:validSessions[i][@"path"] error:nil];
		}
	}
}

BOOL RNShareClearStagingCacheExcluding(NSString * _Nullable activeSessionId, NSError **error) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSString *root = RNShareStagingRootPath();
	if (![fm fileExistsAtPath:root]) {
		return YES;
	}
	if (activeSessionId.length == 0) {
		return [fm removeItemAtPath:root error:error];
	}

	NSError *listError = nil;
	NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:root error:&listError];
	if (entries == nil) {
		if (error != NULL) {
			*error = listError;
		}
		return NO;
	}

	NSError *firstError = nil;
	for (NSString *entry in entries) {
		if ([entry isEqualToString:activeSessionId]) {
			continue;
		}
		NSString *fullPath = [root stringByAppendingPathComponent:entry];
		NSError *removeErr = nil;
		if (![fm removeItemAtPath:fullPath error:&removeErr] && firstError == nil) {
			firstError = removeErr;
		}
	}

	if (firstError != nil) {
		if (error != NULL) {
			*error = firstError;
		}
		return NO;
	}
	return YES;
}

static NSString *RNShareDeduplicateFilename(NSString *filename, NSMutableSet<NSString *> * _Nullable usedNames) {
	if (usedNames == nil) {
		return filename;
	}
	NSString *candidate = filename;
	NSString *stem = filename.stringByDeletingPathExtension;
	NSString *ext = filename.pathExtension;
	NSUInteger suffix = 2;
	while ([usedNames containsObject:candidate.lowercaseString]) {
		if (ext.length > 0) {
			candidate = [NSString stringWithFormat:@"%@ (%lu).%@", stem, (unsigned long)suffix, ext];
		} else {
			candidate = [NSString stringWithFormat:@"%@ (%lu)", stem, (unsigned long)suffix];
		}
		suffix += 1;
	}
	[usedNames addObject:candidate.lowercaseString];
	return candidate;
}

NSURL * _Nullable RNShareStageFileURL(
	NSURL *sourceURL,
	NSString *targetFilename,
	NSString *sessionId,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSError **error
) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSString *sessionDir = [RNShareStagingRootPath() stringByAppendingPathComponent:sessionId];
	if (![fm createDirectoryAtPath:sessionDir withIntermediateDirectories:YES attributes:nil error:error]) {
		return nil;
	}

	NSString *safeName = RNShareSanitizeFilename(targetFilename, sourceURL.lastPathComponent);
	NSString *uniqueName = RNShareDeduplicateFilename(safeName, usedNames);
	NSURL *destURL = [NSURL fileURLWithPath:[sessionDir stringByAppendingPathComponent:uniqueName]];

	if ([fm fileExistsAtPath:destURL.path]) {
		[fm removeItemAtURL:destURL error:nil];
	}

	// On iOS APFS, copyItemAtURL uses copy-on-write clonefile (O(1) zero extra disk space)
	// while isolating the staged file from later mutations to the source.
	if (![fm copyItemAtURL:sourceURL toURL:destURL error:error]) {
		return nil;
	}
	return destURL;
}

NSURL * _Nullable RNSharePreparePreviewFileURL(
	NSURL *sourceURL,
	NSString * _Nullable mimeType,
	NSString * _Nullable customFilename,
	NSString *sessionId,
	NSError **error
) {
	if (customFilename.length > 0) {
		RNShareSweepStaleStagingDirsExcluding(sessionId);
		NSURL *staged = RNShareStageFileURL(sourceURL, customFilename, sessionId, nil, error);
		if (staged == nil) {
			return nil;
		}
		if ([QLPreviewController canPreviewItem:staged]) {
			return staged;
		}
		NSString *bridgedExt = RNSharePreviewBridgedExtension(staged.pathExtension, mimeType);
		if (bridgedExt.length > 0 && ![staged.pathExtension.lowercaseString isEqualToString:bridgedExt.lowercaseString]) {
			NSString *withExt = [staged.lastPathComponent stringByAppendingPathExtension:bridgedExt];
			NSURL *renamedURL = [[staged URLByDeletingLastPathComponent] URLByAppendingPathComponent:withExt];
			NSFileManager *fm = [NSFileManager defaultManager];
			if ([fm fileExistsAtPath:renamedURL.path]) {
				[fm removeItemAtURL:renamedURL error:nil];
			}
			if (![fm moveItemAtURL:staged toURL:renamedURL error:error]) {
				return nil;
			}
			return renamedURL;
		}
		return staged;
	}

	if ([QLPreviewController canPreviewItem:sourceURL]) {
		return sourceURL;
	}

	NSString *bridgedExt = RNSharePreviewBridgedExtension(sourceURL.pathExtension, mimeType);
	if (bridgedExt.length > 0 && ![sourceURL.pathExtension.lowercaseString isEqualToString:bridgedExt.lowercaseString]) {
		RNShareSweepStaleStagingDirsExcluding(sessionId);
		NSString *bridgedName = [sourceURL.lastPathComponent stringByAppendingPathExtension:bridgedExt];
		return RNShareStageFileURL(sourceURL, bridgedName, sessionId, nil, error);
	}

	return sourceURL;
}

BOOL RNShareCanPreviewFileURL(NSURL *sourceURL, NSString * _Nullable mimeType) {
	if ([QLPreviewController canPreviewItem:sourceURL]) {
		return YES;
	}
	NSString *bridgedExt = RNSharePreviewBridgedExtension(sourceURL.pathExtension, mimeType);
	if (bridgedExt.length == 0) {
		return NO;
	}
	UTType *utType = [UTType typeWithFilenameExtension:bridgedExt];
	if (utType == nil) {
		return NO;
	}
	return [utType conformsToType:UTTypePlainText] ||
		   [utType conformsToType:UTTypePDF] ||
		   [utType conformsToType:UTTypeImage] ||
		   [utType conformsToType:UTTypeAudiovisualContent] ||
		   [utType conformsToType:UTTypeRTF] ||
		   [utType conformsToType:UTTypeRTFD] ||
		   [utType conformsToType:UTTypeHTML] ||
		   [utType conformsToType:UTTypeSpreadsheet] ||
		   [utType conformsToType:UTTypePresentation] ||
		   [utType conformsToType:UTTypeZIP];
}
