#import "RNMediaPickerImageHelper.h"
#import "RNMediaPickerFileHelper.h"

#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSNumber * _Nullable RNMediaPickerParseExifDateMs(NSDictionary * _Nullable props) {
	if (![props isKindOfClass:[NSDictionary class]]) {
		return nil;
	}
	NSDictionary *exif = props[(__bridge NSString *)kCGImagePropertyExifDictionary];
	NSString *dateStr = [exif isKindOfClass:[NSDictionary class]]
		? exif[(__bridge NSString *)kCGImagePropertyExifDateTimeOriginal]
		: nil;
	if (![dateStr isKindOfClass:[NSString class]] || dateStr.length == 0) {
		NSDictionary *tiff = props[(__bridge NSString *)kCGImagePropertyTIFFDictionary];
		dateStr = [tiff isKindOfClass:[NSDictionary class]]
			? tiff[(__bridge NSString *)kCGImagePropertyTIFFDateTime]
			: nil;
	}
	if (![dateStr isKindOfClass:[NSString class]] || dateStr.length == 0) {
		return nil;
	}
	static NSDateFormatter *formatter = nil;
	static dispatch_once_t onceToken;
	static NSLock *formatterLock = nil;
	dispatch_once(&onceToken, ^{
		formatter = [[NSDateFormatter alloc] init];
		formatter.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
		formatter.dateFormat = @"yyyy:MM:dd HH:mm:ss";
		formatterLock = [[NSLock alloc] init];
	});
	[formatterLock lock];
	NSDate *parsed = [formatter dateFromString:dateStr];
	[formatterLock unlock];
	if (parsed == nil) {
		return nil;
	}
	return @(llround(parsed.timeIntervalSince1970 * 1000.0));
}

static BOOL RNMediaPickerCGImageHasAlpha(CGImageRef image) {
	CGImageAlphaInfo info = CGImageGetAlphaInfo(image);
	return info == kCGImageAlphaFirst ||
		   info == kCGImageAlphaLast ||
		   info == kCGImageAlphaPremultipliedFirst ||
		   info == kCGImageAlphaPremultipliedLast ||
		   info == kCGImageAlphaOnly;
}

static void RNMediaPickerComputeTargetDimensions(
	double displayW,
	double displayH,
	NSInteger maxWidth,
	NSInteger maxHeight,
	NSInteger *outW,
	NSInteger *outH,
	BOOL *outNeedsResize
) {
	double scale = 1.0;
	if (maxWidth > 0 && displayW > (double)maxWidth) {
		scale = MIN(scale, (double)maxWidth / displayW);
	}
	if (maxHeight > 0 && displayH > (double)maxHeight) {
		scale = MIN(scale, (double)maxHeight / displayH);
	}
	if (scale < 1.0) {
		NSInteger w = MAX((NSInteger)1, (NSInteger)floor(displayW * scale));
		NSInteger h = MAX((NSInteger)1, (NSInteger)floor(displayH * scale));
		if (maxWidth > 0) {
			w = MIN(w, maxWidth);
		}
		if (maxHeight > 0) {
			h = MIN(h, maxHeight);
		}
		*outW = w;
		*outH = h;
		*outNeedsResize = YES;
	} else {
		*outW = MAX((NSInteger)1, (NSInteger)llround(displayW));
		*outH = MAX((NSInteger)1, (NSInteger)llround(displayH));
		*outNeedsResize = NO;
	}
}

static CGContextRef _Nullable RNMediaPickerCreateBitmapContext(
	size_t width,
	size_t height,
	CGColorSpaceRef _Nullable preferredColorSpace,
	CGBitmapInfo bitmapInfo
) {
	CGContextRef ctx = NULL;
	if (preferredColorSpace != NULL && CGColorSpaceGetModel(preferredColorSpace) == kCGColorSpaceModelRGB) {
		ctx = CGBitmapContextCreate(NULL, width, height, 8, 0, preferredColorSpace, bitmapInfo);
	}
	if (ctx == NULL) {
		CGColorSpaceRef fallback = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
		if (fallback == NULL) {
			fallback = CGColorSpaceCreateDeviceRGB();
		}
		ctx = CGBitmapContextCreate(NULL, width, height, 8, 0, fallback, bitmapInfo);
		CGColorSpaceRelease(fallback);
	}
	return ctx;
}

