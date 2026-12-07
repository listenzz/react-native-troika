package com.reactnative.audio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.modules.network.OkHttpClientProvider;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

final class AudioNowPlayingManager {

	private static final String CHANNEL_ID = "sdcx_audio_playback";
	private static final int MAX_ARTWORK_DIM = 512;
	private static final int MAX_ARTWORK_BYTES = 10 * 1024 * 1024; // 10 MB

	private static volatile WeakReference<AudioNowPlayingManager> activeInstanceRef = new WeakReference<>(null);

	@Nullable
	static AudioNowPlayingManager getActiveInstance() {
		return activeInstanceRef.get();
	}

	@NonNull
	static Notification buildFallbackNotification(@NonNull Context context) {
		ensureNotificationChannelStatic(context);
		Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
			? new Notification.Builder(context, CHANNEL_ID)
			: createLegacyNotificationBuilderStatic(context);
		return builder
			.setSmallIcon(R.drawable.sdcx_audio_ic_notification)
			.setContentTitle("Audio")
			.setOnlyAlertOnce(true)
			.build();
	}

	@SuppressWarnings("deprecation")
	private static Notification.Builder createLegacyNotificationBuilderStatic(@NonNull Context context) {
		return new Notification.Builder(context);
	}

	private static void ensureNotificationChannelStatic(@NonNull Context context) {
		if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
			return;
		}
		NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
		if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) {
			return;
		}
		NotificationChannel channel = new NotificationChannel(
			CHANNEL_ID,
			"Audio Playback",
			NotificationManager.IMPORTANCE_LOW
		);
		channel.setDescription("Media playback controls");
		channel.setShowBadge(false);
		nm.createNotificationChannel(channel);
	}

	interface RemoteCommandListener {
		void onRemoteCommand(
			@NonNull String playerId,
			@NonNull String command,
			double position,
			double interval
		);
	}

	private final Context appContext;
	private final RemoteCommandListener remoteListener;
	private final Handler mainHandler = new Handler(Looper.getMainLooper());
	private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();

	@Nullable
	private MediaSession mediaSession;
	@Nullable
	private AudioPlayerInstance boundPlayer;
	@Nullable
	private String activePlayerId;

	@NonNull
	private String title = "";
	@NonNull
	private String artist = "";
	@NonNull
	private String album = "";
	@NonNull
	private String artworkUri = "";
	private boolean hasExplicitDuration = false;
	private double explicitDuration = 0.0;

	@NonNull
	private Set<String> capabilities = new HashSet<>();
	private double skipInterval = 15.0;
	private boolean autoHandleCommands = true;
	@NonNull
	private String androidSmallIcon = "";

	@Nullable
	private Bitmap cachedArtwork;
	@Nullable
	private String cachedArtworkKey;
	private boolean hostInForeground = true;
	private boolean invalidated = false;

	private boolean lastNotifiedPlaying = false;
	private boolean lastNotifiedLoaded = false;
	private long lastNotifiedDurationMs = -1L;
	private float lastNotifiedRate = 1.0f;
	private long lastSessionSyncElapsedMs = 0L;
	private double lastSessionSyncPosSec = -1.0;

	AudioNowPlayingManager(
		@NonNull Context context,
		@NonNull RemoteCommandListener remoteListener
	) {
		this.appContext = context.getApplicationContext();
		this.remoteListener = remoteListener;
		activeInstanceRef = new WeakReference<>(this);
	}

	boolean isActive() {
		return !invalidated && activePlayerId != null && mediaSession != null;
	}

	void setHostInForeground(boolean foreground) {
		this.hostInForeground = foreground;
	}

	void setNowPlaying(
		@NonNull AudioPlayerInstance player,
		@Nullable ReadableMap metadata,
		@Nullable ReadableMap options
	) {
		if (invalidated) {
			return;
		}
		activeInstanceRef = new WeakReference<>(this);
		boundPlayer = player;
		activePlayerId = player.getPlayerId();

		String nextTitle = AudioUtils.optString(metadata, "title");
		String nextArtist = AudioUtils.optString(metadata, "artist");
		String nextAlbum = AudioUtils.optString(metadata, "album");
		String nextArtwork = AudioUtils.optString(metadata, "artwork");
		title = nextTitle != null ? nextTitle : "";
		artist = nextArtist != null ? nextArtist : "";
		album = nextAlbum != null ? nextAlbum : "";
		artworkUri = nextArtwork != null ? nextArtwork.trim() : "";

		double dur = AudioUtils.optDouble(metadata, "duration", -1.0);
		hasExplicitDuration = dur > 0.0;
		explicitDuration = hasExplicitDuration ? dur : 0.0;

		Set<String> caps = new HashSet<>();
		if (options != null && options.hasKey("capabilities") && !options.isNull("capabilities")) {
			ReadableArray arr = options.getArray("capabilities");
			if (arr != null) {
				for (int i = 0; i < arr.size(); i++) {
					String c = arr.getString(i);
					if (!TextUtils.isEmpty(c)) {
						caps.add(c);
					}
				}
			}
		} else {
			caps.add("play");
			caps.add("pause");
			caps.add("togglePlayPause");
			caps.add("seek");
		}
		capabilities = caps;
		skipInterval = Math.max(1.0, Math.min(300.0, AudioUtils.optDouble(options, "skipInterval", 15.0)));
		autoHandleCommands = AudioUtils.optBool(options, "autoHandleCommands", true);
		String iconName = AudioUtils.optString(options, "androidSmallIcon");
		androidSmallIcon = iconName != null ? iconName.trim() : "";

		ensureMediaSession();
		lastSessionSyncElapsedMs = 0L;
		lastSessionSyncPosSec = -1.0;
		syncMediaSession(player);
		updateServiceOrNotification();
		loadArtworkAsync(artworkUri);
	}

	void syncWithPlayer(@NonNull AudioPlayerInstance player) {
		if (invalidated || activePlayerId == null || !activePlayerId.equals(player.getPlayerId())) {
			return;
		}
		boundPlayer = player;
		boolean playing = player.isPlaying();
		boolean loaded = player.isLoaded();
		double durationSec = hasExplicitDuration ? explicitDuration : player.getDuration();
		long durationMs = durationSec > 0.0 ? Math.round(durationSec * 1000.0) : -1L;
		float rate = player.getRate();

		boolean playingChanged = playing != lastNotifiedPlaying;
		boolean stateChanged = playingChanged
			|| loaded != lastNotifiedLoaded
			|| Math.abs(rate - lastNotifiedRate) > 0.001f
			|| Math.abs(durationMs - lastNotifiedDurationMs) > 500L;

		long now = android.os.SystemClock.elapsedRealtime();
		double expectedPos = lastSessionSyncPosSec;
		if (lastSessionSyncPosSec >= 0.0 && lastNotifiedPlaying && lastSessionSyncElapsedMs > 0L) {
			expectedPos += ((now - lastSessionSyncElapsedMs) / 1000.0) * lastNotifiedRate;
		}
		boolean positionJumped = lastSessionSyncPosSec < 0.0
			|| Math.abs(player.getCurrentTime() - expectedPos) > 1.25;

		if (stateChanged || positionJumped) {
			syncMediaSession(player);
		}
		if (playingChanged) {
			updateServiceOrNotification();
		}
	}

	void clearIfOwnedBy(@NonNull String playerId) {
		if (playerId.equals(activePlayerId)) {
			clear();
		}
	}

	void clear() {
		boundPlayer = null;
		activePlayerId = null;
		title = "";
		artist = "";
		album = "";
		artworkUri = "";
		hasExplicitDuration = false;
		explicitDuration = 0.0;
		capabilities.clear();

		if (mediaSession != null) {
			try {
				mediaSession.setActive(false);
				mediaSession.release();
			} catch (Exception ignored) {
			}
			mediaSession = null;
		}

		stopPlaybackService();
	}

	void invalidate() {
		if (invalidated) {
			return;
		}
		invalidated = true;
		clear();
		if (activeInstanceRef.get() == this) {
			activeInstanceRef.clear();
		}
		cachedArtwork = null;
		cachedArtworkKey = null;
		artworkExecutor.shutdownNow();
	}

	void handleServiceCommand(@NonNull String command) {
		if (Looper.myLooper() == Looper.getMainLooper()) {
			handleCommand(command, -1.0);
		} else {
			mainHandler.post(() -> handleCommand(command, -1.0));
		}
	}

	void handleTaskRemoved() {
		Runnable stopAction = () -> {
			if (invalidated) {
				return;
			}
			AudioPlayerInstance player = boundPlayer;
			if (player != null) {
				player.stop();
			}
			clear();
		};
		if (Looper.myLooper() == Looper.getMainLooper()) {
			stopAction.run();
		} else {
			mainHandler.post(stopAction);
		}
	}

	private boolean isCommandAllowed(@NonNull String command) {
		if ("play".equals(command)) {
			return capabilities.contains("play") || capabilities.contains("togglePlayPause");
		}
		if ("pause".equals(command)) {
			return capabilities.contains("pause") || capabilities.contains("togglePlayPause");
		}
		return capabilities.contains(command);
	}

	private void ensureMediaSession() {
		if (mediaSession != null) {
			mediaSession.setActive(true);
			return;
		}
		MediaSession session = new MediaSession(appContext, "SDCXAudioSession");
		session.setCallback(new MediaSession.Callback() {
			@Override
			public void onPlay() {
				handleCommand("play", -1.0);
			}

			@Override
			public void onPause() {
				handleCommand("pause", -1.0);
			}

			@Override
			public void onStop() {
				handleCommand("stop", -1.0);
			}

			@Override
			public void onSkipToNext() {
				handleCommand("next", -1.0);
			}

			@Override
			public void onSkipToPrevious() {
				handleCommand("previous", -1.0);
			}

			@Override
			public void onFastForward() {
				handleCommand("skipForward", -1.0);
			}

			@Override
			public void onRewind() {
				handleCommand("skipBackward", -1.0);
			}

			@Override
			public void onSeekTo(long pos) {
				handleCommand("seek", Math.max(0L, pos) / 1000.0);
			}
		}, mainHandler);
		session.setActive(true);
		mediaSession = session;
	}

	private void handleCommand(@NonNull String command, double seekPositionSec) {
		if (invalidated || activePlayerId == null || !isCommandAllowed(command)) {
			return;
		}
		AudioPlayerInstance player = boundPlayer;
		double interval = ("skipForward".equals(command) || "skipBackward".equals(command)) ? skipInterval : 0.0;

		if (autoHandleCommands && player != null) {
			try {
				switch (command) {
					case "play":
						player.play();
						break;
					case "pause":
						player.pause();
						break;
					case "stop":
						player.stop();
						break;
					case "seek":
						if (seekPositionSec >= 0.0) {
							player.seekTo(seekPositionSec, null);
						}
						break;
					case "skipForward":
						player.seekTo(player.getCurrentTime() + skipInterval, null);
						break;
					case "skipBackward":
						player.seekTo(Math.max(0.0, player.getCurrentTime() - skipInterval), null);
						break;
					default:
						break;
				}
			} catch (AudioException ignored) {
			}
		}

		remoteListener.onRemoteCommand(activePlayerId, command, seekPositionSec, interval);
	}

	private void syncMediaSession(@NonNull AudioPlayerInstance player) {
		if (mediaSession == null) {
			return;
		}
		double durationSec = hasExplicitDuration ? explicitDuration : player.getDuration();
		long durationMs = durationSec > 0.0 ? Math.round(durationSec * 1000.0) : -1L;

		MediaMetadata.Builder meta = new MediaMetadata.Builder()
			.putString(MediaMetadata.METADATA_KEY_TITLE, title)
			.putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
			.putString(MediaMetadata.METADATA_KEY_ALBUM, album);
		if (durationMs > 0L) {
			meta.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
		}
		if (cachedArtwork != null && artworkUri.equals(cachedArtworkKey)) {
			meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cachedArtwork);
		}
		mediaSession.setMetadata(meta.build());

		long actions = 0L;
		if (capabilities.contains("play") || capabilities.contains("togglePlayPause")) {
			actions |= PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PLAY_PAUSE;
		}
		if (capabilities.contains("pause") || capabilities.contains("togglePlayPause")) {
			actions |= PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE;
		}
		if (capabilities.contains("stop")) {
			actions |= PlaybackState.ACTION_STOP;
		}
		if (capabilities.contains("next")) {
			actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
		}
		if (capabilities.contains("previous")) {
			actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
		}
		if (capabilities.contains("seek")) {
			actions |= PlaybackState.ACTION_SEEK_TO;
		}
		if (capabilities.contains("skipForward")) {
			actions |= PlaybackState.ACTION_FAST_FORWARD;
		}
		if (capabilities.contains("skipBackward")) {
			actions |= PlaybackState.ACTION_REWIND;
		}

		int pbState = player.isPlaying()
			? PlaybackState.STATE_PLAYING
			: (player.isLoaded() ? PlaybackState.STATE_PAUSED : PlaybackState.STATE_BUFFERING);
		long positionMs = Math.round(Math.max(0.0, player.getCurrentTime()) * 1000.0);
		float speed = player.isPlaying() ? player.getRate() : 0.0f;

		PlaybackState state = new PlaybackState.Builder()
			.setActions(actions)
			.setState(pbState, positionMs, speed)
			.build();
		mediaSession.setPlaybackState(state);

		lastNotifiedPlaying = player.isPlaying();
		lastNotifiedLoaded = player.isLoaded();
		lastNotifiedDurationMs = durationMs;
		lastNotifiedRate = player.getRate();
		lastSessionSyncElapsedMs = android.os.SystemClock.elapsedRealtime();
		lastSessionSyncPosSec = player.getCurrentTime();
	}

	private void updateServiceOrNotification() {
		if (invalidated || !isActive()) {
			return;
		}
		if (!hasForegroundMediaPermissions()) {
			// Gracefully keep MediaSession active without Foreground Service when host omits FGS permissions
			return;
		}
		if (!hostInForeground && !AudioPlaybackService.isRunning()) {
			// Avoid Android 12+ ForegroundServiceStartNotAllowedException when starting fresh in background
			return;
		}
		try {
			Intent intent = new Intent(appContext, AudioPlaybackService.class);
			intent.setAction(AudioPlaybackService.ACTION_UPDATE);
			boolean useForegroundStart = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !AudioPlaybackService.isRunning();
			intent.putExtra(AudioPlaybackService.EXTRA_STARTED_FOREGROUND, useForegroundStart);
			if (useForegroundStart) {
				appContext.startForegroundService(intent);
			} else {
				appContext.startService(intent);
			}
		} catch (Exception ignored) {
			// Safe degradation to MediaSession-only if OS blocks background start
		}
	}

	private void stopPlaybackService() {
		try {
			appContext.stopService(new Intent(appContext, AudioPlaybackService.class));
		} catch (Exception ignored) {
		}
	}

	@Nullable
	Notification buildNotification(@NonNull Context context) {
		if (mediaSession == null || boundPlayer == null) {
			return null;
		}
		ensureNotificationChannelStatic(context);

		Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
			? new Notification.Builder(context, CHANNEL_ID)
			: createLegacyNotificationBuilderStatic(context);

		int smallIconRes = resolveSmallIconRes(context);
		builder.setSmallIcon(smallIconRes)
			.setContentTitle(title.isEmpty() ? "Audio" : title)
			.setContentText(artist.isEmpty() ? null : artist)
			.setSubText(album.isEmpty() ? null : album)
			.setVisibility(Notification.VISIBILITY_PUBLIC)
			.setOngoing(boundPlayer.isPlaying())
			.setOnlyAlertOnce(true);

		if (cachedArtwork != null && artworkUri.equals(cachedArtworkKey)) {
			builder.setLargeIcon(cachedArtwork);
		}

		Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
		if (launchIntent != null) {
			launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
			PendingIntent contentPi = PendingIntent.getActivity(
				context,
				0,
				launchIntent,
				PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
			);
			builder.setContentIntent(contentPi);
		}

		List<Integer> compactIndices = new ArrayList<>();
		int actionIndex = 0;

		if (capabilities.contains("previous")) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_previous, "Previous", AudioPlaybackService.ACTION_CMD_PREVIOUS, 1));
			compactIndices.add(actionIndex++);
		} else if (capabilities.contains("skipBackward")) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_rew, "Rewind", AudioPlaybackService.ACTION_CMD_SKIP_BACKWARD, 2));
			compactIndices.add(actionIndex++);
		}

		boolean canPause = capabilities.contains("pause") || capabilities.contains("togglePlayPause");
		boolean canPlay = capabilities.contains("play") || capabilities.contains("togglePlayPause");
		if (boundPlayer.isPlaying() && canPause) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_pause, "Pause", AudioPlaybackService.ACTION_CMD_PAUSE, 3));
			compactIndices.add(actionIndex++);
		} else if (!boundPlayer.isPlaying() && canPlay) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_play, "Play", AudioPlaybackService.ACTION_CMD_PLAY, 4));
			compactIndices.add(actionIndex++);
		}

		if (capabilities.contains("next")) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_next, "Next", AudioPlaybackService.ACTION_CMD_NEXT, 5));
			compactIndices.add(actionIndex++);
		} else if (capabilities.contains("skipForward")) {
			builder.addAction(createAction(context, android.R.drawable.ic_media_ff, "Forward", AudioPlaybackService.ACTION_CMD_SKIP_FORWARD, 6));
			compactIndices.add(actionIndex++);
		}

		Notification.MediaStyle style = new Notification.MediaStyle()
			.setMediaSession(mediaSession.getSessionToken());
		if (!compactIndices.isEmpty()) {
			int count = Math.min(3, compactIndices.size());
			int[] indices = new int[count];
			for (int i = 0; i < count; i++) {
				indices[i] = compactIndices.get(i);
			}
			style.setShowActionsInCompactView(indices);
		}
		builder.setStyle(style);

		return builder.build();
	}

	private Notification.Action createAction(
		@NonNull Context context,
		int iconRes,
		@NonNull String label,
		@NonNull String action,
		int requestCode
	) {
		Intent intent = new Intent(context, AudioPlaybackService.class);
		intent.setAction(action);
		PendingIntent pi = PendingIntent.getService(
			context,
			requestCode,
			intent,
			PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
		);
		return new Notification.Action.Builder(
			Icon.createWithResource(context, iconRes),
			label,
			pi
		).build();
	}

	private int resolveSmallIconRes(@NonNull Context context) {
		if (!androidSmallIcon.isEmpty()) {
			int custom = context.getResources().getIdentifier(androidSmallIcon, "drawable", context.getPackageName());
			if (custom != 0) {
				return custom;
			}
		}
		return R.drawable.sdcx_audio_ic_notification;
	}

	private boolean hasForegroundMediaPermissions() {
		try {
			PackageManager pm = appContext.getPackageManager();
			PackageInfo info = pm.getPackageInfo(appContext.getPackageName(), PackageManager.GET_PERMISSIONS);
			String[] perms = info.requestedPermissions;
			if (perms == null) {
				return false;
			}
			boolean hasFgs = Build.VERSION.SDK_INT < Build.VERSION_CODES.P;
			boolean hasMediaFgs = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE;
			for (String p : perms) {
				if ("android.permission.FOREGROUND_SERVICE".equals(p)) {
					hasFgs = true;
				}
				if ("android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK".equals(p)) {
					hasMediaFgs = true;
				}
			}
			return hasFgs && hasMediaFgs;
		} catch (Exception e) {
			return false;
		}
	}

	private void loadArtworkAsync(@NonNull String targetUri) {
		if (targetUri.isEmpty()) {
			cachedArtwork = null;
			cachedArtworkKey = null;
			return;
		}
		if (targetUri.equals(cachedArtworkKey) && cachedArtwork != null) {
			return;
		}
		try {
			artworkExecutor.execute(() -> {
				if (invalidated) {
					return;
				}
				Bitmap decoded = null;
				try {
					if (AudioUtils.hasSchemePrefix(targetUri, "http://")
						|| AudioUtils.hasSchemePrefix(targetUri, "https://")) {
						OkHttpClient client = OkHttpClientProvider.getOkHttpClient();
						Request req = new Request.Builder().url(targetUri).build();
						try (Response res = client.newCall(req).execute()) {
							ResponseBody body = res.body();
							if (res.isSuccessful() && body != null) {
								long contentLength = body.contentLength();
								if (contentLength <= MAX_ARTWORK_BYTES) {
									byte[] bytes = readBoundedBytes(body.byteStream(), MAX_ARTWORK_BYTES);
									if (bytes != null) {
										decoded = decodeSampledBitmap(bytes);
									}
								}
							}
						}
					} else {
						String path = AudioUtils.normalizeFilePath(targetUri);
						if (!TextUtils.isEmpty(path)) {
							File file = new File(path);
							if (file.exists() && file.isFile() && file.length() > 0L && file.length() <= MAX_ARTWORK_BYTES) {
								decoded = decodeSampledBitmapFromFile(file.getAbsolutePath());
							}
						}
					}
				} catch (Exception ignored) {
				}

				if (decoded == null) {
					return;
				}
				final Bitmap finalBitmap = decoded;
				mainHandler.post(() -> {
					if (invalidated || !targetUri.equals(artworkUri)) {
						return;
					}
					cachedArtworkKey = targetUri;
					cachedArtwork = finalBitmap;
					if (boundPlayer != null) {
						syncMediaSession(boundPlayer);
						updateServiceOrNotification();
					}
				});
			});
		} catch (RejectedExecutionException ignored) {
		}
	}

	@Nullable
	private static byte[] readBoundedBytes(@NonNull InputStream in, int maxBytes) throws IOException {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		byte[] buf = new byte[16384];
		int total = 0;
		int read;
		while ((read = in.read(buf)) != -1) {
			total += read;
			if (total > maxBytes) {
				return null;
			}
			out.write(buf, 0, read);
		}
		return out.toByteArray();
	}

	@Nullable
	private static Bitmap decodeSampledBitmap(byte[] bytes) {
		BitmapFactory.Options bounds = new BitmapFactory.Options();
		bounds.inJustDecodeBounds = true;
		BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
		BitmapFactory.Options opts = new BitmapFactory.Options();
		opts.inSampleSize = computeSampleSize(bounds.outWidth, bounds.outHeight);
		return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
	}

	@Nullable
	private static Bitmap decodeSampledBitmapFromFile(@NonNull String path) {
		BitmapFactory.Options bounds = new BitmapFactory.Options();
		bounds.inJustDecodeBounds = true;
		BitmapFactory.decodeFile(path, bounds);
		BitmapFactory.Options opts = new BitmapFactory.Options();
		opts.inSampleSize = computeSampleSize(bounds.outWidth, bounds.outHeight);
		return BitmapFactory.decodeFile(path, opts);
	}

	private static int computeSampleSize(int width, int height) {
		int sample = 1;
		int maxSide = Math.max(width, height);
		while (maxSide / sample > MAX_ARTWORK_DIM) {
			sample *= 2;
		}
		return Math.max(1, sample);
	}
}
