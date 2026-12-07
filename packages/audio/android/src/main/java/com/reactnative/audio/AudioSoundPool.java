package com.reactnative.audio;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.SoundPool;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.modules.network.OkHttpClientProvider;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

final class AudioSoundPool {

	interface LoadCallback {
		void onSuccess();
		void onError(@NonNull AudioException error);
	}

	private static final class SoundEntry {
		final int sampleId;
		final int maxStreams;
		final Deque<Integer> recentStreamIds = new ArrayDeque<>();

		SoundEntry(int sampleId, int maxStreams) {
			this.sampleId = sampleId;
			this.maxStreams = maxStreams;
		}
	}

	private static final class PendingLoad {
		@NonNull
		final String soundId;
		final long loadToken;
		final int sampleId;
		final int maxStreams;
		@NonNull
		final LoadCallback callback;
		@Nullable
		final File tempFile;

		PendingLoad(
			@NonNull String soundId,
			long loadToken,
			int sampleId,
			int maxStreams,
			@NonNull LoadCallback callback,
			@Nullable File tempFile
		) {
			this.soundId = soundId;
			this.loadToken = loadToken;
			this.sampleId = sampleId;
			this.maxStreams = maxStreams;
			this.callback = callback;
			this.tempFile = tempFile;
		}
	}

	private final Context appContext;
	private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
	private final ConcurrentHashMap<String, SoundEntry> entries = new ConcurrentHashMap<>();

	// Never nest poolLock and loadLock to guarantee deadlock freedom.
	private final Object poolLock = new Object();
	private final Object loadLock = new Object();
	private final Map<Integer, PendingLoad> pendingLoads = new HashMap<>();
	private final Map<Integer, Integer> earlyCompletions = new HashMap<>();
	private final Map<String, Long> activeLoadTokens = new HashMap<>();
	private long nextLoadToken = 0L;

	@Nullable
	private SoundPool soundPool;
	private volatile boolean invalidated = false;

	AudioSoundPool(@NonNull Context context) {
		this.appContext = context.getApplicationContext();
	}

	@Nullable
	private SoundPool ensureSoundPoolLocked() {
		if (invalidated) {
			return null;
		}
		if (soundPool == null) {
			AudioAttributes attrs = new AudioAttributes.Builder()
				.setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
				.setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
				.build();
			SoundPool pool = new SoundPool.Builder()
				.setMaxStreams(16)
				.setAudioAttributes(attrs)
				.build();
			pool.setOnLoadCompleteListener((p, sampleId, status) -> handleLoadComplete(sampleId, status));
			soundPool = pool;
		}
		return soundPool;
	}

	private void unloadSampleSafe(int sampleId) {
		if (sampleId <= 0) {
			return;
		}
		synchronized (poolLock) {
			if (soundPool != null) {
				try {
					soundPool.unload(sampleId);
				} catch (Exception ignored) {
				}
			}
		}
	}

	private void handleLoadComplete(int sampleId, int status) {
		PendingLoad pending;
		boolean stale;
		synchronized (loadLock) {
			pending = pendingLoads.remove(sampleId);
			if (pending == null) {
				if (!invalidated) {
					earlyCompletions.put(sampleId, status);
				}
				return;
			}
			Long expectedToken = activeLoadTokens.get(pending.soundId);
			stale = invalidated || expectedToken == null || expectedToken != pending.loadToken;
			if (!stale) {
				activeLoadTokens.remove(pending.soundId);
			}
		}
		finishPendingLoad(pending, status, stale);
	}