static CGImageRef _Nullable RNMediaPickerFlattenAlphaOnWhite(CGImageRef sourceImage) {
	size_t width = CGImageGetWidth(sourceImage);
	size_t height = CGImageGetHeight(sourceImage);
	if (width == 0 || height == 0) {
		return NULL;
	}
	CGContextRef ctx = RNMediaPickerCreateBitmapContext(
		width,
		height,
		CGImageGetColorSpace(sourceImage),
		(uint32_t)kCGImageAlphaNoneSkipLast | (uint32_t)kCGBitmapByteOrder32Big
	);
	if (ctx == NULL) {
		return NULL;
	}
	CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0);
	CGContextFillRect(ctx, CGRectMake(0, 0, (CGFloat)width, (CGFloat)height));
	CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)width, (CGFloat)height), sourceImage);
	CGImageRef flattened = CGBitmapContextCreateImage(ctx);
	CGContextRelease(ctx);
	return flattened;
}

static BOOL RNMediaPickerWriteCGImage(
	CGImageRef image,
	NSURL *destURL,
	BOOL writePNG,
	double quality,
	NSDictionary * _Nullable extraProps,
	NSError **error
) {
	CGImageRef imageToEncode = image;
	CGImageRef flattened = NULL;
	if (!writePNG && RNMediaPickerCGImageHasAlpha(image)) {
		flattened = RNMediaPickerFlattenAlphaOnWhite(image);
		if (flattened != NULL) {
			imageToEncode = flattened;
		}
	}

	CFStringRef destUTI = writePNG
		? (__bridge CFStringRef)UTTypePNG.identifier
		: (__bridge CFStringRef)UTTypeJPEG.identifier;
	CGImageDestinationRef dest = CGImageDestinationCreateWithURL((__bridge CFURLRef)destURL, destUTI, 1, NULL);
	if (dest == NULL) {
		if (flattened != NULL) {
			CGImageRelease(flattened);
		}
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EFAILED", @"Failed to create image output destination.");
		}
		return NO;
	}

	NSMutableDictionary *destProps = extraProps != nil
		? [extraProps mutableCopy]
		: [NSMutableDictionary dictionary];
	if (!writePNG) {
		destProps[(__bridge NSString *)kCGImageDestinationLossyCompressionQuality] =
			@(MAX(0.05, MIN(1.0, quality)));
	}
	CGImageDestinationAddImage(dest, imageToEncode, (__bridge CFDictionaryRef)destProps);
	BOOL ok = CGImageDestinationFinalize(dest);
	CFRelease(dest);
	if (flattened != NULL) {
		CGImageRelease(flattened);
	}
	if (!ok && error != NULL) {
		*error = RNMediaPickerMakeError(@"EFAILED", @"Failed to encode image file.");
	}
	return ok;
}

static int RNMediaPickerExifOrientationFromUIImageOrientation(UIImageOrientation orientation) {
	switch (orientation) {
		case UIImageOrientationUp: return 1;
		case UIImageOrientationDown: return 3;
		case UIImageOrientationLeft: return 8;
		case UIImageOrientationRight: return 6;
		case UIImageOrientationUpMirrored: return 2;
		case UIImageOrientationDownMirrored: return 4;
		case UIImageOrientationLeftMirrored: return 5;
		case UIImageOrientationRightMirrored: return 7;
	}
	return 1;
}

