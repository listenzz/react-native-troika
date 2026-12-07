#import "RNMediaPickerFileHelper.h"

#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

NSString *const RNMediaPickerErrorDomain = @"com.sdcx.mediapicker";
NSString *const RNMediaPickerErrorCodeKey = @"RNMediaPickerErrorCode";

static NSString *const kRNMediaPickerCacheDirName = @"sdcx-media-picker";
static const NSTimeInterval kRNMediaPickerCacheTTLSeconds = 24 * 60 * 60;
static const NSUInteger kRNMediaPickerMaxRetainedSessions = 10;
static const NSUInteger kRNMediaPickerMaxFilenameLength = 180;

NSError *RNMediaPickerMakeError(NSString *code, NSString *message) {
	return [NSError errorWithDomain:RNMediaPickerErrorDomain
							   code:1
						   userInfo:@{
							   RNMediaPickerErrorCodeKey: code ?: @"EFAILED",
							   NSLocalizedDescriptionKey: message ?: @"Media picker operation failed.",
						   }];
}

NSString *RNMediaPickerErrorCodeFromError(NSError * _Nullable error) {
	if (error == nil) {
		return @"EFAILED";
	}
	NSString *explicitCode = error.userInfo[RNMediaPickerErrorCodeKey];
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

BOOL RNMediaPickerHasInfoPlistKey(NSString *key) {
	id value = [[NSBundle mainBundle] objectForInfoDictionaryKey:key];
	return [value isKindOfClass:[NSString class]] && [(NSString *)value length] > 0;
}

NSString *RNMediaPickerStringFromObject(id _Nullable value) {
	if ([value isKindOfClass:[NSString class]]) {
		return (NSString *)value;
	}
	return @"";
}

double RNMediaPickerDoubleFromObject(id _Nullable value, double fallback) {
	if ([value isKindOfClass:[NSNumber class]]) {
		double v = [(NSNumber *)value doubleValue];
		return isfinite(v) ? v : fallback;
	}
	return fallback;
}

NSInteger RNMediaPickerIntegerFromObject(id _Nullable value, NSInteger fallback) {
	if ([value isKindOfClass:[NSNumber class]]) {
		return [(NSNumber *)value integerValue];
	}
	return fallback;
}

BOOL RNMediaPickerBoolFromObject(id _Nullable value, BOOL fallback) {
	if ([value isKindOfClass:[NSNumber class]]) {
		return [(NSNumber *)value boolValue];
	}
	return fallback;
}

static NSString *RNMediaPickerCacheRootPath(void) {
	return [NSTemporaryDirectory() stringByAppendingPathComponent:kRNMediaPickerCacheDirName];
}

NSString *RNMediaPickerCreateSessionId(void) {
	long long nowSeconds = (long long)llround([[NSDate date] timeIntervalSince1970]);
	NSString *shortUUID = [[[NSUUID UUID] UUIDString] substringToIndex:8].lowercaseString;
	return [NSString stringWithFormat:@"%lld_%@", nowSeconds, shortUUID];
}

NSString * _Nullable RNMediaPickerEnsureSessionDir(NSString *sessionId, NSError **error) {
	RNMediaPickerSweepStaleCacheDirsExcluding(sessionId);
	NSString *sessionDir = [RNMediaPickerCacheRootPath() stringByAppendingPathComponent:sessionId];
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if ([fm fileExistsAtPath:sessionDir isDirectory:&isDir] && isDir) {
		return sessionDir;
	}
	if (![fm createDirectoryAtPath:sessionDir withIntermediateDirectories:YES attributes:nil error:error]) {
		return nil;
	}
	return sessionDir;
}

void RNMediaPickerRemoveSessionDir(NSString *sessionId) {
	if (sessionId.length == 0) {
		return;
	}
	NSString *sessionDir = [RNMediaPickerCacheRootPath() stringByAppendingPathComponent:sessionId];
	[[NSFileManager defaultManager] removeItemAtPath:sessionDir error:nil];
}

void RNMediaPickerSweepStaleCacheDirsExcluding(NSString * _Nullable activeSessionId) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSString *root = RNMediaPickerCacheRootPath();
	NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:root error:nil];
	if (entries.count == 0) {
		return;
	}

	long long nowSeconds = (long long)llround([[NSDate date] timeIntervalSince1970]);
	NSMutableArray<NSDictionary *> *validSessions = [NSMutableArray array];

	for (NSString *entry in entries) {
		if (activeSessionId.length > 0 && [entry isEqualToString:activeSessionId]) {
			continue;
		}
		NSString *fullPath = [root stringByAppendingPathComponent:entry];
		NSRange sep = [entry rangeOfString:@"_"];
		if (sep.location == NSNotFound || sep.location == 0) {
			[fm removeItemAtPath:fullPath error:nil];
			continue;
		}
		long long ts = [[entry substringToIndex:sep.location] longLongValue];
		if (ts <= 0 || (nowSeconds - ts) > (long long)kRNMediaPickerCacheTTLSeconds) {
			[fm removeItemAtPath:fullPath error:nil];
		} else {
			[validSessions addObject:@{ @"ts": @(ts), @"path": fullPath }];
		}
	}

	if (validSessions.count > kRNMediaPickerMaxRetainedSessions) {
		[validSessions sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
			return [b[@"ts"] compare:a[@"ts"]];
		}];
		for (NSUInteger i = kRNMediaPickerMaxRetainedSessions; i < validSessions.count; i++) {
			[fm removeItemAtPath:validSessions[i][@"path"] error:nil];
		}
	}
}