	private void finishPendingLoad(@NonNull PendingLoad pending, int status, boolean stale) {
		if (pending.tempFile != null) {
			// SoundPool has decoded into memory (or failed); safe to remove temp download
			pending.tempFile.delete();
		}
		if (stale || invalidated) {
			unloadSampleSafe(pending.sampleId);
			pending.callback.onError(new AudioException("ECANCELLED", "Sound effect load cancelled"));
			return;
		}
		if (status != 0) {
			unloadSampleSafe(pending.sampleId);
			pending.callback.onError(new AudioException("EDECODER", "Failed to decode sound effect (status=" + status + ")"));
			return;
		}
		SoundEntry previous = entries.put(pending.soundId, new SoundEntry(pending.sampleId, pending.maxStreams));
		if (previous != null && previous.sampleId != pending.sampleId) {
			unloadSampleSafe(previous.sampleId);
		}
		pending.callback.onSuccess();
	}

	void load(
		@NonNull String soundId,
		@Nullable ReadableMap source,
		@Nullable ReadableMap options,
		@NonNull LoadCallback callback
	) {
		if (invalidated) {
			callback.onError(new AudioException("ECANCELLED", "Audio module invalidated"));
			return;
		}
		String rawUri = AudioUtils.optString(source, "uri");
		boolean isBundled = AudioUtils.optBool(source, "isBundledAsset", false);
		int maxStreams = Math.max(1, Math.min(16, AudioUtils.optInt(options, "maxStreams", 4)));

		AudioUtils.ResolvedSource resolved;
		try {
			resolved = AudioUtils.resolveSource(appContext, rawUri, isBundled);
		} catch (AudioException e) {
			callback.onError(e);
			return;
		}

		if (resolved.kind == AudioUtils.SourceKind.HTTP && !isBundled) {
			callback.onError(new AudioException("EINVAL", "SoundEffect only supports bundled assets or local files"));
			return;
		}

		final long loadToken;
		synchronized (loadLock) {
			if (invalidated) {
				callback.onError(new AudioException("ECANCELLED", "Audio module invalidated"));
				return;
			}
			loadToken = ++nextLoadToken;
			activeLoadTokens.put(soundId, loadToken);
		}

		try {
			ioExecutor.execute(() -> {
				if (isTokenCancelled(soundId, loadToken)) {
					callback.onError(new AudioException("ECANCELLED", "Sound effect load cancelled"));
					return;
				}

				File tempFile = null;
				if (resolved.kind == AudioUtils.SourceKind.HTTP) {
					if (resolved.uri == null) {
						clearLoadTokenIfCurrent(soundId, loadToken);
						callback.onError(new AudioException("EINVAL", "Bundled asset URL missing"));
						return;
					}
					try {
						tempFile = downloadBundledAssetToCache(resolved.uri.toString());
					} catch (AudioException ae) {
						clearLoadTokenIfCurrent(soundId, loadToken);
						callback.onError(ae);
						return;
					}
					if (isTokenCancelled(soundId, loadToken)) {
						tempFile.delete();
						callback.onError(new AudioException("ECANCELLED", "Sound effect load cancelled"));
						return;
					}
				}

				int sampleId = 0;
				try {
					synchronized (poolLock) {
						SoundPool pool = ensureSoundPoolLocked();
						if (pool == null) {
							throw new AudioException("ECANCELLED", "Audio module invalidated");
						}
						switch (resolved.kind) {
							case FILE:
								if (resolved.file == null) {
									throw new AudioException("ENOENT", "Sound effect file not found");
								}
								sampleId = pool.load(resolved.file.getAbsolutePath(), 1);
								break;
							case RAW_RES:
								sampleId = pool.load(appContext, resolved.rawResId, 1);
								break;
							case ASSET:
								if (resolved.assetPath == null) {
									throw new AudioException("ENOENT", "Asset path missing");
								}
								try (AssetFileDescriptor afd = appContext.getAssets().openFd(resolved.assetPath)) {
									sampleId = pool.load(afd, 1);
								}
								break;
							case CONTENT:
								if (resolved.uri == null) {
									throw new AudioException("EINVAL", "Content URI missing");
								}
								try (AssetFileDescriptor afd = appContext.getContentResolver().openAssetFileDescriptor(resolved.uri, "r")) {
									if (afd == null) {
										throw new AudioException("ENOENT", "Unable to open content URI");
									}
									sampleId = pool.load(afd, 1);
								}
								break;
							case HTTP:
								sampleId = pool.load(tempFile.getAbsolutePath(), 1);
								break;
						}
					}
				} catch (AudioException ae) {
					if (tempFile != null) {
						tempFile.delete();
					}
					clearLoadTokenIfCurrent(soundId, loadToken);
					callback.onError(ae);
					return;
				} catch (FileNotFoundException e) {
					if (tempFile != null) {
						tempFile.delete();
					}
					clearLoadTokenIfCurrent(soundId, loadToken);
					callback.onError(new AudioException("ENOENT", e.getMessage() != null ? e.getMessage() : "Sound effect resource not found", e));
					return;
				} catch (SecurityException e) {
					if (tempFile != null) {
						tempFile.delete();
					}
					clearLoadTokenIfCurrent(soundId, loadToken);
					callback.onError(new AudioException("EPERMISSION", e.getMessage() != null ? e.getMessage() : "Permission denied reading sound effect", e));
					return;
				} catch (Exception e) {
					if (tempFile != null) {
						tempFile.delete();
					}
					clearLoadTokenIfCurrent(soundId, loadToken);
					callback.onError(new AudioException("EIO", e.getMessage() != null ? e.getMessage() : "Failed to load sound effect", e));
					return;
				}

				if (sampleId == 0) {
					if (tempFile != null) {
						tempFile.delete();
					}
					clearLoadTokenIfCurrent(soundId, loadToken);
					callback.onError(new AudioException("EDECODER", "SoundPool returned invalid sampleId"));
					return;
				}

				PendingLoad pending = new PendingLoad(soundId, loadToken, sampleId, maxStreams, callback, tempFile);
				Integer earlyStatus;
				boolean stale;
				synchronized (loadLock) {
					Long expectedToken = activeLoadTokens.get(soundId);
					stale = invalidated || expectedToken == null || expectedToken != loadToken;
					earlyStatus = earlyCompletions.remove(sampleId);
					if (earlyStatus != null) {
						if (!stale) {
							activeLoadTokens.remove(soundId);
						}
					} else if (!stale) {
						pendingLoads.put(sampleId, pending);
						return;
					}
				}

				if (earlyStatus != null) {
					finishPendingLoad(pending, earlyStatus, stale);
				} else {
					// Cancelled before pendingLoads insertion
					finishPendingLoad(pending, 0, true);
				}
			});
		} catch (RejectedExecutionException e) {
			clearLoadTokenIfCurrent(soundId, loadToken);
			callback.onError(new AudioException("ECANCELLED", "Audio module invalidated"));
		}
	}

