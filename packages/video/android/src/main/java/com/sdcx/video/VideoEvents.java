package com.sdcx.video;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.events.Event;

final class VideoEvents {

	private VideoEvents() {}

	static final class OnLoadStartEvent extends Event<OnLoadStartEvent> {
		static final String NAME = "topLoadStart";
		static final String JS_EVENT_NAME = "onLoadStart";

		private final String mUri;

		OnLoadStartEvent(int surfaceId, int viewTag, @NonNull String uri) {
			super(surfaceId, viewTag);
			mUri = uri;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putString("uri", mUri);
			return data;
		}
	}

	static final class OnLoadEvent extends Event<OnLoadEvent> {
		static final String NAME = "topLoad";
		static final String JS_EVENT_NAME = "onLoad";

		private final double mDuration;
		private final double mCurrentTime;
		private final int mNaturalWidth;
		private final int mNaturalHeight;
		private final String mOrientation;

		OnLoadEvent(
			int surfaceId,
			int viewTag,
			double duration,
			double currentTime,
			int naturalWidth,
			int naturalHeight,
			@NonNull String orientation
		) {
			super(surfaceId, viewTag);
			mDuration = duration;
			mCurrentTime = currentTime;
			mNaturalWidth = naturalWidth;
			mNaturalHeight = naturalHeight;
			mOrientation = orientation;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putDouble("duration", mDuration);
			data.putDouble("currentTime", mCurrentTime);
			data.putInt("naturalWidth", mNaturalWidth);
			data.putInt("naturalHeight", mNaturalHeight);
			data.putString("orientation", mOrientation);
			return data;
		}
	}

	static final class OnReadyForDisplayEvent extends Event<OnReadyForDisplayEvent> {
		static final String NAME = "topReadyForDisplay";
		static final String JS_EVENT_NAME = "onReadyForDisplay";

		OnReadyForDisplayEvent(int surfaceId, int viewTag) {
			super(surfaceId, viewTag);
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			return Arguments.createMap();
		}
	}

	static final class OnProgressEvent extends Event<OnProgressEvent> {
		static final String NAME = "topProgress";
		static final String JS_EVENT_NAME = "onProgress";

		private final double mCurrentTime;
		private final double mPlayableDuration;
		private final double mSeekableDuration;

		OnProgressEvent(
			int surfaceId,
			int viewTag,
			double currentTime,
			double playableDuration,
			double seekableDuration
		) {
			super(surfaceId, viewTag);
			mCurrentTime = currentTime;
			mPlayableDuration = playableDuration;
			mSeekableDuration = seekableDuration;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putDouble("currentTime", mCurrentTime);
			data.putDouble("playableDuration", mPlayableDuration);
			data.putDouble("seekableDuration", mSeekableDuration);
			return data;
		}
	}

	static final class OnBufferEvent extends Event<OnBufferEvent> {
		static final String NAME = "topBuffer";
		static final String JS_EVENT_NAME = "onBuffer";

		private final boolean mIsBuffering;

		OnBufferEvent(int surfaceId, int viewTag, boolean isBuffering) {
			super(surfaceId, viewTag);
			mIsBuffering = isBuffering;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putBoolean("isBuffering", mIsBuffering);
			return data;
		}
	}

	static final class OnPlaybackStateChangeEvent extends Event<OnPlaybackStateChangeEvent> {
		static final String NAME = "topPlaybackStateChange";
		static final String JS_EVENT_NAME = "onPlaybackStateChange";

		private final boolean mIsPlaying;
		private final boolean mIsSeeking;

		OnPlaybackStateChangeEvent(int surfaceId, int viewTag, boolean isPlaying, boolean isSeeking) {
			super(surfaceId, viewTag);
			mIsPlaying = isPlaying;
			mIsSeeking = isSeeking;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putBoolean("isPlaying", mIsPlaying);
			data.putBoolean("isSeeking", mIsSeeking);
			return data;
		}
	}

	static final class OnEndEvent extends Event<OnEndEvent> {
		static final String NAME = "topEnd";
		static final String JS_EVENT_NAME = "onEnd";

		OnEndEvent(int surfaceId, int viewTag) {
			super(surfaceId, viewTag);
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			return Arguments.createMap();
		}
	}

	static final class OnErrorEvent extends Event<OnErrorEvent> {
		static final String NAME = "topError";
		static final String JS_EVENT_NAME = "onError";

		private final String mCode;
		private final String mMessage;

		OnErrorEvent(int surfaceId, int viewTag, @NonNull String code, @NonNull String message) {
			super(surfaceId, viewTag);
			mCode = code;
			mMessage = message;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putString("code", mCode);
			data.putString("message", mMessage);
			return data;
		}
	}
}
