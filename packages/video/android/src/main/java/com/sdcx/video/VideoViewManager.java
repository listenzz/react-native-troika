package com.sdcx.video;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.common.MapBuilder;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewManagerDelegate;
import com.facebook.react.viewmanagers.SDCXVideoViewManagerDelegate;
import com.facebook.react.viewmanagers.SDCXVideoViewManagerInterface;

import java.util.Map;

public class VideoViewManager extends SimpleViewManager<VideoView>
	implements SDCXVideoViewManagerInterface<VideoView> {

	public static final String REACT_CLASS = "SDCXVideoView";

	private final SDCXVideoViewManagerDelegate<VideoView, VideoViewManager> mDelegate =
		new SDCXVideoViewManagerDelegate<>(this);

	@NonNull
	@Override
	public String getName() {
		return REACT_CLASS;
	}

	@Override
	protected ViewManagerDelegate<VideoView> getDelegate() {
		return mDelegate;
	}

	@NonNull
	@Override
	protected VideoView createViewInstance(@NonNull ThemedReactContext reactContext) {
		return new VideoView(reactContext);
	}

	@Override
	public void setSourceUri(VideoView view, @Nullable String value) {
		view.setSourceUri(value);
	}

	@Override
	public void setSourceType(VideoView view, @Nullable String value) {
		view.setSourceType(value);
	}

	@Override
	public void setSourceHeaders(VideoView view, @Nullable ReadableArray value) {
		view.setSourceHeaders(value);
	}

	@Override
	public void setPaused(VideoView view, boolean value) {
		view.setPaused(value);
	}

	@Override
	public void setMuted(VideoView view, boolean value) {
		view.setMuted(value);
	}

	@Override
	public void setVolume(VideoView view, float value) {
		view.setVolume(value);
	}

	@Override
	public void setRate(VideoView view, float value) {
		view.setRate(value);
	}

	@Override
	public void setRepeat(VideoView view, boolean value) {
		view.setRepeat(value);
	}

	@Override
	public void setResizeMode(VideoView view, @Nullable String value) {
		view.setResizeMode(value);
	}

	@Override
	public void setSurfaceType(VideoView view, @Nullable String value) {
		view.setSurfaceType(value);
	}

	@Override
	public void setProgressUpdateInterval(VideoView view, float value) {
		view.setProgressUpdateInterval(value);
	}

	@Override
	public void setPlayInBackground(VideoView view, boolean value) {
		view.setPlayInBackground(value);
	}

	@Override
	public void setIgnoreSilentSwitch(VideoView view, @Nullable String value) {
		// iOS-only hardware silent switch policy; no-op on Android.
	}

	@Override
	public void setMixWithOthers(VideoView view, @Nullable String value) {
		view.setMixWithOthers(value);
	}

	@Override
	public void setDisableAudioSessionManagement(VideoView view, boolean value) {
		view.setDisableAudioSessionManagement(value);
	}

	@Override
	public void setAllowsExternalPlayback(VideoView view, boolean value) {
		// iOS-only AirPlay setting; no-op on Android.
	}

	@Override
	public void seek(VideoView view, double time, double tolerance) {
		view.seek(time, tolerance);
	}

	@Override
	protected void onAfterUpdateTransaction(@NonNull VideoView view) {
		super.onAfterUpdateTransaction(view);
		view.commitProps();
	}

	@Override
	public void onDropViewInstance(@NonNull VideoView view) {
		view.destroy();
		super.onDropViewInstance(view);
	}

	@Nullable
	@Override
	public Map<String, Object> getExportedCustomDirectEventTypeConstants() {
		return MapBuilder.<String, Object>builder()
			.put(
				VideoEvents.OnLoadStartEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnLoadStartEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnLoadEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnLoadEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnReadyForDisplayEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnReadyForDisplayEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnProgressEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnProgressEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnBufferEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnBufferEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnPlaybackStateChangeEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnPlaybackStateChangeEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnEndEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnEndEvent.JS_EVENT_NAME)
			)
			.put(
				VideoEvents.OnErrorEvent.NAME,
				MapBuilder.of("registrationName", VideoEvents.OnErrorEvent.JS_EVENT_NAME)
			)
			.build();
	}
}
