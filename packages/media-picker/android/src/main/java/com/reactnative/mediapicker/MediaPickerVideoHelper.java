package com.reactnative.mediapicker;

import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileOutputStream;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

final class MediaPickerVideoHelper {

	static final class VideoConfig {
		final boolean includeThumbnail;
		final int thumbnailMaxSize;

		VideoConfig(boolean includeThumbnail, int thumbnailMaxSize) {
			this.includeThumbnail = includeThumbnail;
			this.thumbnailMaxSize = Math.max(1, thumbnailMaxSize);
		}
	}

	private MediaPickerVideoHelper() {
	}

	static WritableMap processVideoFile(
		@NonNull File stagedFile,
		@NonNull File sessionDir,
		@NonNull String mimeType,
		@Nullable Long fallbackCreationTimeMs,
		@Nullable String assetId,
		@NonNull VideoConfig config,
		@Nullable Set<String> usedNames
	) throws MediaPickerException {
		int width = 0;
		int height = 0;
		double durationSec = 0.0;
		long bitrate = 0L;
		Long metadataCreationTimeMs = null;

		File thumbFile = null;
		int thumbWidth = 0;
		int thumbHeight = 0;

		MediaMetadataRetriever retriever = new MediaMetadataRetriever();
		try {
			retriever.setDataSource(stagedFile.getAbsolutePath());

			int rawW = parseIntSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
			int rawH = parseIntSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
			if (rawW <= 0 || rawH <= 0) {
				throw new MediaPickerException("EUNSUPPORTED", "Selected video contains no readable video track.");
			}
			int rotation = Math.floorMod(
				parseIntSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)),
				360
			);
			boolean swapAxes = rotation == 90 || rotation == 270;
			width = swapAxes ? rawH : rawW;
			height = swapAxes ? rawW : rawH;

			long durationMs = parseLongSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
			if (durationMs > 0L) {
				durationSec = durationMs / 1000.0;
			}

			bitrate = parseLongSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE));
			metadataCreationTimeMs = parseVideoDateMs(
				retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE)
			);

			if (config.includeThumbnail) {
				Bitmap frame = null;
				Bitmap scaled = null;
				File candidateThumb = null;
				try {
					int maxDim = config.thumbnailMaxSize;
					if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
						frame = retriever.getScaledFrameAtTime(
							0L,
							MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
							maxDim,
							maxDim
						);
					} else {
						frame = retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
					}
					if (frame != null) {
						Bitmap toSave = frame;
						int fw = frame.getWidth();
						int fh = frame.getHeight();
						if (Math.max(fw, fh) > maxDim) {
							double ratio = (double) maxDim / (double) Math.max(fw, fh);
							int tw = Math.max(1, (int) Math.floor(fw * ratio));
							int th = Math.max(1, (int) Math.floor(fh * ratio));
							scaled = Bitmap.createScaledBitmap(frame, tw, th, true);
							toSave = scaled;
						}
						String stem = MediaPickerFileHelper.getStem(stagedFile.getName());
						if (stem.isEmpty()) {
							stem = "video";
						}
						String thumbName = MediaPickerFileHelper.deduplicateFilename(
							MediaPickerFileHelper.sanitizeFilename(stem + "_thumb.jpg", "video_thumb.jpg"),
							usedNames
						);
						candidateThumb = new File(sessionDir, thumbName);
						boolean compressed;
						try (FileOutputStream fos = new FileOutputStream(candidateThumb)) {
							compressed = toSave.compress(Bitmap.CompressFormat.JPEG, 82, fos);
							if (compressed) {
								fos.flush();
							}
						}
						if (compressed) {
							thumbFile = candidateThumb;
							thumbWidth = toSave.getWidth();
							thumbHeight = toSave.getHeight();
						} else {
							MediaPickerFileHelper.deleteRecursively(candidateThumb);
						}
					}
				} catch (Exception ignored) {
					if (thumbFile == null) {
						MediaPickerFileHelper.deleteRecursively(candidateThumb);
					}
				} finally {
					if (scaled != null && scaled != frame) {
						scaled.recycle();
					}
					if (frame != null) {
						frame.recycle();
					}
				}
			}
		} catch (MediaPickerException e) {
			throw e;
		} catch (Exception e) {
			throw new MediaPickerException("EUNSUPPORTED", "Failed to inspect video metadata: " + e.getMessage(), e);
		} finally {
			try {
				retriever.release();
			} catch (Exception ignored) {
				// Ignore release errors
			}
		}

		WritableMap result = Arguments.createMap();
		result.putString("uri", Uri.fromFile(stagedFile).toString());
		result.putString("path", stagedFile.getAbsolutePath());
		result.putString("mediaType", "video");
		result.putString("mimeType", mimeType);
		result.putString("fileName", stagedFile.getName());
		result.putDouble("fileSize", (double) stagedFile.length());
		result.putDouble("width", width);
		result.putDouble("height", height);
		result.putDouble("duration", durationSec);
		if (bitrate > 0L) {
			result.putDouble("bitrate", (double) bitrate);
		}
		if (thumbFile != null) {
			result.putString("thumbnailUri", Uri.fromFile(thumbFile).toString());
			result.putDouble("thumbnailWidth", thumbWidth);
			result.putDouble("thumbnailHeight", thumbHeight);
		}
		Long creationTime = metadataCreationTimeMs != null ? metadataCreationTimeMs : fallbackCreationTimeMs;
		if (creationTime != null && creationTime > 0L) {
			result.putDouble("creationTime", (double) creationTime);
		}
		if (assetId != null && !assetId.isEmpty()) {
			result.putString("assetId", assetId);
		}
		return result;
	}

	private static int parseIntSafe(@Nullable String value) {
		if (value == null || value.isEmpty()) {
			return 0;
		}
		try {
			return Integer.parseInt(value.trim());
		} catch (NumberFormatException ignored) {
			return 0;
		}
	}

	private static long parseLongSafe(@Nullable String value) {
		if (value == null || value.isEmpty()) {
			return 0L;
		}
		try {
			return Long.parseLong(value.trim());
		} catch (NumberFormatException ignored) {
			return 0L;
		}
	}

	@Nullable
	private static Long parseVideoDateMs(@Nullable String raw) {
		if (raw == null || raw.trim().isEmpty()) {
			return null;
		}
		String trimmed = raw.trim();
		String[] patterns = new String[]{
			"yyyyMMdd'T'HHmmss.SSS'Z'",
			"yyyyMMdd'T'HHmmss'Z'",
			"yyyy-MM-dd'T'HH:mm:ss'Z'",
		};
		for (String pattern : patterns) {
			try {
				SimpleDateFormat sdf = new SimpleDateFormat(pattern, Locale.US);
				sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
				Date parsed = sdf.parse(trimmed);
				if (parsed != null) {
					return parsed.getTime();
				}
			} catch (ParseException ignored) {
				// Try next format
			}
		}
		return null;
	}
}
