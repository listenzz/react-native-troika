package com.sdcx.video;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class VideoAudioFocusManager {

	interface Callback {
		void onAudioFocusLost(boolean permanent);
		void onAudioFocusDuckChanged(boolean ducking);
		void onAudioFocusRegained();
		void onBecomingNoisy();
	}

	private final Context mAppContext;
	@Nullable
	private final AudioManager mAudioManager;
	private final Callback mCallback;
	private final Handler mMainHandler = new Handler(Looper.getMainLooper());

	private boolean mReleased = false;
	private boolean mHasFocus = false;
	private int mHeldFocusGain = AudioManager.AUDIOFOCUS_NONE;
	@Nullable
	private AudioFocusRequest mFocusRequest;
	private boolean mNoisyReceiverRegistered = false;

	private final AudioManager.OnAudioFocusChangeListener mFocusListener = focusChange -> {
		if (Looper.myLooper() == Looper.getMainLooper()) {
			handleFocusChange(focusChange);
		} else {
			mMainHandler.post(() -> handleFocusChange(focusChange));
		}
	};

	private final BroadcastReceiver mNoisyReceiver = new BroadcastReceiver() {
		@Override
		public void onReceive(Context context, Intent intent) {
			if (mReleased) {
				return;
			}
			if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
				mCallback.onBecomingNoisy();
			}
		}
	};

	VideoAudioFocusManager(@NonNull Context context, @NonNull Callback callback) {
		mAppContext = context.getApplicationContext();
		mAudioManager = (AudioManager) mAppContext.getSystemService(Context.AUDIO_SERVICE);
		mCallback = callback;
	}

	boolean updateFocus(
		boolean activePlayback,
		boolean muted,
		float volume,
		@NonNull String mixWithOthers,
		boolean disableManagement
	) {
		if (mReleased) {
			return false;
		}

		boolean audibleActive = !disableManagement && activePlayback && !muted && volume > 0.001f;
		if (!audibleActive) {
			abandonFocus();
			unregisterNoisyReceiver();
			return true;
		}

		if ("mix".equals(mixWithOthers)) {
			abandonFocus();
			registerNoisyReceiver();
			return true;
		}

		int desiredGain = "duck".equals(mixWithOthers)
			? AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
			: AudioManager.AUDIOFOCUS_GAIN;

		if (mHasFocus && mHeldFocusGain == desiredGain) {
			registerNoisyReceiver();
			return true;
		}

		if (mHasFocus) {
			abandonFocus();
		}

		if (mAudioManager == null) {
			registerNoisyReceiver();
			return true;
		}

		int result;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			AudioAttributes attrs = new AudioAttributes.Builder()
				.setUsage(AudioAttributes.USAGE_MEDIA)
				.setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
				.build();
			mFocusRequest = new AudioFocusRequest.Builder(desiredGain)
				.setAudioAttributes(attrs)
				.setAcceptsDelayedFocusGain(false)
				.setOnAudioFocusChangeListener(mFocusListener, mMainHandler)
				.build();
			result = mAudioManager.requestAudioFocus(mFocusRequest);
		} else {
			@SuppressWarnings("deprecation")
			int legacyResult = mAudioManager.requestAudioFocus(
				mFocusListener,
				AudioManager.STREAM_MUSIC,
				desiredGain
			);
			result = legacyResult;
		}

		if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
			mHasFocus = true;
			mHeldFocusGain = desiredGain;
			registerNoisyReceiver();
			mCallback.onAudioFocusDuckChanged(false);
			return true;
		}
		mFocusRequest = null;
		unregisterNoisyReceiver();
		return false;
	}

	void release() {
		if (mReleased) {
			return;
		}
		mReleased = true;
		mMainHandler.removeCallbacksAndMessages(null);
		abandonFocus();
		unregisterNoisyReceiver();
	}

	private void abandonFocus() {
		if (!mHasFocus || mAudioManager == null) {
			mHasFocus = false;
			mHeldFocusGain = AudioManager.AUDIOFOCUS_NONE;
			mFocusRequest = null;
			return;
		}
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			if (mFocusRequest != null) {
				mAudioManager.abandonAudioFocusRequest(mFocusRequest);
				mFocusRequest = null;
			}
		} else {
			@SuppressWarnings("deprecation")
			int ignored = mAudioManager.abandonAudioFocus(mFocusListener);
		}
		mHasFocus = false;
		mHeldFocusGain = AudioManager.AUDIOFOCUS_NONE;
	}

	private void handleFocusChange(int focusChange) {
		if (mReleased) {
			return;
		}
		switch (focusChange) {
			case AudioManager.AUDIOFOCUS_GAIN:
				mCallback.onAudioFocusDuckChanged(false);
				mCallback.onAudioFocusRegained();
				break;
			case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
				mCallback.onAudioFocusDuckChanged(true);
				break;
			case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
				mCallback.onAudioFocusLost(false);
				break;
			case AudioManager.AUDIOFOCUS_LOSS:
				mHasFocus = false;
				mHeldFocusGain = AudioManager.AUDIOFOCUS_NONE;
				mFocusRequest = null;
				unregisterNoisyReceiver();
				mCallback.onAudioFocusDuckChanged(false);
				mCallback.onAudioFocusLost(true);
				break;
			default:
				break;
		}
	}

	private void registerNoisyReceiver() {
		if (mNoisyReceiverRegistered) {
			return;
		}
		try {
			IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
				mAppContext.registerReceiver(mNoisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
			} else {
				mAppContext.registerReceiver(mNoisyReceiver, filter);
			}
			mNoisyReceiverRegistered = true;
		} catch (Exception ignored) {
			mNoisyReceiverRegistered = false;
		}
	}

	private void unregisterNoisyReceiver() {
		if (!mNoisyReceiverRegistered) {
			return;
		}
		try {
			mAppContext.unregisterReceiver(mNoisyReceiver);
		} catch (Exception ignored) {
			// Ignore if already unregistered
		}
		mNoisyReceiverRegistered = false;
	}
}