static CGImageRef _Nullable RNMediaPickerRenderUprightCGImage(
	CGImageRef sourceImage,
	int exifOrientation,
	NSInteger targetW,
	NSInteger targetH
) {
	size_t rawW = CGImageGetWidth(sourceImage);
	size_t rawH = CGImageGetHeight(sourceImage);
	if (rawW == 0 || rawH == 0 || targetW <= 0 || targetH <= 0) {
		return NULL;
	}

	CGAffineTransform transform = CGAffineTransformIdentity;
	switch (exifOrientation) {
		case 2:
			transform = CGAffineTransformMakeScale(-1.0, 1.0);
			break;
		case 3:
			transform = CGAffineTransformMakeRotation((CGFloat)M_PI);
			break;
		case 4:
			transform = CGAffineTransformMakeScale(1.0, -1.0);
			break;
		case 5:
			transform = CGAffineTransformConcat(
				CGAffineTransformMakeScale(-1.0, 1.0),
				CGAffineTransformMakeRotation((CGFloat)M_PI_2)
			);
			break;
		case 6:
			transform = CGAffineTransformMakeRotation((CGFloat)(-M_PI_2));
			break;
		case 7:
			transform = CGAffineTransformConcat(
				CGAffineTransformMakeScale(-1.0, 1.0),
				CGAffineTransformMakeRotation((CGFloat)(-M_PI_2))
			);
			break;
		case 8:
			transform = CGAffineTransformMakeRotation((CGFloat)M_PI_2);
			break;
		case 1:
		default:
			transform = CGAffineTransformIdentity;
			break;
	}

	// Map raw rect in CoreGraphics bottom-left coordinate space to upright rect
	CGRect mapped = CGRectApplyAffineTransform(CGRectMake(0, 0, (CGFloat)rawW, (CGFloat)rawH), transform);
	transform = CGAffineTransformConcat(transform, CGAffineTransformMakeTranslation(-mapped.origin.x, -mapped.origin.y));
	CGFloat sx = (CGFloat)targetW / MAX(1.0, mapped.size.width);
	CGFloat sy = (CGFloat)targetH / MAX(1.0, mapped.size.height);
	transform = CGAffineTransformConcat(transform, CGAffineTransformMakeScale(sx, sy));

	CGContextRef ctx = RNMediaPickerCreateBitmapContext(
		(size_t)targetW,
		(size_t)targetH,
		CGImageGetColorSpace(sourceImage),
		(uint32_t)kCGImageAlphaNoneSkipLast | (uint32_t)kCGBitmapByteOrder32Big
	);
	if (ctx == NULL) {
		return NULL;
	}
	CGContextSetRGBFillColor(ctx, 1.0, 1.0, 1.0, 1.0);
	CGContextFillRect(ctx, CGRectMake(0, 0, (CGFloat)targetW, (CGFloat)targetH));
	CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
	CGContextConcatCTM(ctx, transform);
	CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)rawW, (CGFloat)rawH), sourceImage);
	CGImageRef result = CGBitmapContextCreateImage(ctx);
	CGContextRelease(ctx);
	return result;
}

