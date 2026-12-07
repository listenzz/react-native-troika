#import "RNImageCropModule.h"

#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSString *const kImageCropTempSubdir = @"sdcx-image-crop";

static NSURL * _Nullable RNCropResolveFileURL(NSString *uriString) {
	if (uriString.length == 0) {
		return nil;
	}
	if ([uriString hasPrefix:@"file://"]) {
		NSURL *url = [NSURL URLWithString:uriString];
		if (url != nil && url.isFileURL) {
			if (url.query == nil && url.fragment == nil) {
				return url;
			}
			NSString *rawPath = [uriString substringFromIndex:7];
			if ([[NSFileManager defaultManager] fileExistsAtPath:rawPath]) {
				return [NSURL fileURLWithPath:rawPath];
			}
			return url;
		}
		NSString *rawPath = [uriString substringFromIndex:7];
		NSString *decodedPath = [rawPath stringByRemovingPercentEncoding] ?: rawPath;
		return [NSURL fileURLWithPath:decodedPath];
	}
	return [NSURL fileURLWithPath:uriString];
}

static BOOL RNCropCGImageHasAlpha(CGImageRef image) {
	CGImageAlphaInfo alphaInfo = CGImageGetAlphaInfo(image);
	return alphaInfo == kCGImageAlphaFirst
		|| alphaInfo == kCGImageAlphaLast
		|| alphaInfo == kCGImageAlphaPremultipliedFirst
		|| alphaInfo == kCGImageAlphaPremultipliedLast;
}

static NSString * _Nullable RNCropEnsureTempDir(NSError **error) {
	NSString *dir = [NSTemporaryDirectory() stringByAppendingPathComponent:kImageCropTempSubdir];
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if (![fm fileExistsAtPath:dir isDirectory:&isDir] || !isDir) {
		if (![fm createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:error]) {
			return nil;
		}
	}
	return dir;
}

static int RNCropNormalizeRotation(double rotation) {
	int snapped = (int)llround(rotation / 90.0) * 90;
	int normalized = ((snapped % 360) + 360) % 360;
	return normalized;
}

static CGAffineTransform RNCropBuildDisplayTransform(
	CGFloat rawW,
	CGFloat rawH,
	int exifOrientation,
	int rotationDeg,
	CGFloat *outFinalW,
	CGFloat *outFinalH
) {
	CGAffineTransform t = CGAffineTransformIdentity;

	switch (exifOrientation) {
		case 2: // Flip Horizontal
			t = CGAffineTransformMakeScale(-1.0, 1.0);
			break;
		case 3: // Rotate 180
			t = CGAffineTransformMakeRotation((CGFloat)M_PI);
			break;
		case 4: // Flip Vertical
			t = CGAffineTransformMakeScale(1.0, -1.0);
			break;
		case 5: // Transpose (Flip H + Rotate 90 CCW)
			t = CGAffineTransformConcat(
				CGAffineTransformMakeScale(-1.0, 1.0),
				CGAffineTransformMakeRotation((CGFloat)(-M_PI_2))
			);
			break;
		case 6: // Rotate 90 CW
			t = CGAffineTransformMakeRotation((CGFloat)M_PI_2);
			break;
		case 7: // Transverse (Flip H + Rotate 90 CW)
			t = CGAffineTransformConcat(
				CGAffineTransformMakeScale(-1.0, 1.0),
				CGAffineTransformMakeRotation((CGFloat)M_PI_2)
			);
			break;
		case 8: // Rotate 270 CW (90 CCW)
			t = CGAffineTransformMakeRotation((CGFloat)(-M_PI_2));
			break;
		case 1:
		default:
			t = CGAffineTransformIdentity;
			break;
	}

	if (rotationDeg != 0) {
		CGFloat radians = (CGFloat)(rotationDeg * M_PI / 180.0);
		t = CGAffineTransformConcat(t, CGAffineTransformMakeRotation(radians));
	}

	CGRect mapped = CGRectApplyAffineTransform(CGRectMake(0, 0, rawW, rawH), t);
	t = CGAffineTransformConcat(t, CGAffineTransformMakeTranslation(-mapped.origin.x, -mapped.origin.y));

	if (outFinalW != NULL) {
		*outFinalW = round(mapped.size.width);
	}
	if (outFinalH != NULL) {
		*outFinalH = round(mapped.size.height);
	}
	return t;
}

