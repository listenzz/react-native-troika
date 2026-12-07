package com.reactnative.imagecrop;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapRegionDecoder;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

public class ImageCropModule extends NativeImageCropSpec {
	public static final String NAME = "RNImageCrop";
	private static final String TEMP_SUBDIR = "sdcx-image-crop";

	private final ExecutorService executor = Executors.newFixedThreadPool(2);

	public ImageCropModule(ReactApplicationContext reactContext) {
		super(reactContext);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	@Override
	public void invalidate() {
		super.invalidate();
		executor.shutdownNow();
	}

	private void submitTask(Runnable task, Promise promise, boolean resolveNullOnShutdown) {
		if (executor.isShutdown()) {
			if (resolveNullOnShutdown) {
				promise.resolve(null);
			} else {
				promise.reject("ECANCELLED", "ImageCrop module was invalidated");
			}
			return;
		}
		try {
			executor.execute(task);
		} catch (RejectedExecutionException e) {
			if (resolveNullOnShutdown) {
				promise.resolve(null);
			} else {
				promise.reject("ECANCELLED", "ImageCrop module was invalidated", e);
			}
		}
	}

	@Override
	public void getImageInfo(String uriString, double previewMaxSize, Promise promise) {
		submitTask(() -> {
			try {
				Uri sourceUri = parseUri(uriString);
				if (sourceUri == null || !sourceExistsIfFile(sourceUri)) {
					promise.reject("ENOENT", "Image file does not exist");
					return;
				}

				BitmapFactory.Options bounds = decodeBounds(sourceUri);
				int rawW = bounds.outWidth;
				int rawH = bounds.outHeight;
				if (rawW <= 0 || rawH <= 0) {
					promise.reject("EDECODE", "Failed to read image dimensions");
					return;
				}

				int orientation = readExifOrientation(sourceUri);
				boolean swap = orientation >= ExifInterface.ORIENTATION_TRANSPOSE
					&& orientation <= ExifInterface.ORIENTATION_ROTATE_270;
				int displayW = swap ? rawH : rawW;
				int displayH = swap ? rawW : rawH;

				String previewUri = normalizeUriString(sourceUri);
				int previewW = displayW;
				int previewH = displayH;
				boolean isTempPreview = false;

				boolean isContentUri = ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(sourceUri.getScheme());
				boolean needsPreview = Double.isFinite(previewMaxSize)
					&& previewMaxSize > 0
					&& (Math.max(displayW, displayH) > previewMaxSize
					|| orientation != ExifInterface.ORIENTATION_NORMAL
					|| isContentUri);

				if (needsPreview) {
					int maxDim = Math.max(displayW, displayH);
					int targetMax = (int) Math.min(maxDim, Math.ceil(previewMaxSize));
					int sampleSize = computeInSampleSize(Math.max(rawW, rawH), targetMax);

					BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
					decodeOpts.inSampleSize = sampleSize;
					decodeOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;

					Bitmap sampled = decodeBitmap(sourceUri, decodeOpts);
					if (sampled != null) {
						Bitmap previewBitmap = null;
						try {
							float[] outSize = new float[2];
							Matrix displayMatrix = buildDisplayMatrix(
								sampled.getWidth(),
								sampled.getHeight(),
								orientation,
								0,
								outSize
							);
							float orientedW = outSize[0];
							float orientedH = outSize[1];
							float scale = 1f;
							if (Math.max(orientedW, orientedH) > previewMaxSize) {
								scale = (float) (previewMaxSize / Math.max(orientedW, orientedH));
							}
							int outW = Math.max(1, Math.round(orientedW * scale));
							int outH = Math.max(1, Math.round(orientedH * scale));

							boolean previewAsPNG = sampled.hasAlpha();
							displayMatrix.postScale(outW / orientedW, outH / orientedH);
							previewBitmap = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
							Canvas canvas = new Canvas(previewBitmap);
							if (!previewAsPNG) {
								canvas.drawColor(Color.WHITE);
							}
							Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
							canvas.drawBitmap(sampled, displayMatrix, paint);

							File tempFile = createTempFile("preview-", previewAsPNG ? ".png" : ".jpg");
							saveBitmap(previewBitmap, tempFile, previewAsPNG, 0.88);
							previewUri = Uri.fromFile(tempFile).toString();
							previewW = outW;
							previewH = outH;
							isTempPreview = true;
						} finally {
							sampled.recycle();
							if (previewBitmap != null) {
								previewBitmap.recycle();
							}
						}
					}
				}

				WritableMap result = Arguments.createMap();
				result.putDouble("width", displayW);
				result.putDouble("height", displayH);
				result.putDouble("orientation", orientation);
				result.putString("previewUri", previewUri);
				result.putDouble("previewWidth", previewW);
				result.putDouble("previewHeight", previewH);
				result.putBoolean("isTempPreview", isTempPreview);
				promise.resolve(result);
			} catch (FileNotFoundException e) {
				promise.reject("ENOENT", "Image file does not exist", e);
			} catch (OutOfMemoryError e) {
				promise.reject("EOOM", "Out of memory while inspecting image", e);
			} catch (Exception e) {
				promise.reject("EDECODE", e.getMessage() != null ? e.getMessage() : "Failed to inspect image", e);
			}
		}, promise, false);
	}

	@Override
	public void cropImage(String uriString, ReadableMap options, Promise promise) {
		final double optLeft = options.getDouble("left");
		final double optTop = options.getDouble("top");
		final double optWidth = options.getDouble("width");
		final double optHeight = options.getDouble("height");
		final int rotationDeg = normalizeRotation(options.getDouble("rotation"));
		final boolean circular = options.getBoolean("circular");
		final String formatStr = options.getString("format") != null
			? options.getString("format").toLowerCase(Locale.US)
			: "jpeg";
		final double rawQuality = options.getDouble("quality");
		final double quality = Double.isFinite(rawQuality) ? rawQuality : 0.9;
		final double rawMaxOutputSize = options.getDouble("maxOutputSize");
		final double maxOutputSize = Double.isFinite(rawMaxOutputSize) ? rawMaxOutputSize : 0.0;

		submitTask(() -> {
			Bitmap regionBitmap = null;
			Bitmap outputBitmap = null;
			try {
				Uri sourceUri = parseUri(uriString);
				if (sourceUri == null || !sourceExistsIfFile(sourceUri)) {
					promise.reject("ENOENT", "Image file does not exist");
					return;
				}

				BitmapFactory.Options bounds = decodeBounds(sourceUri);
				int rawW = bounds.outWidth;
				int rawH = bounds.outHeight;
				if (rawW <= 0 || rawH <= 0) {
					promise.reject("EDECODE", "Failed to read image dimensions");
					return;
				}

				int orientation = readExifOrientation(sourceUri);
				float[] finalSize = new float[2];
				Matrix displayMatrix = buildDisplayMatrix(rawW, rawH, orientation, rotationDeg, finalSize);
				float finalW = finalSize[0];
				float finalH = finalSize[1];
				if (finalW <= 0 || finalH <= 0) {
					promise.reject("EDECODE", "Invalid image dimensions");
					return;
				}

				if (!Double.isFinite(optLeft) || !Double.isFinite(optTop)
					|| !Double.isFinite(optWidth) || !Double.isFinite(optHeight)
					|| optWidth <= 0.0 || optHeight <= 0.0) {
					promise.reject("EINVAL", "Invalid crop rectangle");
					return;
				}

				float cropLeft = Math.max(0f, (float) optLeft);
				float cropTop = Math.max(0f, (float) optTop);
				float cropRight = Math.min(finalW, (float) (optLeft + optWidth));
				float cropBottom = Math.min(finalH, (float) (optTop + optHeight));
				if (cropRight - cropLeft < 1f || cropBottom - cropTop < 1f) {
					promise.reject("EINVAL", "Crop rectangle is outside image bounds or empty");
					return;
				}
				RectF cropRect = new RectF(cropLeft, cropTop, cropRight, cropBottom);

				int outW = Math.max(1, Math.round(cropRect.width()));
				int outH = Math.max(1, Math.round(cropRect.height()));
				if (maxOutputSize > 0 && Math.max(outW, outH) > maxOutputSize) {
					double ratio = maxOutputSize / Math.max(outW, outH);
					outW = Math.max(1, (int) Math.round(outW * ratio));
					outH = Math.max(1, (int) Math.round(outH * ratio));
				}

				Matrix invMatrix = new Matrix();
				if (!displayMatrix.invert(invMatrix)) {
					promise.reject("ECROP", "Failed to invert image transform matrix");
					return;
				}
				RectF rawCropF = new RectF();
				invMatrix.mapRect(rawCropF, cropRect);

				int subLeft = Math.max(0, (int) Math.floor(rawCropF.left));
				int subTop = Math.max(0, (int) Math.floor(rawCropF.top));
				int subRight = Math.min(rawW, (int) Math.ceil(rawCropF.right));
				int subBottom = Math.min(rawH, (int) Math.ceil(rawCropF.bottom));
				if (subRight <= subLeft) {
					subRight = Math.min(rawW, subLeft + 1);
				}
				if (subBottom <= subTop) {
					subBottom = Math.min(rawH, subTop + 1);
				}
				Rect subRect = new Rect(subLeft, subTop, subRight, subBottom);

				int targetRawMax = Math.max(outW, outH);
				int regionSampleSize = computeInSampleSize(
					Math.max(subRect.width(), subRect.height()),
					targetRawMax
				);

				Rect decodedSourceRect = subRect;
				regionBitmap = decodeRegionSafely(sourceUri, subRect, regionSampleSize);
				if (regionBitmap == null) {
					// Fallback for formats unsupported by BitmapRegionDecoder
					int fullSampleSize = computeInSampleSize(
						Math.max(rawW, rawH),
						Math.max(targetRawMax, 2048)
					);
					BitmapFactory.Options fullOpts = new BitmapFactory.Options();
					fullOpts.inSampleSize = fullSampleSize;
					fullOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;
					regionBitmap = decodeBitmap(sourceUri, fullOpts);
					decodedSourceRect = new Rect(0, 0, rawW, rawH);
				}

				if (regionBitmap == null) {
					promise.reject("EDECODE", "Failed to decode image for cropping");
					return;
				}

				boolean isPNG = circular || "png".equals(formatStr);
				outputBitmap = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
				Canvas canvas = new Canvas(outputBitmap);

				if (!isPNG) {
					canvas.drawColor(Color.WHITE);
				}
				if (circular) {
					Path clipPath = new Path();
					clipPath.addOval(new RectF(0, 0, outW, outH), Path.Direction.CW);
					canvas.clipPath(clipPath);
				}

				float scaleBackX = (float) decodedSourceRect.width() / (float) regionBitmap.getWidth();
				float scaleBackY = (float) decodedSourceRect.height() / (float) regionBitmap.getHeight();

				Matrix drawMatrix = new Matrix();
				drawMatrix.postScale(scaleBackX, scaleBackY);
				drawMatrix.postTranslate(decodedSourceRect.left, decodedSourceRect.top);
				drawMatrix.postConcat(displayMatrix);
				drawMatrix.postTranslate(-cropRect.left, -cropRect.top);
				drawMatrix.postScale(outW / cropRect.width(), outH / cropRect.height());

				Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
				canvas.drawBitmap(regionBitmap, drawMatrix, paint);

				String ext = isPNG ? ".png" : ".jpg";
				File outputFile = createTempFile("crop-", ext);
				saveBitmap(outputBitmap, outputFile, isPNG, quality);

				WritableMap result = Arguments.createMap();
				result.putString("uri", Uri.fromFile(outputFile).toString());
				result.putDouble("width", outW);
				result.putDouble("height", outH);
				promise.resolve(result);
			} catch (FileNotFoundException e) {
				promise.reject("ENOENT", "Image file does not exist", e);
			} catch (OutOfMemoryError e) {
				promise.reject("EOOM", "Out of memory while cropping image", e);
			} catch (Exception e) {
				promise.reject("ECROP", e.getMessage() != null ? e.getMessage() : "Failed to crop image", e);
			} finally {
				if (regionBitmap != null) {
					regionBitmap.recycle();
				}
				if (outputBitmap != null) {
					outputBitmap.recycle();
				}
			}
		}, promise, false);
	}

	@Override
	public void cleanupTempFile(String uriString, Promise promise) {
		submitTask(() -> {
			try {
				Uri uri = parseUri(uriString);
				if (uri != null && "file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
					File tempDir = new File(getReactApplicationContext().getCacheDir(), TEMP_SUBDIR);
					File target = new File(uri.getPath());
					String dirCanonical = tempDir.getCanonicalPath() + File.separator;
					String targetCanonical = target.getCanonicalPath();
					if (targetCanonical.startsWith(dirCanonical) && target.exists()) {
						//noinspection ResultOfMethodCallIgnored
						target.delete();
					}
				}
			} catch (Exception ignored) {
				// Best-effort cleanup
			}
			promise.resolve(null);
		}, promise, true);
	}

	private boolean sourceExistsIfFile(Uri uri) {
		if (!"file".equalsIgnoreCase(uri.getScheme())) {
			return true;
		}
		String path = uri.getPath();
		return path != null && new File(path).exists();
	}

	@Nullable
	private Uri parseUri(@Nullable String uriString) {
		if (uriString == null || uriString.isEmpty()) {
			return null;
		}
		Uri parsed = Uri.parse(uriString);
		if (parsed.getScheme() == null) {
			return Uri.fromFile(new File(uriString));
		}
		return parsed;
	}

	private String normalizeUriString(Uri uri) {
		if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
			return Uri.fromFile(new File(uri.getPath())).toString();
		}
		return uri.toString();
	}