NSDictionary * _Nullable RNMediaPickerProcessImageFile(
	NSURL *stagedFileURL,
	NSString *sessionDir,
	NSString * _Nullable assetId,
	RNMediaPickerImageConfig config,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
) {
	CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)stagedFileURL, NULL);
	if (source == NULL) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Failed to open selected image.");
		}
		return nil;
	}

	NSString *sourceUTI = (__bridge NSString *)CGImageSourceGetType(source);
	size_t frameCount = CGImageSourceGetCount(source);
	CFDictionaryRef propsRef = CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
	if (propsRef == NULL) {
		CFRelease(source);
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Failed to inspect image properties.");
		}
		return nil;
	}

	NSDictionary *props = (__bridge_transfer NSDictionary *)propsRef;
	double rawW = [props[(__bridge NSString *)kCGImagePropertyPixelWidth] doubleValue];
	double rawH = [props[(__bridge NSString *)kCGImagePropertyPixelHeight] doubleValue];
	if (rawW <= 0 || rawH <= 0) {
		CFRelease(source);
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Selected image has invalid dimensions.");
		}
		return nil;
	}

	int exifOrientation = [props[(__bridge NSString *)kCGImagePropertyOrientation] intValue];
	if (exifOrientation < 1 || exifOrientation > 8) {
		exifOrientation = 1;
	}
	BOOL swapAxes = (exifOrientation >= 5 && exifOrientation <= 8);
	double displayW = swapAxes ? rawH : rawW;
	double displayH = swapAxes ? rawW : rawH;
	NSNumber *creationTimeMs = RNMediaPickerParseExifDateMs(props);

	NSInteger targetW = 0;
	NSInteger targetH = 0;
	BOOL needsResize = NO;
	RNMediaPickerComputeTargetDimensions(
		displayW,
		displayH,
		config.maxWidth,
		config.maxHeight,
		&targetW,
		&targetH,
		&needsResize
	);

	BOOL isAnimated = frameCount > 1;
	BOOL isHeic = RNMediaPickerIsHeicUTType(sourceUTI, stagedFileURL.pathExtension);
	BOOL needsHeicConvert = config.convertHeicToJpeg && isHeic;
	BOOL needsOrientationBake = config.normalizeOrientation && exifOrientation != 1;
	// Preserve animated GIF/WebP unless explicitly exceeding resize limits
	BOOL shouldReencode = needsResize || (!isAnimated && (needsHeicConvert || needsOrientationBake));

	NSURL *finalURL = stagedFileURL;
	NSString *finalUTI = sourceUTI;
	NSInteger finalWidth = (NSInteger)llround(displayW);
	NSInteger finalHeight = (NSInteger)llround(displayH);
	int finalOrientation = exifOrientation;

	if (shouldReencode) {
		NSInteger maxPixel = MAX(targetW, targetH);
		NSDictionary *thumbOpts = @{
			(__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
			(__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
			(__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @(maxPixel),
			(__bridge NSString *)kCGImageSourceShouldCacheImmediately: @YES,
		};
		CGImageRef cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)thumbOpts);
		CFRelease(source);
		if (cgImage == NULL) {
			if (error != NULL) {
				*error = RNMediaPickerMakeError(@"EFAILED", @"Failed to decode and resize image.");
			}
			return nil;
		}

		BOOL preservePNG = !needsHeicConvert && RNMediaPickerCGImageHasAlpha(cgImage);
		NSString *newExt = preservePNG ? @"png" : @"jpg";
		NSString *stem = stagedFileURL.lastPathComponent.stringByDeletingPathExtension;
		if (stem.length == 0) {
			stem = @"image";
		}
		NSString *proposedName = [NSString stringWithFormat:@"%@.%@", stem, newExt];
		NSString *preferredOutName = [proposedName.lowercaseString isEqualToString:stagedFileURL.lastPathComponent.lowercaseString]
			? [NSString stringWithFormat:@"%@_out.%@", stem, newExt]
			: proposedName;
		NSString *uniqueName = RNMediaPickerReserveUniqueFilename(preferredOutName, proposedName, usedNames, nameLock);
		NSURL *outputURL = [NSURL fileURLWithPath:[sessionDir stringByAppendingPathComponent:uniqueName]];

		BOOL wrote = RNMediaPickerWriteCGImage(cgImage, outputURL, preservePNG, config.quality, nil, error);
		finalWidth = (NSInteger)CGImageGetWidth(cgImage);
		finalHeight = (NSInteger)CGImageGetHeight(cgImage);
		CGImageRelease(cgImage);
		if (!wrote) {
			[[NSFileManager defaultManager] removeItemAtURL:outputURL error:nil];
			return nil;
		}

		[[NSFileManager defaultManager] removeItemAtURL:stagedFileURL error:nil];
		finalURL = outputURL;
		finalUTI = preservePNG ? UTTypePNG.identifier : UTTypeJPEG.identifier;
		finalOrientation = 1;
	} else {
		CFRelease(source);
	}

	NSMutableDictionary *asset = [NSMutableDictionary dictionary];
	asset[@"uri"] = finalURL.absoluteString;
	asset[@"path"] = finalURL.path;
	asset[@"mediaType"] = @"photo";
	asset[@"mimeType"] = RNMediaPickerMimeTypeForURL(finalURL, finalUTI);
	asset[@"fileName"] = finalURL.lastPathComponent;
	asset[@"fileSize"] = @(RNMediaPickerFileSizeAtURL(finalURL));
	asset[@"width"] = @(finalWidth);
	asset[@"height"] = @(finalHeight);
	asset[@"exifOrientation"] = @(finalOrientation);
	if (creationTimeMs != nil) {
		asset[@"creationTime"] = creationTimeMs;
	}
	if (assetId.length > 0) {
		asset[@"assetId"] = assetId;
	}
	return asset;
}

