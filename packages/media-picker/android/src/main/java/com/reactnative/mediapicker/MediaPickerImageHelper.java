package com.reactnative.mediapicker;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.media.ExifInterface;
import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Set;

final class MediaPickerImageHelper {

	static final class ImageConfig {
		final int maxWidth;
		final int maxHeight;
		final double quality;
		final boolean normalizeOrientation;
		final boolean convertHeicToJpeg;

		ImageConfig(
			int maxWidth,
			int maxHeight,
			double quality,
			boolean normalizeOrientation,
			boolean convertHeicToJpeg
		) {
			this.maxWidth = Math.max(0, maxWidth);
			this.maxHeight = Math.max(0, maxHeight);
			this.quality = Math.max(0.05, Math.min(1.0, quality));
			this.normalizeOrientation = normalizeOrientation;
			this.convertHeicToJpeg = convertHeicToJpeg;
		}
	}

	private MediaPickerImageHelper() {
	}

	static WritableMap processImageFile(
		@NonNull File stagedFile,
		@NonNull File sessionDir,
		@NonNull String mimeType,
		@Nullable Long fallbackCreationTimeMs,
		@Nullable String assetId,
		@NonNull ImageConfig config,
		@Nullable Set<String> usedNames
	) throws MediaPickerException {
		BitmapFactory.Options bounds = new BitmapFactory.Options();
		bounds.inJustDecodeBounds = true;
		BitmapFactory.decodeFile(stagedFile.getAbsolutePath(), bounds);

		int rawW = bounds.outWidth;
		int rawH = bounds.outHeight;
		if (rawW <= 0 || rawH <= 0) {
			throw new MediaPickerException("EUNSUPPORTED", "Failed to read image dimensions.");
		}

		String resolvedMime = (bounds.outMimeType != null && !bounds.outMimeType.isEmpty())
			? bounds.outMimeType.toLowerCase(Locale.US)
			: mimeType.toLowerCase(Locale.US);

		int exifOrientation = ExifInterface.ORIENTATION_NORMAL;
		Long exifTimeMs = null;
		try (FileInputStream fis = new FileInputStream(stagedFile)) {
			ExifInterface exif = new ExifInterface(fis);
			int rawOri = exif.getAttributeInt(
				ExifInterface.TAG_ORIENTATION,
				ExifInterface.ORIENTATION_NORMAL
			);
			if (rawOri >= ExifInterface.ORIENTATION_NORMAL && rawOri <= ExifInterface.ORIENTATION_ROTATE_270) {
				exifOrientation = rawOri;
			}
			String dateOriginal = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
			if (dateOriginal == null || dateOriginal.isEmpty()) {
				dateOriginal = exif.getAttribute(ExifInterface.TAG_DATETIME);
			}
			exifTimeMs = parseExifDateMs(dateOriginal);
		} catch (Exception ignored) {
			// Non-EXIF format (e.g. PNG/GIF/WebP)
		}

		boolean swapAxes = exifOrientation >= ExifInterface.ORIENTATION_TRANSPOSE
			&& exifOrientation <= ExifInterface.ORIENTATION_ROTATE_270;
		int displayW = swapAxes ? rawH : rawW;
		int displayH = swapAxes ? rawW : rawH;

		double scale = 1.0;
		if (config.maxWidth > 0 && displayW > config.maxWidth) {
			scale = Math.min(scale, (double) config.maxWidth / (double) displayW);
		}
		if (config.maxHeight > 0 && displayH > config.maxHeight) {
			scale = Math.min(scale, (double) config.maxHeight / (double) displayH);
		}
		boolean needsResize = scale < 1.0;
		int targetW = displayW;
		int targetH = displayH;
		if (needsResize) {
			targetW = Math.max(1, (int) Math.floor(displayW * scale));
			targetH = Math.max(1, (int) Math.floor(displayH * scale));
			if (config.maxWidth > 0) {
				targetW = Math.min(targetW, config.maxWidth);
			}
			if (config.maxHeight > 0) {
				targetH = Math.min(targetH, config.maxHeight);
			}
		}

		boolean isAnimated = isAnimatedImage(stagedFile, resolvedMime);
		boolean isHeic = MediaPickerFileHelper.isHeicMimeOrExt(resolvedMime, stagedFile.getName());
		boolean needsHeicConvert = config.convertHeicToJpeg && isHeic;
		boolean needsOrientationBake = config.normalizeOrientation
			&& exifOrientation != ExifInterface.ORIENTATION_NORMAL;
		boolean shouldReencode = needsResize || (!isAnimated && (needsHeicConvert || needsOrientationBake));

		File finalFile = stagedFile;
		String finalMime = resolvedMime;
		int finalW = displayW;
		int finalH = displayH;
		int finalOrientation = exifOrientation;

		if (shouldReencode) {
			int reqRawW = swapAxes ? targetH : targetW;
			int reqRawH = swapAxes ? targetW : targetH;
			int sampleSize = computeInSampleSize(rawW, rawH, reqRawW, reqRawH);

			BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
			decodeOpts.inSampleSize = sampleSize;
			decodeOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;

			Bitmap sampled = BitmapFactory.decodeFile(stagedFile.getAbsolutePath(), decodeOpts);
			if (sampled == null) {
				throw new MediaPickerException("EFAILED", "Failed to decode image for processing.");
			}

			Bitmap outputBitmap = null;
			File outputFile = null;
			try {
				float[] orientedSize = new float[2];
				Matrix displayMatrix = buildDisplayMatrix(
					sampled.getWidth(),
					sampled.getHeight(),
					exifOrientation,
					orientedSize
				);
				float sx = (float) targetW / Math.max(1f, orientedSize[0]);
				float sy = (float) targetH / Math.max(1f, orientedSize[1]);
				displayMatrix.postScale(sx, sy);

				boolean preservePNG = !needsHeicConvert
					&& ("image/png".equals(resolvedMime)
						|| "image/webp".equals(resolvedMime)
						|| "image/gif".equals(resolvedMime))
					&& sampled.hasAlpha();

				outputBitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888);
				Canvas canvas = new Canvas(outputBitmap);
				if (!preservePNG) {
					canvas.drawColor(Color.WHITE);
				}
				Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
				canvas.drawBitmap(sampled, displayMatrix, paint);

				String ext = preservePNG ? "png" : "jpg";
				String stem = MediaPickerFileHelper.getStem(stagedFile.getName());
				if (stem.isEmpty()) {
					stem = "image";
				}
				String proposedName = stem + "." + ext;
				String uniqueName;
				if (proposedName.equalsIgnoreCase(stagedFile.getName())) {
					uniqueName = MediaPickerFileHelper.deduplicateFilename(stem + "_out." + ext, usedNames);
				} else {
					uniqueName = MediaPickerFileHelper.deduplicateFilename(proposedName, usedNames);
				}
				outputFile = new File(sessionDir, uniqueName);
				saveBitmap(outputBitmap, outputFile, preservePNG, config.quality);

				//noinspection ResultOfMethodCallIgnored
				stagedFile.delete();
				finalFile = outputFile;
				finalMime = preservePNG ? "image/png" : "image/jpeg";
				finalW = targetW;
				finalH = targetH;
				finalOrientation = ExifInterface.ORIENTATION_NORMAL;
			} catch (IOException e) {
				MediaPickerFileHelper.deleteRecursively(outputFile);
				throw new MediaPickerException("EFAILED", "Failed to encode processed image: " + e.getMessage(), e);
			} finally {
				sampled.recycle();
				if (outputBitmap != null) {
					outputBitmap.recycle();
				}
			}
		}