static BOOL RNCropWriteCGImage(
	CGImageRef image,
	NSURL *destURL,
	BOOL isPNG,
	double quality,
	NSError **error
) {
	CFStringRef uti = isPNG
		? (__bridge CFStringRef)UTTypePNG.identifier
		: (__bridge CFStringRef)UTTypeJPEG.identifier;
	CGImageDestinationRef dest = CGImageDestinationCreateWithURL((__bridge CFURLRef)destURL, uti, 1, NULL);
	if (dest == NULL) {
		if (error != NULL) {
			*error = [NSError errorWithDomain:@"RNImageCrop"
										 code:1004
									 userInfo:@{NSLocalizedDescriptionKey: @"Failed to create image destination"}];
		}
		return NO;
	}

	NSDictionary *props = isPNG
		? @{}
		: @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @(MAX(0.05, MIN(1.0, quality)))};
	CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)props);
	BOOL ok = CGImageDestinationFinalize(dest);
	CFRelease(dest);

	if (!ok && error != NULL) {
		*error = [NSError errorWithDomain:@"RNImageCrop"
									 code:1005
								 userInfo:@{NSLocalizedDescriptionKey: @"Failed to write image file"}];
	}
	return ok;
}

@implementation RNImageCropModule {
	dispatch_queue_t _workerQueue;
}

RCT_EXPORT_MODULE(RNImageCrop)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_workerQueue = dispatch_queue_create("com.sdcx.imagecrop.worker", DISPATCH_QUEUE_CONCURRENT);
	}
	return self;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeImageCropSpecJSI>(params);
}

- (void)getImageInfo:(NSString *)uri
	  previewMaxSize:(double)previewMaxSize
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	NSString *uriCopy = [uri copy];
	dispatch_async(_workerQueue, ^{
		@autoreleasepool {
			NSURL *fileURL = RNCropResolveFileURL(uriCopy);
			if (fileURL == nil || ![[NSFileManager defaultManager] fileExistsAtPath:fileURL.path]) {
				reject(@"ENOENT", @"Image file does not exist", nil);
				return;
			}

			CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)fileURL, NULL);
			if (source == NULL) {
				reject(@"EDECODE", @"Failed to open image source", nil);
				return;
			}

			CFDictionaryRef propsRef = CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
			if (propsRef == NULL) {
				CFRelease(source);
				reject(@"EDECODE", @"Failed to read image properties", nil);
				return;
			}

			NSDictionary *props = (__bridge_transfer NSDictionary *)propsRef;
			double rawW = [props[(__bridge NSString *)kCGImagePropertyPixelWidth] doubleValue];
			double rawH = [props[(__bridge NSString *)kCGImagePropertyPixelHeight] doubleValue];
			int orientation = [props[(__bridge NSString *)kCGImagePropertyOrientation] intValue];
			if (orientation < 1 || orientation > 8) {
				orientation = 1;
			}

			if (rawW <= 0 || rawH <= 0) {
				CFRelease(source);
				reject(@"EDECODE", @"Invalid image dimensions", nil);
				return;
			}

			BOOL swapDimensions = (orientation >= 5 && orientation <= 8);
			double displayW = swapDimensions ? rawH : rawW;
			double displayH = swapDimensions ? rawW : rawH;

			NSString *previewUri = fileURL.absoluteString;
			double previewW = displayW;
			double previewH = displayH;
			BOOL isTempPreview = NO;

			BOOL needsPreview = previewMaxSize > 0
				&& (MAX(displayW, displayH) > previewMaxSize || orientation != 1);

			if (needsPreview) {
				double maxPixel = MIN(MAX(displayW, displayH), previewMaxSize);
				NSDictionary *thumbOptions = @{
					(__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
					(__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
					(__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: @((NSInteger)ceil(maxPixel)),
					(__bridge NSString *)kCGImageSourceShouldCacheImmediately: @YES,
				};
				CGImageRef thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)thumbOptions);
				if (thumb != NULL) {
					NSError *dirError = nil;
					NSString *tempDir = RNCropEnsureTempDir(&dirError);
					if (tempDir != nil) {
						BOOL previewAsPNG = RNCropCGImageHasAlpha(thumb);
						NSString *ext = previewAsPNG ? @"png" : @"jpg";
						NSString *fileName = [NSString stringWithFormat:@"preview-%@.%@", NSUUID.UUID.UUIDString, ext];
						NSURL *previewURL = [NSURL fileURLWithPath:[tempDir stringByAppendingPathComponent:fileName]];
						NSError *writeError = nil;
						if (RNCropWriteCGImage(thumb, previewURL, previewAsPNG, 0.88, &writeError)) {
							previewUri = previewURL.absoluteString;
							previewW = (double)CGImageGetWidth(thumb);
							previewH = (double)CGImageGetHeight(thumb);
							isTempPreview = YES;
						}
					}
					CGImageRelease(thumb);
				}
			}

			CFRelease(source);

			resolve(@{
				@"width": @(displayW),
				@"height": @(displayH),
				@"orientation": @(orientation),
				@"previewUri": previewUri,
				@"previewWidth": @(previewW),
				@"previewHeight": @(previewH),
				@"isTempPreview": @(isTempPreview),
			});
		}
	});
}