NSDictionary * _Nullable RNMediaPickerSaveCapturedImage(
	UIImage *image,
	NSDictionary * _Nullable mediaMetadata,
	NSString *sessionDir,
	RNMediaPickerImageConfig config,
	NSError **error
) {
	CGImageRef rawCG = image.CGImage;
	if (rawCG == NULL) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EFAILED", @"Captured image does not contain bitmap data.");
		}
		return nil;
	}

	int exifOrientation = RNMediaPickerExifOrientationFromUIImageOrientation(image.imageOrientation);
	BOOL swapAxes = (exifOrientation >= 5 && exifOrientation <= 8);
	double rawW = (double)CGImageGetWidth(rawCG);
	double rawH = (double)CGImageGetHeight(rawCG);
	double displayW = swapAxes ? rawH : rawW;
	double displayH = swapAxes ? rawW : rawH;

	NSInteger targetW = 0;
	NSInteger targetH = 0;
	BOOL needsResize = NO;
	RNMediaPickerComputeTargetDimensions(
		displayW,
		displayH,
		config.maxWidth,
		config.maxHeight,
		&targetW,
		&targetH,
		&needsResize
	);

	BOOL shouldBakeOrientation = needsResize || (config.normalizeOrientation && exifOrientation != 1);
	CGImageRef rendered = NULL;
	CGImageRef imageToWrite = rawCG;
	NSMutableDictionary *extraProps = nil;
	NSInteger finalW = (NSInteger)llround(displayW);
	NSInteger finalH = (NSInteger)llround(displayH);
	int finalOrientation = exifOrientation;

	if (shouldBakeOrientation) {
		rendered = RNMediaPickerRenderUprightCGImage(rawCG, exifOrientation, targetW, targetH);
		if (rendered == NULL) {
			if (error != NULL) {
				*error = RNMediaPickerMakeError(@"EFAILED", @"Failed to render captured image.");
			}
			return nil;
		}
		imageToWrite = rendered;
		finalW = (NSInteger)CGImageGetWidth(rendered);
		finalH = (NSInteger)CGImageGetHeight(rendered);
		finalOrientation = 1;
	} else {
		extraProps = [mediaMetadata isKindOfClass:[NSDictionary class]]
			? [mediaMetadata mutableCopy]
			: [NSMutableDictionary dictionary];
		extraProps[(__bridge NSString *)kCGImagePropertyOrientation] = @(exifOrientation);
		NSDictionary *tiff = extraProps[(__bridge NSString *)kCGImagePropertyTIFFDictionary];
		if ([tiff isKindOfClass:[NSDictionary class]]) {
			NSMutableDictionary *mutableTiff = [tiff mutableCopy];
			mutableTiff[(__bridge NSString *)kCGImagePropertyTIFFOrientation] = @(exifOrientation);
			extraProps[(__bridge NSString *)kCGImagePropertyTIFFDictionary] = mutableTiff;
		}
	}

	NSString *fileName = [NSString stringWithFormat:@"capture_%@.jpg",
		[[[NSUUID UUID] UUIDString] substringToIndex:8].lowercaseString];
	NSURL *outputURL = [NSURL fileURLWithPath:[sessionDir stringByAppendingPathComponent:fileName]];

	BOOL wrote = RNMediaPickerWriteCGImage(imageToWrite, outputURL, NO, config.quality, extraProps, error);
	if (rendered != NULL) {
		CGImageRelease(rendered);
	}
	if (!wrote) {
		[[NSFileManager defaultManager] removeItemAtURL:outputURL error:nil];
		return nil;
	}

	NSNumber *creationTimeMs = RNMediaPickerParseExifDateMs(mediaMetadata);
	if (creationTimeMs == nil) {
		creationTimeMs = @(llround([[NSDate date] timeIntervalSince1970] * 1000.0));
	}

	NSMutableDictionary *asset = [NSMutableDictionary dictionary];
	asset[@"uri"] = outputURL.absoluteString;
	asset[@"path"] = outputURL.path;
	asset[@"mediaType"] = @"photo";
	asset[@"mimeType"] = @"image/jpeg";
	asset[@"fileName"] = outputURL.lastPathComponent;
	asset[@"fileSize"] = @(RNMediaPickerFileSizeAtURL(outputURL));
	asset[@"width"] = @(finalW);
	asset[@"height"] = @(finalH);
	asset[@"exifOrientation"] = @(finalOrientation);
	asset[@"creationTime"] = creationTimeMs;
	return asset;
}