static BOOL RNMediaPickerRemoveItemIgnoringNotFound(NSFileManager *fm, NSString *path, NSError **error) {
	NSError *rmErr = nil;
	if ([fm removeItemAtPath:path error:&rmErr]) {
		return YES;
	}
	if ([rmErr.domain isEqualToString:NSCocoaErrorDomain] &&
		(rmErr.code == NSFileNoSuchFileError || rmErr.code == NSFileReadNoSuchFileError)) {
		return YES;
	}
	if (error != NULL) {
		*error = rmErr;
	}
	return NO;
}

BOOL RNMediaPickerClearCacheExcluding(NSString * _Nullable activeSessionId, NSError **error) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSString *root = RNMediaPickerCacheRootPath();
	if (![fm fileExistsAtPath:root]) {
		return YES;
	}
	if (activeSessionId.length == 0) {
		return RNMediaPickerRemoveItemIgnoringNotFound(fm, root, error);
	}
	NSError *listErr = nil;
	NSArray<NSString *> *entries = [fm contentsOfDirectoryAtPath:root error:&listErr];
	if (entries == nil) {
		if ([listErr.domain isEqualToString:NSCocoaErrorDomain] &&
			(listErr.code == NSFileNoSuchFileError || listErr.code == NSFileReadNoSuchFileError)) {
			return YES;
		}
		if (error != NULL) {
			*error = listErr;
		}
		return NO;
	}
	for (NSString *entry in entries) {
		if ([entry isEqualToString:activeSessionId]) {
			continue;
		}
		NSString *fullPath = [root stringByAppendingPathComponent:entry];
		if (!RNMediaPickerRemoveItemIgnoringNotFound(fm, fullPath, error)) {
			return NO;
		}
	}
	return YES;
}

static NSString * _Nullable RNMediaPickerExtractURIScheme(NSString *rawPath) {
	NSRange colon = [rawPath rangeOfString:@":"];
	if (colon.location == NSNotFound || colon.location == 0) {
		return nil;
	}
	NSString *prefix = [rawPath substringToIndex:colon.location];
	unichar first = [prefix characterAtIndex:0];
	if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
		return nil;
	}
	for (NSUInteger i = 1; i < prefix.length; i++) {
		unichar c = [prefix characterAtIndex:i];
		BOOL valid = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
					 (c >= '0' && c <= '9') || c == '+' || c == '-' || c == '.';
		if (!valid) {
			return nil;
		}
	}
	return prefix.lowercaseString;
}