	private boolean isTokenCancelled(@NonNull String soundId, long loadToken) {
		synchronized (loadLock) {
			Long expected = activeLoadTokens.get(soundId);
			return invalidated || expected == null || expected != loadToken;
		}
	}

	private void clearLoadTokenIfCurrent(@NonNull String soundId, long loadToken) {
		synchronized (loadLock) {
			Long expected = activeLoadTokens.get(soundId);
			if (expected != null && expected == loadToken) {
				activeLoadTokens.remove(soundId);
			}
		}
	}

	@NonNull
	private File downloadBundledAssetToCache(@NonNull String url) throws AudioException {
		OkHttpClient client = OkHttpClientProvider.getOkHttpClient();
		Request req = new Request.Builder().url(url).build();
		File dir = new File(appContext.getCacheDir(), "sdcx_audio_sfx");
		if (!dir.exists()) {
			dir.mkdirs();
		}
		File out = new File(dir, "sfx_" + UUID.randomUUID().toString().replace("-", "") + ".tmp");
		try (Response res = client.newCall(req).execute()) {
			if (!res.isSuccessful()) {
				throw new AudioException("ENETWORK", "HTTP " + res.code() + " loading bundled sound asset");
			}
			ResponseBody body = res.body();
			if (body == null) {
				throw new AudioException("ENETWORK", "Empty response loading bundled sound asset");
			}
			try (InputStream in = body.byteStream(); FileOutputStream fos = new FileOutputStream(out)) {
				byte[] buf = new byte[16384];
				int read;
				while ((read = in.read(buf)) != -1) {
					fos.write(buf, 0, read);
				}
				fos.flush();
			}
			return out;
		} catch (AudioException ae) {
			out.delete();
			throw ae;
		} catch (Exception e) {
			out.delete();
			throw new AudioException("ENETWORK", e.getMessage() != null ? e.getMessage() : "Failed to download bundled sound asset", e);
		}
	}