- (void)cropImage:(NSString *)uri
		  options:(JS::NativeImageCrop::NativeCropOptions &)options
		  resolve:(RCTPromiseResolveBlock)resolve
		   reject:(RCTPromiseRejectBlock)reject {
	NSString *uriCopy = [uri copy];
	double optLeft = options.left();
	double optTop = options.top();
	double optWidth = options.width();
	double optHeight = options.height();
	int rotationDeg = RNCropNormalizeRotation(options.rotation());
	BOOL circular = options.circular();
	NSString *formatStr = [options.format() lowercaseString] ?: @"jpeg";
	double quality = isfinite(options.quality()) ? options.quality() : 0.9;
	double maxOutputSize = isfinite(options.maxOutputSize()) ? options.maxOutputSize() : 0.0;

	dispatch_async(_workerQueue, ^{
		@autoreleasepool {
			NSURL *fileURL = RNCropResolveFileURL(uriCopy);
			if (fileURL == nil || ![[NSFileManager defaultManager] fileExistsAtPath:fileURL.path]) {
				reject(@"ENOENT", @"Image file does not exist", nil);
				return;
			}

			CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)fileURL, NULL);
			if (source == NULL) {
				reject(@"EDECODE", @"Failed to open image source", nil);
				return;
			}

			CFDictionaryRef propsRef = CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
			NSDictionary *props = propsRef != NULL ? (__bridge_transfer NSDictionary *)propsRef : @{};
			int orientation = [props[(__bridge NSString *)kCGImagePropertyOrientation] intValue];
			if (orientation < 1 || orientation > 8) {
				orientation = 1;
			}

			NSDictionary *decodeOpts = @{
				(__bridge NSString *)kCGImageSourceShouldCache: @NO,
			};
			CGImageRef rawImage = CGImageSourceCreateImageAtIndex(source, 0, (__bridge CFDictionaryRef)decodeOpts);
			CFRelease(source);

			if (rawImage == NULL) {
				reject(@"EDECODE", @"Failed to decode image", nil);
				return;
			}

			CGFloat rawW = (CGFloat)CGImageGetWidth(rawImage);
			CGFloat rawH = (CGFloat)CGImageGetHeight(rawImage);
			CGFloat finalW = 0;
			CGFloat finalH = 0;
			CGAffineTransform displayTransform = RNCropBuildDisplayTransform(
				rawW,
				rawH,
				orientation,
				rotationDeg,
				&finalW,
				&finalH
			);

			if (finalW <= 0 || finalH <= 0) {
				CGImageRelease(rawImage);
				reject(@"EDECODE", @"Invalid image dimensions", nil);
				return;
			}

			if (!isfinite(optLeft) || !isfinite(optTop) || !isfinite(optWidth) || !isfinite(optHeight)
				|| optWidth <= 0.0 || optHeight <= 0.0) {
				CGImageRelease(rawImage);
				reject(@"EINVAL", @"Invalid crop rectangle", nil);
				return;
			}

			// Intersect crop rect with display-oriented image bounds
			CGFloat cropLeft = MAX(0.0, (CGFloat)optLeft);
			CGFloat cropTop = MAX(0.0, (CGFloat)optTop);
			CGFloat cropRight = MIN(finalW, (CGFloat)(optLeft + optWidth));
			CGFloat cropBottom = MIN(finalH, (CGFloat)(optTop + optHeight));
			if (cropRight - cropLeft < 1.0 || cropBottom - cropTop < 1.0) {
				CGImageRelease(rawImage);
				reject(@"EINVAL", @"Crop rectangle is outside image bounds or empty", nil);
				return;
			}
			CGRect cropRect = CGRectMake(cropLeft, cropTop, cropRight - cropLeft, cropBottom - cropTop);

			// Compute target output pixel dimensions
			CGFloat outW = round(cropRect.size.width);
			CGFloat outH = round(cropRect.size.height);
			if (maxOutputSize > 0 && MAX(outW, outH) > maxOutputSize) {
				CGFloat ratio = (CGFloat)maxOutputSize / MAX(outW, outH);
				outW = MAX(1.0, round(outW * ratio));
				outH = MAX(1.0, round(outH * ratio));
			}

			// Map display crop rect back to raw image pixel coordinates for lazy sub-image slicing
			CGAffineTransform invTransform = CGAffineTransformInvert(displayTransform);
			CGRect rawCropF = CGRectApplyAffineTransform(cropRect, invTransform);
			CGFloat subMinX = MAX(0.0, floor(CGRectGetMinX(rawCropF)));
			CGFloat subMinY = MAX(0.0, floor(CGRectGetMinY(rawCropF)));
			CGFloat subMaxX = MIN(rawW, ceil(CGRectGetMaxX(rawCropF)));
			CGFloat subMaxY = MIN(rawH, ceil(CGRectGetMaxY(rawCropF)));
			CGRect subRect = CGRectMake(subMinX, subMinY, MAX(1.0, subMaxX - subMinX), MAX(1.0, subMaxY - subMinY));

			CGImageRef subImage = CGImageCreateWithImageInRect(rawImage, subRect);
			CGImageRelease(rawImage);

			if (subImage == NULL) {
				reject(@"ECROP", @"Failed to slice image region", nil);
				return;
			}

			BOOL isPNG = circular || [formatStr isEqualToString:@"png"];
			UIGraphicsImageRendererFormat *rendererFormat = [UIGraphicsImageRendererFormat defaultFormat];
			rendererFormat.scale = 1.0;
			rendererFormat.opaque = !isPNG;
			if (@available(iOS 12.0, *)) {
				rendererFormat.preferredRange = UIGraphicsImageRendererFormatRangeStandard;
			}

			UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(outW, outH)
																					   format:rendererFormat];
			UIImage *outputImage = [renderer imageWithActions:^(UIGraphicsImageRendererContext * _Nonnull rendererContext) {
				CGContextRef ctx = rendererContext.CGContext;
				CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);

				if (!isPNG) {
					[[UIColor whiteColor] setFill];
					CGContextFillRect(ctx, CGRectMake(0, 0, outW, outH));
				}

				if (circular) {
					CGContextAddEllipseInRect(ctx, CGRectMake(0, 0, outW, outH));
					CGContextClip(ctx);
				}

				CGAffineTransform drawT = CGAffineTransformMakeTranslation(subRect.origin.x, subRect.origin.y);
				drawT = CGAffineTransformConcat(drawT, displayTransform);
				drawT = CGAffineTransformConcat(drawT, CGAffineTransformMakeTranslation(-cropRect.origin.x, -cropRect.origin.y));
				drawT = CGAffineTransformConcat(drawT, CGAffineTransformMakeScale(outW / cropRect.size.width, outH / cropRect.size.height));
				CGContextConcatCTM(ctx, drawT);

				UIImage *subUIImage = [UIImage imageWithCGImage:subImage scale:1.0 orientation:UIImageOrientationUp];
				[subUIImage drawInRect:CGRectMake(0, 0, subRect.size.width, subRect.size.height)];
			}];

			CGImageRelease(subImage);

			if (outputImage == nil || outputImage.CGImage == nil) {
				reject(@"ECROP", @"Failed to render cropped image", nil);
				return;
			}

			NSError *dirError = nil;
			NSString *tempDir = RNCropEnsureTempDir(&dirError);
			if (tempDir == nil) {
				reject(@"EIO", dirError.localizedDescription ?: @"Failed to create cache directory", dirError);
				return;
			}

			NSString *ext = isPNG ? @"png" : @"jpg";
			NSString *fileName = [NSString stringWithFormat:@"crop-%@.%@", NSUUID.UUID.UUIDString, ext];
			NSURL *destURL = [NSURL fileURLWithPath:[tempDir stringByAppendingPathComponent:fileName]];

			NSError *writeError = nil;
			if (!RNCropWriteCGImage(outputImage.CGImage, destURL, isPNG, quality, &writeError)) {
				reject(@"EIO", writeError.localizedDescription ?: @"Failed to save cropped image", writeError);
				return;
			}

			resolve(@{
				@"uri": destURL.absoluteString,
				@"width": @(outW),
				@"height": @(outH),
			});
		}
	});
}

- (void)cleanupTempFile:(NSString *)uri
				resolve:(RCTPromiseResolveBlock)resolve
				 reject:(RCTPromiseRejectBlock)reject {
	NSString *uriCopy = [uri copy];
	dispatch_async(_workerQueue, ^{
		@autoreleasepool {
			NSURL *fileURL = RNCropResolveFileURL(uriCopy);
			if (fileURL == nil) {
				resolve(nil);
				return;
			}
			NSString *tempDir = [[[NSTemporaryDirectory() stringByAppendingPathComponent:kImageCropTempSubdir]
				stringByStandardizingPath] stringByResolvingSymlinksInPath];
			NSString *targetPath = [[fileURL.path stringByStandardizingPath] stringByResolvingSymlinksInPath];
			if ([targetPath hasPrefix:[tempDir stringByAppendingString:@"/"]]) {
				[[NSFileManager defaultManager] removeItemAtPath:targetPath error:nil];
			}
			resolve(nil);
		}
	});
}

@end