NSURL * _Nullable RNMediaPickerResolveExistingFileURL(NSString *rawPath, NSError **error) {
	if (![rawPath isKindOfClass:[NSString class]] || rawPath.length == 0) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EINVAL", @"File path must be a non-empty string.");
		}
		return nil;
	}

	NSString *scheme = RNMediaPickerExtractURIScheme(rawPath);
	if (scheme != nil && ![scheme isEqualToString:@"file"]) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(
				@"EINVAL",
				[NSString stringWithFormat:@"Unsupported URI scheme \"%@:\" on iOS.", scheme]
			);
		}
		return nil;
	}

	NSURL *fileURL = nil;
	if ([scheme isEqualToString:@"file"]) {
		NSURL *parsed = [NSURL URLWithString:rawPath];
		if (parsed != nil && parsed.isFileURL) {
			fileURL = parsed;
		} else {
			NSString *encoded = [rawPath stringByAddingPercentEncodingWithAllowedCharacters:
								 [NSCharacterSet URLFragmentAllowedCharacterSet]];
			if (encoded != nil) {
				parsed = [NSURL URLWithString:encoded];
				if (parsed != nil && parsed.isFileURL) {
					fileURL = parsed;
				}
			}
			if (fileURL == nil && [rawPath.lowercaseString hasPrefix:@"file://"]) {
				NSString *stripped = [rawPath substringFromIndex:7];
				NSString *decoded = [stripped stringByRemovingPercentEncoding] ?: stripped;
				fileURL = [NSURL fileURLWithPath:decoded];
			}
		}
	} else {
		fileURL = [NSURL fileURLWithPath:rawPath];
	}

	if (fileURL == nil || !fileURL.isFileURL || fileURL.path.length == 0) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid file path: %@", rawPath]);
		}
		return nil;
	}

	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDirectory = NO;
	if (![fm fileExistsAtPath:fileURL.path isDirectory:&isDirectory]) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"ENOENT", [NSString stringWithFormat:@"File does not exist: %@", fileURL.path]);
		}
		return nil;
	}
	if (isDirectory) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EINVAL", [NSString stringWithFormat:@"Path is a directory: %@", fileURL.path]);
		}
		return nil;
	}
	if (![fm isReadableFileAtPath:fileURL.path]) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"ENOENT", [NSString stringWithFormat:@"File is not readable: %@", fileURL.path]);
		}
		return nil;
	}
	return fileURL;
}