	double play(@NonNull String soundId, double volume, double rate, boolean loop) {
		if (invalidated) {
			return 0.0;
		}
		SoundEntry entry = entries.get(soundId);
		if (entry == null) {
			return 0.0;
		}
		float vol = (float) Math.max(0.0, Math.min(1.0, volume));
		float spd = (float) Math.max(0.5, Math.min(2.0, rate));
		int loopFlag = loop ? -1 : 0;

		synchronized (poolLock) {
			SoundPool pool = soundPool;
			if (invalidated || pool == null) {
				return 0.0;
			}
			synchronized (entry) {
				while (entry.recentStreamIds.size() >= entry.maxStreams) {
					Integer oldest = entry.recentStreamIds.pollFirst();
					if (oldest != null) {
						pool.stop(oldest);
					}
				}
				int streamId = pool.play(entry.sampleId, vol, vol, 1, loopFlag, spd);
				if (streamId > 0) {
					entry.recentStreamIds.addLast(streamId);
				}
				return streamId;
			}
		}
	}

	void stop(@NonNull String soundId, double streamId) {
		SoundEntry entry = entries.get(soundId);
		if (entry == null) {
			return;
		}
		synchronized (poolLock) {
			SoundPool pool = soundPool;
			if (pool == null) {
				return;
			}
			synchronized (entry) {
				if (streamId > 0) {
					int sid = (int) Math.round(streamId);
					pool.stop(sid);
					entry.recentStreamIds.remove(sid);
				} else {
					while (!entry.recentStreamIds.isEmpty()) {
						Integer sid = entry.recentStreamIds.pollFirst();
						if (sid != null) {
							pool.stop(sid);
						}
					}
				}
			}
		}
	}

	void unload(@NonNull String soundId) {
		synchronized (loadLock) {
			activeLoadTokens.remove(soundId);
		}
		SoundEntry entry = entries.remove(soundId);
		if (entry == null) {
			return;
		}
		synchronized (poolLock) {
			SoundPool pool = soundPool;
			if (pool != null) {
				synchronized (entry) {
					while (!entry.recentStreamIds.isEmpty()) {
						Integer sid = entry.recentStreamIds.pollFirst();
						if (sid != null) {
							pool.stop(sid);
						}
					}
				}
				pool.unload(entry.sampleId);
			}
		}
	}

	void invalidate() {
		invalidated = true;
		List<PendingLoad> cancelledLoads;
		synchronized (loadLock) {
			cancelledLoads = new ArrayList<>(pendingLoads.values());
			pendingLoads.clear();
			earlyCompletions.clear();
			activeLoadTokens.clear();
		}
		entries.clear();
		synchronized (poolLock) {
			if (soundPool != null) {
				try {
					soundPool.release();
				} catch (Exception ignored) {
				}
				soundPool = null;
			}
		}
		ioExecutor.shutdownNow();
		for (PendingLoad p : cancelledLoads) {
			if (p.tempFile != null) {
				p.tempFile.delete();
			}
			p.callback.onError(new AudioException("ECANCELLED", "Audio module invalidated"));
		}
	}
}