	@Nullable
	private InputStream openInputStream(Uri uri) throws IOException {
		String scheme = uri.getScheme();
		if (ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(scheme)
			|| ContentResolver.SCHEME_ANDROID_RESOURCE.equalsIgnoreCase(scheme)) {
			return getReactApplicationContext().getContentResolver().openInputStream(uri);
		}
		if ("file".equalsIgnoreCase(scheme) && uri.getPath() != null) {
			return new FileInputStream(new File(uri.getPath()));
		}
		return getReactApplicationContext().getContentResolver().openInputStream(uri);
	}

	private BitmapFactory.Options decodeBounds(Uri uri) throws IOException {
		BitmapFactory.Options options = new BitmapFactory.Options();
		options.inJustDecodeBounds = true;
		try (InputStream is = openInputStream(uri)) {
			if (is == null) {
				throw new IOException("Unable to open image stream");
			}
			BitmapFactory.decodeStream(is, null, options);
		}
		return options;
	}

	@Nullable
	private Bitmap decodeBitmap(Uri uri, BitmapFactory.Options options) throws IOException {
		try (InputStream is = openInputStream(uri)) {
			if (is == null) {
				return null;
			}
			return BitmapFactory.decodeStream(is, null, options);
		}
	}

	@Nullable
	private Bitmap decodeRegionSafely(Uri uri, Rect subRect, int inSampleSize) {
		BitmapRegionDecoder decoder = null;
		try (InputStream is = openInputStream(uri)) {
			if (is == null) {
				return null;
			}
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
				decoder = BitmapRegionDecoder.newInstance(is);
			} else {
				//noinspection deprecation
				decoder = BitmapRegionDecoder.newInstance(is, false);
			}
			if (decoder == null) {
				return null;
			}
			BitmapFactory.Options opts = new BitmapFactory.Options();
			opts.inSampleSize = inSampleSize;
			opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
			return decoder.decodeRegion(subRect, opts);
		} catch (Exception ignored) {
			return null;
		} finally {
			if (decoder != null) {
				decoder.recycle();
			}
		}
	}

	private int readExifOrientation(Uri uri) {
		try (InputStream is = openInputStream(uri)) {
			if (is == null) {
				return ExifInterface.ORIENTATION_NORMAL;
			}
			ExifInterface exif = new ExifInterface(is);
			int orientation = exif.getAttributeInt(
				ExifInterface.TAG_ORIENTATION,
				ExifInterface.ORIENTATION_NORMAL
			);
			if (orientation < ExifInterface.ORIENTATION_NORMAL
				|| orientation > ExifInterface.ORIENTATION_ROTATE_270) {
				return ExifInterface.ORIENTATION_NORMAL;
			}
			return orientation;
		} catch (Exception ignored) {
			return ExifInterface.ORIENTATION_NORMAL;
		}
	}

	private static int normalizeRotation(double rotation) {
		int snapped = (int) Math.round(rotation / 90.0) * 90;
		return ((snapped % 360) + 360) % 360;
	}

	private static Matrix buildDisplayMatrix(
		float rawW,
		float rawH,
		int orientation,
		int rotationDeg,
		float[] outFinalSize
	) {
		Matrix m = new Matrix();
		switch (orientation) {
			case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
				m.postScale(-1f, 1f);
				break;
			case ExifInterface.ORIENTATION_ROTATE_180:
				m.postRotate(180f);
				break;
			case ExifInterface.ORIENTATION_FLIP_VERTICAL:
				m.postScale(1f, -1f);
				break;
			case ExifInterface.ORIENTATION_TRANSPOSE:
				m.postScale(-1f, 1f);
				m.postRotate(-90f);
				break;
			case ExifInterface.ORIENTATION_ROTATE_90:
				m.postRotate(90f);
				break;
			case ExifInterface.ORIENTATION_TRANSVERSE:
				m.postScale(-1f, 1f);
				m.postRotate(90f);
				break;
			case ExifInterface.ORIENTATION_ROTATE_270:
				m.postRotate(-90f);
				break;
			case ExifInterface.ORIENTATION_NORMAL:
			default:
				break;
		}

		if (rotationDeg != 0) {
			m.postRotate(rotationDeg);
		}

		RectF mapped = new RectF();
		m.mapRect(mapped, new RectF(0f, 0f, rawW, rawH));
		m.postTranslate(-mapped.left, -mapped.top);

		outFinalSize[0] = Math.round(mapped.width());
		outFinalSize[1] = Math.round(mapped.height());
		return m;
	}

	private static int computeInSampleSize(int maxSourceDim, int targetMaxDim) {
		int inSampleSize = 1;
		if (targetMaxDim <= 0) {
			return 1;
		}
		while ((maxSourceDim / (inSampleSize * 2)) >= targetMaxDim) {
			inSampleSize *= 2;
		}
		return inSampleSize;
	}

	private File createTempFile(String prefix, String extension) throws IOException {
		File dir = new File(getReactApplicationContext().getCacheDir(), TEMP_SUBDIR);
		if (!dir.exists() && !dir.mkdirs()) {
			throw new IOException("Failed to create image crop cache directory");
		}
		return new File(dir, prefix + UUID.randomUUID().toString() + extension);
	}

	private static void saveBitmap(Bitmap bitmap, File file, boolean isPNG, double quality) throws IOException {
		Bitmap.CompressFormat format = isPNG ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG;
		int qualityInt = isPNG ? 100 : (int) Math.round(Math.max(5.0, Math.min(100.0, quality * 100.0)));
		try (FileOutputStream fos = new FileOutputStream(file)) {
			if (!bitmap.compress(format, qualityInt, fos)) {
				throw new IOException("Failed to encode bitmap");
			}
			fos.flush();
		}
	}
}