NSString *RNMediaPickerSanitizeFilename(NSString * _Nullable rawName, NSString *fallbackName) {
	NSString *candidate = [rawName isKindOfClass:[NSString class]] ? rawName : @"";
	candidate = [candidate stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (candidate.length == 0) {
		candidate = fallbackName;
	}
	candidate = candidate.lastPathComponent;
	NSMutableCharacterSet *invalid = [NSMutableCharacterSet characterSetWithCharactersInString:@"/\\:*?\"<>|"];
	[invalid formUnionWithCharacterSet:[NSCharacterSet controlCharacterSet]];
	NSArray<NSString *> *parts = [candidate componentsSeparatedByCharactersInSet:invalid];
	NSString *cleaned = [parts componentsJoinedByString:@"_"];
	cleaned = [cleaned stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (cleaned.length == 0 || [cleaned isEqualToString:@"."] || [cleaned isEqualToString:@".."]) {
		cleaned = fallbackName;
	}
	if (cleaned.length > kRNMediaPickerMaxFilenameLength) {
		NSString *ext = cleaned.pathExtension;
		NSString *stem = cleaned.stringByDeletingPathExtension;
		NSUInteger maxStem = ext.length > 0
			? MAX((NSUInteger)1, kRNMediaPickerMaxFilenameLength - ext.length - 1)
			: kRNMediaPickerMaxFilenameLength;
		if (stem.length > maxStem) {
			stem = [stem substringToIndex:maxStem];
		}
		cleaned = ext.length > 0 ? [NSString stringWithFormat:@"%@.%@", stem, ext] : stem;
	}
	return cleaned;
}

NSString *RNMediaPickerDeduplicateFilename(NSString *filename, NSMutableSet<NSString *> * _Nullable usedNames) {
	if (usedNames == nil) {
		return filename;
	}
	NSString *candidate = filename;
	NSString *stem = filename.stringByDeletingPathExtension;
	NSString *ext = filename.pathExtension;
	NSUInteger suffix = 2;
	while ([usedNames containsObject:candidate.lowercaseString]) {
		if (ext.length > 0) {
			candidate = [NSString stringWithFormat:@"%@_%lu.%@", stem, (unsigned long)suffix, ext];
		} else {
			candidate = [NSString stringWithFormat:@"%@_%lu", stem, (unsigned long)suffix];
		}
		suffix += 1;
	}
	[usedNames addObject:candidate.lowercaseString];
	return candidate;
}

NSString *RNMediaPickerReserveUniqueFilename(
	NSString * _Nullable preferredName,
	NSString *fallbackName,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock
) {
	NSString *safeName = RNMediaPickerSanitizeFilename(preferredName, fallbackName);
	if (usedNames == nil) {
		return safeName;
	}
	[nameLock lock];
	NSString *uniqueName = RNMediaPickerDeduplicateFilename(safeName, usedNames);
	[nameLock unlock];
	return uniqueName;
}

NSURL * _Nullable RNMediaPickerCopyFileIntoSession(
	NSURL *sourceURL,
	NSString *sessionDir,
	NSString *preferredName,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
) {
	NSString *uniqueName = RNMediaPickerReserveUniqueFilename(
		preferredName,
		sourceURL.lastPathComponent ?: @"media",
		usedNames,
		nameLock
	);
	NSURL *destURL = [NSURL fileURLWithPath:[sessionDir stringByAppendingPathComponent:uniqueName]];

	NSFileManager *fm = [NSFileManager defaultManager];
	if ([fm fileExistsAtPath:destURL.path]) {
		[fm removeItemAtURL:destURL error:nil];
	}
	if (![fm copyItemAtURL:sourceURL toURL:destURL error:error]) {
		return nil;
	}
	return destURL;
}

unsigned long long RNMediaPickerFileSizeAtURL(NSURL *fileURL) {
	NSNumber *sizeNumber = nil;
	if ([fileURL getResourceValue:&sizeNumber forKey:NSURLFileSizeKey error:nil] && sizeNumber != nil) {
		return sizeNumber.unsignedLongLongValue;
	}
	return 0;
}

NSString *RNMediaPickerMimeTypeForURL(NSURL *fileURL, NSString * _Nullable explicitUTI) {
	if (explicitUTI.length > 0) {
		UTType *utType = [UTType typeWithIdentifier:explicitUTI];
		if (utType.preferredMIMEType.length > 0) {
			return utType.preferredMIMEType;
		}
	}
	NSString *ext = fileURL.pathExtension.lowercaseString;
	if (ext.length > 0) {
		UTType *utType = [UTType typeWithFilenameExtension:ext];
		if (utType.preferredMIMEType.length > 0) {
			return utType.preferredMIMEType;
		}
		if ([ext isEqualToString:@"jpg"] || [ext isEqualToString:@"jpeg"]) {
			return @"image/jpeg";
		}
		if ([ext isEqualToString:@"png"]) {
			return @"image/png";
		}
		if ([ext isEqualToString:@"gif"]) {
			return @"image/gif";
		}
		if ([ext isEqualToString:@"webp"]) {
			return @"image/webp";
		}
		if ([ext isEqualToString:@"heic"]) {
			return @"image/heic";
		}
		if ([ext isEqualToString:@"heif"]) {
			return @"image/heif";
		}
		if ([ext isEqualToString:@"avif"]) {
			return @"image/avif";
		}
		if ([ext isEqualToString:@"mp4"] || [ext isEqualToString:@"m4v"]) {
			return @"video/mp4";
		}
		if ([ext isEqualToString:@"mov"]) {
			return @"video/quicktime";
		}
	}
	return @"application/octet-stream";
}

NSString *RNMediaPickerExtensionForUTTypeIdentifier(NSString * _Nullable utiIdentifier, NSString *fallbackExt) {
	if (utiIdentifier.length > 0) {
		UTType *utType = [UTType typeWithIdentifier:utiIdentifier];
		if (utType.preferredFilenameExtension.length > 0) {
			return utType.preferredFilenameExtension.lowercaseString;
		}
	}
	return fallbackExt;
}

BOOL RNMediaPickerIsRecognizedMediaExtension(NSString * _Nullable pathExtension) {
	if (pathExtension.length == 0) {
		return NO;
	}
	NSString *ext = pathExtension.lowercaseString;
	UTType *utType = [UTType typeWithFilenameExtension:ext];
	if (utType != nil &&
		([utType conformsToType:UTTypeImage] ||
		 [utType conformsToType:UTTypeMovie] ||
		 [utType conformsToType:UTTypeVideo])) {
		return YES;
	}
	static NSSet<NSString *> *knownExts = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		knownExts = [NSSet setWithArray:@[
			@"jpg", @"jpeg", @"png", @"gif", @"webp", @"heic", @"heif", @"avif", @"bmp", @"tif", @"tiff", @"dng",
			@"mp4", @"m4v", @"mov", @"3gp", @"mkv", @"webm", @"avi",
		]];
	});
	return [knownExts containsObject:ext];
}

BOOL RNMediaPickerIsHeicUTType(NSString * _Nullable utiIdentifier, NSString * _Nullable pathExtension) {
	if (utiIdentifier.length > 0) {
		NSString *lower = utiIdentifier.lowercaseString;
		if ([lower isEqualToString:@"public.heic"] || [lower isEqualToString:@"public.heif"] ||
			[lower isEqualToString:@"public.heics"]) {
			return YES;
		}
		UTType *utType = [UTType typeWithIdentifier:utiIdentifier];
		UTType *heicType = [UTType typeWithIdentifier:@"public.heic"];
		UTType *heifType = [UTType typeWithIdentifier:@"public.heif"];
		if (utType != nil && ((heicType != nil && [utType conformsToType:heicType]) ||
							  (heifType != nil && [utType conformsToType:heifType]))) {
			return YES;
		}
	}
	NSString *ext = pathExtension.lowercaseString;
	return [ext isEqualToString:@"heic"] || [ext isEqualToString:@"heif"];
}