		WritableMap result = Arguments.createMap();
		result.putString("uri", Uri.fromFile(finalFile).toString());
		result.putString("path", finalFile.getAbsolutePath());
		result.putString("mediaType", "photo");
		result.putString("mimeType", finalMime);
		result.putString("fileName", finalFile.getName());
		result.putDouble("fileSize", (double) finalFile.length());
		result.putDouble("width", finalW);
		result.putDouble("height", finalH);
		result.putDouble("exifOrientation", finalOrientation);

		Long creationTime = exifTimeMs != null ? exifTimeMs : fallbackCreationTimeMs;
		if (creationTime != null && creationTime > 0L) {
			result.putDouble("creationTime", (double) creationTime);
		}
		if (assetId != null && !assetId.isEmpty()) {
			result.putString("assetId", assetId);
		}
		return result;
	}

	private static boolean isAnimatedImage(@NonNull File file, @NonNull String mimeType) {
		if ("image/gif".equalsIgnoreCase(mimeType)) {
			return true;
		}
		if ("image/webp".equalsIgnoreCase(mimeType)) {
			byte[] header = new byte[64];
			try (FileInputStream fis = new FileInputStream(file)) {
				int read = fis.read(header);
				if (read >= 21 && header[12] == 'V' && header[13] == 'P' && header[14] == '8' && header[15] == 'X') {
					// Bit 1 (0x02) of VP8X flags byte indicates animated WebP
					return (header[20] & 0x02) != 0;
				}
			} catch (Exception ignored) {
				return false;
			}
		}
		return false;
	}

	@Nullable
	private static Long parseExifDateMs(@Nullable String dateStr) {
		if (dateStr == null || dateStr.trim().isEmpty()) {
			return null;
		}
		try {
			SimpleDateFormat sdf = new SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US);
			Date parsed = sdf.parse(dateStr.trim());
			return parsed != null ? parsed.getTime() : null;
		} catch (ParseException ignored) {
			return null;
		}
	}

	private static int computeInSampleSize(int width, int height, int reqWidth, int reqHeight) {
		int inSampleSize = 1;
		if (reqWidth <= 0 || reqHeight <= 0) {
			return 1;
		}
		while ((width / (inSampleSize * 2)) >= reqWidth && (height / (inSampleSize * 2)) >= reqHeight) {
			inSampleSize *= 2;
		}
		return inSampleSize;
	}

	private static Matrix buildDisplayMatrix(
		float rawW,
		float rawH,
		int orientation,
		float[] outSize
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
		RectF mapped = new RectF();
		m.mapRect(mapped, new RectF(0f, 0f, rawW, rawH));
		m.postTranslate(-mapped.left, -mapped.top);
		outSize[0] = Math.round(mapped.width());
		outSize[1] = Math.round(mapped.height());
		return m;
	}

	private static void saveBitmap(
		@NonNull Bitmap bitmap,
		@NonNull File file,
		boolean isPNG,
		double quality
	) throws IOException {
		Bitmap.CompressFormat format = isPNG ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG;
		int qualityInt = isPNG ? 100 : (int) Math.round(Math.max(5.0, Math.min(100.0, quality * 100.0)));
		try (FileOutputStream fos = new FileOutputStream(file)) {
			if (!bitmap.compress(format, qualityInt, fos)) {
				throw new IOException("Bitmap.compress returned false");
			}
			fos.flush();
		}
	}
}
