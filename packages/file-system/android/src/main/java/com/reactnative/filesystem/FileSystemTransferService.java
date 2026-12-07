package com.reactnative.filesystem;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

public class FileSystemTransferService extends Service {

	static final int NOTIFICATION_ID = 0x53444358; // "SDCX"
	static final String DEFAULT_CHANNEL_ID = "sdcx_file_system_transfer";
	static final String DEFAULT_CHANNEL_NAME = "Background Transfers";
	private static final long NOTIFICATION_UPDATE_INTERVAL_MS = 500L;

	private final Handler mainHandler = new Handler(Looper.getMainLooper());
	private NotificationManager notificationManager;
	private volatile long lastNotificationUpdateMs = 0L;
	private volatile int lastActiveCount = -1;
	private volatile boolean isInForeground = false;
	private volatile boolean destroyed = false;
	private volatile boolean stopping = false;
	private int lastStartId = -1;

	@Override
	public void onCreate() {
		super.onCreate();
		notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
		FileSystemBackgroundManager.getInstance(getApplicationContext()).attachService(this);
	}

	@Override
	public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
		stopping = false;
		lastStartId = startId;
		FileSystemBackgroundManager manager = FileSystemBackgroundManager.getInstance(getApplicationContext());
		manager.attachService(this);

		FileSystemBackgroundManager.NotificationSummary summary = manager.buildNotificationSummary();
		Notification notification = buildNotification(summary);
		startForegroundCompat(notification);
		lastNotificationUpdateMs = SystemClock.uptimeMillis();
		lastActiveCount = summary.activeCount;

		if (summary.activeCount <= 0 && manager.detachServiceIfIdle(this)) {
			stopServiceGracefully(startId);
		}
		return START_NOT_STICKY;
	}

	// Overrides Service.onTimeout(int, int) on Android 15 (API 35+) for dataSync FGS quota.
	public void onTimeout(int startId, int fgsType) {
		FileSystemBackgroundManager.getInstance(getApplicationContext()).handleServiceTimeout();
		stopServiceGracefully(startId);
	}

	@Override
	public void onDestroy() {
		destroyed = true;
		stopping = true;
		mainHandler.removeCallbacksAndMessages(null);
		FileSystemBackgroundManager.getInstance(getApplicationContext()).detachService(this);
		stopForegroundCompat();
		super.onDestroy();
	}

	@Nullable
	@Override
	public IBinder onBind(Intent intent) {
		return null;
	}

	boolean isAcceptingUpdates() {
		return !destroyed && !stopping;
	}

	void onTransfersUpdated(boolean force) {
		if (destroyed || stopping) {
			return;
		}
		if (!force && (SystemClock.uptimeMillis() - lastNotificationUpdateMs) < NOTIFICATION_UPDATE_INTERVAL_MS) {
			return;
		}
		mainHandler.post(() -> applyTransferUpdateOnMainThread(force));
	}

	private void applyTransferUpdateOnMainThread(boolean force) {
		if (destroyed || stopping) {
			return;
		}
		FileSystemBackgroundManager manager = FileSystemBackgroundManager.getInstance(getApplicationContext());
		FileSystemBackgroundManager.NotificationSummary summary = manager.buildNotificationSummary();
		if (summary.activeCount <= 0) {
			if (manager.detachServiceIfIdle(this)) {
				stopServiceGracefully(lastStartId);
				return;
			}
			summary = manager.buildNotificationSummary();
			if (summary.activeCount <= 0) {
				return;
			}
		}
		long now = SystemClock.uptimeMillis();
		if (!force
			&& summary.activeCount == lastActiveCount
			&& (now - lastNotificationUpdateMs) < NOTIFICATION_UPDATE_INTERVAL_MS) {
			return;
		}
		lastNotificationUpdateMs = now;
		lastActiveCount = summary.activeCount;

		Notification notification = buildNotification(summary);
		if (!isInForeground) {
			startForegroundCompat(notification);
		} else if (notificationManager != null) {
			try {
				notificationManager.notify(NOTIFICATION_ID, notification);
			} catch (Exception ignored) {
			}
		}
	}

	private void startForegroundCompat(@NonNull Notification notification) {
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
				startForeground(
					NOTIFICATION_ID,
					notification,
					ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
				);
			} else {
				startForeground(NOTIFICATION_ID, notification);
			}
			isInForeground = true;
		} catch (RuntimeException ignored) {
			// Guard against OS FGS restrictions on background starts.
		}
	}

	private void stopForegroundCompat() {
		if (!isInForeground) {
			return;
		}
		isInForeground = false;
		try {
			stopForeground(STOP_FOREGROUND_REMOVE);
		} catch (Exception ignored) {
		}
	}

	private void stopServiceGracefully(int startId) {
		// Detach before calling stopSelfResult so any concurrent new transfer immediately calls startForegroundService
		// instead of piggybacking on a stopping service instance.
		stopping = true;
		FileSystemBackgroundManager.getInstance(getApplicationContext()).detachService(this);
		stopForegroundCompat();
		if (startId >= 0) {
			stopSelfResult(startId);
		} else {
			stopSelf();
		}
	}

	private void ensureChannel(@NonNull String channelId, @NonNull String channelName) {
		if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || notificationManager == null) {
			return;
		}
		NotificationChannel existing = notificationManager.getNotificationChannel(channelId);
		if (existing != null) {
			return;
		}
		NotificationChannel channel = new NotificationChannel(
			channelId,
			channelName,
			NotificationManager.IMPORTANCE_LOW
		);
		channel.setShowBadge(false);
		notificationManager.createNotificationChannel(channel);
	}

	@NonNull
	private Notification buildNotification(
		@NonNull FileSystemBackgroundManager.NotificationSummary summary
	) {
		String channelId = (summary.channelId != null && !summary.channelId.isEmpty())
			? summary.channelId
			: DEFAULT_CHANNEL_ID;
		String channelName = (summary.channelName != null && !summary.channelName.isEmpty())
			? summary.channelName
			: DEFAULT_CHANNEL_NAME;
		ensureChannel(channelId, channelName);

		Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
			? new Notification.Builder(this, channelId)
			: new Notification.Builder(this);

		int smallIcon = summary.uploadOnly
			? android.R.drawable.stat_sys_upload
			: android.R.drawable.stat_sys_download;

		builder
			.setSmallIcon(smallIcon)
			.setContentTitle(summary.title)
			.setContentText(summary.text)
			.setOngoing(true)
			.setOnlyAlertOnce(true);

		if (summary.progressPercent >= 0) {
			builder.setProgress(100, Math.min(100, summary.progressPercent), false);
		} else {
			builder.setProgress(0, 0, true);
		}

		Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
		if (launchIntent != null) {
			launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
			int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
				pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
			}
			PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launchIntent, pendingFlags);
			builder.setContentIntent(contentIntent);
		}

		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
			builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
		}

		return builder.build();
	}
}