static BOOL RNMediaPickerIsHeifImageBrand(NSString *lowerBrand) {
	return [lowerBrand hasPrefix:@"heic"] || [lowerBrand hasPrefix:@"heix"] ||
		   [lowerBrand hasPrefix:@"hevc"] || [lowerBrand hasPrefix:@"hevx"] ||
		   [lowerBrand hasPrefix:@"heim"] || [lowerBrand hasPrefix:@"heis"] ||
		   [lowerBrand hasPrefix:@"mif1"] || [lowerBrand hasPrefix:@"msf1"] ||
		   [lowerBrand hasPrefix:@"avif"] || [lowerBrand hasPrefix:@"avis"];
}

BOOL RNMediaPickerDetectMediaURL(
	NSURL *fileURL,
	BOOL * _Nullable outIsVideo,
	NSString * _Nullable * _Nullable outUTType,
	NSString * _Nullable * _Nullable outDefaultExt
) {
	NSString *ext = fileURL.pathExtension.lowercaseString;
	if (ext.length > 0) {
		UTType *utType = [UTType typeWithFilenameExtension:ext];
		if (utType != nil) {
			if ([utType conformsToType:UTTypeMovie] || [utType conformsToType:UTTypeVideo]) {
				if (outIsVideo != NULL) *outIsVideo = YES;
				if (outUTType != NULL) *outUTType = utType.identifier;
				if (outDefaultExt != NULL) *outDefaultExt = ext;
				return YES;
			}
			if ([utType conformsToType:UTTypeImage]) {
				if (outIsVideo != NULL) *outIsVideo = NO;
				if (outUTType != NULL) *outUTType = utType.identifier;
				if (outDefaultExt != NULL) *outDefaultExt = ext;
				return YES;
			}
		}
	}

	NSFileHandle *handle = [NSFileHandle fileHandleForReadingFromURL:fileURL error:nil];
	if (handle == nil) {
		return NO;
	}
	NSData *header = [handle readDataOfLength:16];
	[handle closeFile];
	if (header.length < 4) {
		return NO;
	}
	const uint8_t *b = (const uint8_t *)header.bytes;
	// JPEG
	if (b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) {
		if (outIsVideo != NULL) *outIsVideo = NO;
		if (outUTType != NULL) *outUTType = UTTypeJPEG.identifier;
		if (outDefaultExt != NULL) *outDefaultExt = @"jpg";
		return YES;
	}
	// PNG
	if (b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) {
		if (outIsVideo != NULL) *outIsVideo = NO;
		if (outUTType != NULL) *outUTType = UTTypePNG.identifier;
		if (outDefaultExt != NULL) *outDefaultExt = @"png";
		return YES;
	}
	// GIF
	if (b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') {
		if (outIsVideo != NULL) *outIsVideo = NO;
		if (outUTType != NULL) *outUTType = UTTypeGIF.identifier;
		if (outDefaultExt != NULL) *outDefaultExt = @"gif";
		return YES;
	}
	// WebP (RIFF....WEBP)
	if (header.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' &&
		b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
		if (outIsVideo != NULL) *outIsVideo = NO;
		if (outUTType != NULL) *outUTType = UTTypeWebP.identifier;
		if (outDefaultExt != NULL) *outDefaultExt = @"webp";
		return YES;
	}
	// ISO BMFF / QuickTime ('ftyp' at offset 4)
	if (header.length >= 12 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') {
		NSString *brand = [[NSString alloc] initWithBytes:b + 8 length:4 encoding:NSASCIIStringEncoding];
		NSString *lowerBrand = brand.lowercaseString ?: @"";
		if (RNMediaPickerIsHeifImageBrand(lowerBrand)) {
			BOOL isAvif = [lowerBrand hasPrefix:@"avif"] || [lowerBrand hasPrefix:@"avis"];
			if (outIsVideo != NULL) *outIsVideo = NO;
			if (outUTType != NULL) *outUTType = isAvif ? @"public.avif" : @"public.heic";
			if (outDefaultExt != NULL) *outDefaultExt = isAvif ? @"avif" : @"heic";
			return YES;
		}
		BOOL isQuickTime = [lowerBrand hasPrefix:@"qt"];
		if (outIsVideo != NULL) *outIsVideo = YES;
		if (outUTType != NULL) *outUTType = isQuickTime ? UTTypeQuickTimeMovie.identifier : UTTypeMPEG4Movie.identifier;
		if (outDefaultExt != NULL) *outDefaultExt = isQuickTime ? @"mov" : @"mp4";
		return YES;
	}
	return NO;
}
