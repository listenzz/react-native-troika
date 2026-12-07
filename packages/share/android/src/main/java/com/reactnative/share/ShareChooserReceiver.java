package com.reactnative.share;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.concurrent.ConcurrentHashMap;

/**
 * Explicit BroadcastReceiver for Intent.createChooser IntentSender callbacks.
 * Using an explicit ComponentName satisfies Android 14+ restrictions on mutable PendingIntents.
 */
public class ShareChooserReceiver extends BroadcastReceiver {

	static final String EXTRA_REQUEST_ID = "com.reactnative.share.EXTRA_REQUEST_ID";
	private static final int PENDING_INTENT_REQUEST_CODE = 21329;

	interface Callback {
		void onTargetChosen(@Nullable ComponentName component);
	}

	private static final ConcurrentHashMap<String, Callback> CALLBACKS = new ConcurrentHashMap<>();

	static void registerCallback(@NonNull String requestId, @NonNull Callback callback) {
		CALLBACKS.put(requestId, callback);
	}

	static void unregisterCallback(@NonNull String requestId) {
		CALLBACKS.remove(requestId);
	}

	@NonNull
	static IntentSender createIntentSender(@NonNull Context context, @NonNull String requestId) {
		Intent intent = new Intent(context, ShareChooserReceiver.class);
		intent.putExtra(EXTRA_REQUEST_ID, requestId);

		int flags = PendingIntent.FLAG_UPDATE_CURRENT;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
			flags |= PendingIntent.FLAG_MUTABLE;
		}
		PendingIntent pendingIntent = PendingIntent.getBroadcast(
			context,
			PENDING_INTENT_REQUEST_CODE,
			intent,
			flags
		);
		return pendingIntent.getIntentSender();
	}

	@Override
	public void onReceive(Context context, Intent intent) {
		if (intent == null) {
			return;
		}
		String requestId = intent.getStringExtra(EXTRA_REQUEST_ID);
		if (requestId == null || requestId.isEmpty()) {
			return;
		}
		Callback callback = CALLBACKS.remove(requestId);
		if (callback == null) {
			return;
		}

		ComponentName chosen;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
			chosen = intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT, ComponentName.class);
		} else {
			@SuppressWarnings("deprecation")
			ComponentName legacy = intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT);
			chosen = legacy;
		}
		callback.onTargetChosen(chosen);
	}
}
