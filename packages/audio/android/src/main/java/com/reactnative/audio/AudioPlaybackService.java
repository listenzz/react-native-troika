package com.reactnative.audio;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

/**
 * Lightweight optional Foreground Service backing lock screen / notification media controls
 * when the host application declares FOREGROUND_SERVICE + FOREGROUND_SERVICE_MEDIA_PLAYBACK.
 */
public class AudioPlaybackService extends Service {

	static final String ACTION_UPDATE = "com.reactnative.audio.action.UPDATE";
	static final String ACTION_CMD_PLAY = "com.reactnative.audio.action.PLAY";
	static final String ACTION_CMD_PAUSE = "com.reactnative.audio.action.PAUSE";
	static final String ACTION_CMD_NEXT = "com.reactnative.audio.action.NEXT";
	static final String ACTION_CMD_PREVIOUS = "com.reactnative.audio.action.PREVIOUS";
	static final String ACTION_CMD_SKIP_FORWARD = "com.reactnative.audio.action.SKIP_FORWARD";
	static final String ACTION_CMD_SKIP_BACKWARD = "com.reactnative.audio.action.SKIP_BACKWARD";
	static final String ACTION_CMD_STOP = "com.reactnative.audio.action.STOP";

	static final String EXTRA_STARTED_FOREGROUND = "com.reactnative.audio.extra.STARTED_FOREGROUND";

	static final int NOTIFICATION_ID = 0x5DC0A0D1;

	private static volatile boolean running = false;

	static boolean isRunning() {
		return running;
	}

	@Nullable
	@Override
	public IBinder onBind(Intent intent) {
		return null;
	}

	private void enterForeground(@NonNull Notification notification) {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			startForeground(
				NOTIFICATION_ID,
				notification,
				ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
			);
		} else {
			startForeground(NOTIFICATION_ID, notification);
		}
	}

	private void fulfillForegroundContractAndStop(boolean startedForeground) {
		if (startedForeground && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			try {
				// Fulfill Android O+ startForegroundService() contract before stopping to prevent
				// ForegroundServiceDidNotStartInTimeException when clearNowPlaying() races with startup.
				enterForeground(AudioNowPlayingManager.buildFallbackNotification(this));
			} catch (Exception ignored) {
			}
		}
		stopSelfSafely();
	}

	@Override
	public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
		String action = intent != null ? intent.getAction() : ACTION_UPDATE;
		boolean startedForeground = intent != null && intent.getBooleanExtra(EXTRA_STARTED_FOREGROUND, false);

		AudioNowPlayingManager manager = AudioNowPlayingManager.getActiveInstance();
		if (manager == null || !manager.isActive()) {
			fulfillForegroundContractAndStop(startedForeground);
			return START_NOT_STICKY;
		}

		// Execute commands synchronously on main thread before building notification so UI state is up to date
		if (ACTION_CMD_PLAY.equals(action)) {
			manager.handleServiceCommand("play");
		} else if (ACTION_CMD_PAUSE.equals(action)) {
			manager.handleServiceCommand("pause");
		} else if (ACTION_CMD_NEXT.equals(action)) {
			manager.handleServiceCommand("next");
		} else if (ACTION_CMD_PREVIOUS.equals(action)) {
			manager.handleServiceCommand("previous");
		} else if (ACTION_CMD_SKIP_FORWARD.equals(action)) {
			manager.handleServiceCommand("skipForward");
		} else if (ACTION_CMD_SKIP_BACKWARD.equals(action)) {
			manager.handleServiceCommand("skipBackward");
		} else if (ACTION_CMD_STOP.equals(action)) {
			manager.handleServiceCommand("stop");
		}

		Notification notification = manager.buildNotification(this);
		if (notification == null) {
			fulfillForegroundContractAndStop(startedForeground);
			return START_NOT_STICKY;
		}

		try {
			enterForeground(notification);
			running = true;
		} catch (Exception ignored) {
			// Host may lack FOREGROUND_SERVICE_MEDIA_PLAYBACK or foreground exemption
			stopSelfSafely();
		}

		return START_NOT_STICKY;
	}

	@Override
	public void onTaskRemoved(Intent rootIntent) {
		super.onTaskRemoved(rootIntent);
		AudioNowPlayingManager manager = AudioNowPlayingManager.getActiveInstance();
		if (manager != null) {
			manager.handleTaskRemoved();
		}
		stopSelfSafely();
	}

	@Override
	public void onDestroy() {
		running = false;
		super.onDestroy();
	}

	private void stopSelfSafely() {
		running = false;
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
				stopForeground(STOP_FOREGROUND_REMOVE);
			} else {
				@SuppressWarnings("deprecation")
				boolean remove = true;
				stopForeground(remove);
			}
		} catch (Exception ignored) {
		}
		stopSelf();
	}
}
