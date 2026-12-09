package com.sdcx.video;

import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.SurfaceView;
import android.view.TextureView;
import android.view.View;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.RawResourceDataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.SeekParameters;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;

import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.common.LifecycleState;
import com.facebook.react.modules.network.OkHttpClientProvider;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;

import java.io.File;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

@OptIn(markerClass = UnstableApi.class)
public class VideoView extends FrameLayout implements LifecycleEventListener, VideoAudioFocusManager.Callback {

	private static final float DUCK_VOLUME_FACTOR = 0.2f;

	private final ThemedReactContext mReactContext;
	private final Handler mMainHandler = new Handler(Looper.getMainLooper());
	private final VideoAudioFocusManager mAudioFocusManager;

	@Nullable
	private ExoPlayer mPlayer;
	@Nullable
	private TextureView mTextureView;
	@Nullable
	private SurfaceView mSurfaceView;

	// Committed prop state (single source of truth from React)
	@Nullable
	private String mSourceUri;
	@Nullable
	private String mSourceType;
	@NonNull
	private Map<String, String> mSourceHeaders = Collections.emptyMap();
	private boolean mPausedProp = false;
	private boolean mMuted = false;
	private float mVolume = 1.0f;
	private float mRate = 1.0f;
	private boolean mRepeat = false;
	@NonNull
	private String mResizeMode = "contain";
	@NonNull
	private String mSurfaceType = "texture";
	private long mProgressUpdateIntervalMs = 250L;
	private boolean mPlayInBackground = false;
	@NonNull
	private String mMixWithOthers = "exclusive";
	private boolean mDisableAudioSessionManagement = false;

	// Pending prop batching flags
	private boolean mSourceDirty = false;
	private boolean mPausedDirty = false;
	private boolean mAudioDirty = false;
	private boolean mRateDirty = false;
	private boolean mRepeatDirty = false;
	private boolean mResizeModeDirty = false;
	private boolean mSurfaceTypeDirty = false;
	private boolean mProgressIntervalDirty = false;
	private boolean mPlayInBackgroundDirty = false;

	// Runtime state
	private boolean mDestroyed = false;
	private boolean mIsHostPaused = false;
	private boolean mPausedByTransientAudioLoss = false;
	private boolean mPausedByExternalInterruption = false;
	private boolean mAudioDucked = false;
	private boolean mHasEmittedLoad = false;
	private boolean mHasEmittedReadyForDisplay = false;
	private boolean mFirstFrameRendered = false;
	private boolean mIsReadyToPlay = false;
	private boolean mReachedEnd = false;
	private boolean mIsSeeking = false;
	private boolean mLastReportedPlaying = false;
	private boolean mLastReportedSeeking = false;
	private boolean mLastReportedBuffering = false;
	private boolean mHasPendingSeek = false;
	private double mPendingSeekSeconds = 0.0;
	private double mPendingSeekTolerance = 0.0;
	private int mVideoWidth = 0;
	private int mVideoHeight = 0;
	private float mPixelWidthHeightRatio = 1.0f;
	private boolean mProgressScheduled = false;

	private final Runnable mProgressRunnable = new Runnable() {
		@Override
		public void run() {
			mProgressScheduled = false;
			if (mDestroyed || mPlayer == null) {
				return;
			}
			if (mPlayer.isPlaying()) {
				emitCurrentProgress();
				scheduleProgressUpdates();
			}
		}
	};

	private final Player.Listener mPlayerListener = new Player.Listener() {
		@Override
		public void onPlaybackStateChanged(int playbackState) {
			if (mDestroyed || mPlayer == null) {
				return;
			}
			switch (playbackState) {
				case Player.STATE_BUFFERING:
					if (shouldBePlaying()) {
						emitBufferingIfChanged(true);
					}
					break;
				case Player.STATE_READY:
					mIsReadyToPlay = true;
					emitBufferingIfChanged(false);

					if (mHasPendingSeek) {
						double target = mPendingSeekSeconds;
						double tolerance = mPendingSeekTolerance;
						mHasPendingSeek = false;
						performSeek(target, tolerance);
					} else if (mIsSeeking) {
						mIsSeeking = false;
						emitPlaybackStateIfChanged(mPlayer.isPlaying(), false);
						emitCurrentProgress();
					}

					maybeEmitLoad(mFirstFrameRendered);
					if (mFirstFrameRendered) {
						emitReadyForDisplayIfNeeded();
					}
					break;
				case Player.STATE_ENDED:
					mIsSeeking = false;
					emitBufferingIfChanged(false);
					emitCurrentProgress();
					emitEnd();
					if (!mRepeat) {
						mReachedEnd = true;
						stopProgressUpdates();
						syncAudioFocus(false);
						emitPlaybackStateIfChanged(false, false);
					}
					break;
				case Player.STATE_IDLE:
				default:
					emitBufferingIfChanged(false);
					break;
			}
		}

		@Override
		public void onIsPlayingChanged(boolean isPlaying) {
			if (mDestroyed || mPlayer == null) {
				return;
			}
			if (isPlaying) {
				mReachedEnd = false;
				emitBufferingIfChanged(false);
				scheduleProgressUpdates();
			} else {
				stopProgressUpdates();
			}
			emitPlaybackStateIfChanged(isPlaying, mIsSeeking);
		}

		@Override
		public void onVideoSizeChanged(@NonNull VideoSize videoSize) {
			if (mDestroyed) {
				return;
			}
			if (videoSize.width > 0 && videoSize.height > 0) {
				applyVideoSize(videoSize);
				maybeEmitLoad(false);
			}
		}

		@Override
		public void onRenderedFirstFrame() {
			if (mDestroyed) {
				return;
			}
			mFirstFrameRendered = true;
			if (mTextureView != null && mTextureView.getAlpha() < 1f) {
				mTextureView.setAlpha(1f);
			}
			if (mIsReadyToPlay) {
				maybeEmitLoad(true);
				emitReadyForDisplayIfNeeded();
			}
		}

		@Override
		public void onPositionDiscontinuity(
			@NonNull Player.PositionInfo oldPosition,
			@NonNull Player.PositionInfo newPosition,
			int reason
		) {
			if (mDestroyed || mPlayer == null) {
				return;
			}
			if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && mRepeat) {
				emitLoopEndProgress(oldPosition.positionMs);
				emitEnd();
			} else if (reason == Player.DISCONTINUITY_REASON_SEEK) {
				if (mIsSeeking && mPlayer.getPlaybackState() == Player.STATE_READY) {
					mIsSeeking = false;
					emitPlaybackStateIfChanged(mPlayer.isPlaying(), false);
				}
				emitCurrentProgress();
			}
		}

		@Override
		public void onPlayerError(@NonNull PlaybackException error) {
			if (mDestroyed) {
				return;
			}
			mIsReadyToPlay = false;
			mFirstFrameRendered = false;
			mIsSeeking = false;
			mHasPendingSeek = false;
			stopProgressUpdates();
			if (mPlayer != null) {
				mPlayer.stop();
				mPlayer.clearMediaItems();
			}
			hideStaleFrame(true);
			syncAudioFocus(false);
			emitBufferingIfChanged(false);
			emitPlaybackStateIfChanged(false, false);
			String code = mapPlaybackErrorCode(error);
			String message = error.getMessage() != null
				? error.getMessage()
				: ("Playback error (" + error.getErrorCodeName() + ")");
			emitError(code, message);
		}
	};

	public VideoView(@NonNull ThemedReactContext context) {
		super(context);
		mReactContext = context;
		mAudioFocusManager = new VideoAudioFocusManager(context, this);
		mIsHostPaused = (context.getLifecycleState() != LifecycleState.RESUMED);
		setBackgroundColor(Color.TRANSPARENT);
		setClipChildren(true);
		setClipToPadding(true);

		mReactContext.addLifecycleEventListener(this);
		installRenderSurface();
	}

	// --- Props setters (batched and committed in commitProps) ---

	public void setSourceUri(@Nullable String uri) {
		String normalized = uri != null ? uri.trim() : null;
		if (TextUtils.isEmpty(normalized)) {
			normalized = null;
		}
		if (!Objects.equals(mSourceUri, normalized)) {
			mSourceUri = normalized;
			mSourceDirty = true;
		}
	}

	public void setSourceType(@Nullable String type) {
		String normalized = type != null ? type.trim() : null;
		if (TextUtils.isEmpty(normalized)) {
			normalized = null;
		}
		if (!Objects.equals(mSourceType, normalized)) {
			mSourceType = normalized;
			mSourceDirty = true;
		}
	}

	public void setSourceHeaders(@Nullable ReadableArray headersArray) {
		Map<String, String> parsed = parseHeaders(headersArray);
		if (!mSourceHeaders.equals(parsed)) {
			mSourceHeaders = parsed;
			mSourceDirty = true;
		}
	}

	public void setPaused(boolean paused) {
		if (mPausedProp != paused) {
			mPausedProp = paused;
			mPausedByExternalInterruption = false;
			mPausedDirty = true;
		}
	}

	public void setMuted(boolean muted) {
		if (mMuted != muted) {
			mMuted = muted;
			mAudioDirty = true;
		}
	}

	public void setVolume(float volume) {
		float clamped = clampFloat(volume, 0f, 1f, 1f);
		if (Math.abs(mVolume - clamped) > 0.001f) {
			mVolume = clamped;
			mAudioDirty = true;
		}
	}

	public void setRate(float rate) {
		float clamped = clampFloat(rate, 0.25f, 4.0f, 1.0f);
		if (Math.abs(mRate - clamped) > 0.001f) {
			mRate = clamped;
			mRateDirty = true;
		}
	}

	public void setRepeat(boolean repeat) {
		if (mRepeat != repeat) {
			mRepeat = repeat;
			mRepeatDirty = true;
		}
	}

	public void setResizeMode(@Nullable String resizeMode) {
		String normalized = normalizeResizeMode(resizeMode);
		if (!mResizeMode.equals(normalized)) {
			mResizeMode = normalized;
			mResizeModeDirty = true;
		}
	}

	public void setSurfaceType(@Nullable String surfaceType) {
		String normalized = "surface".equals(surfaceType) ? "surface" : "texture";
		if (!mSurfaceType.equals(normalized)) {
			mSurfaceType = normalized;
			mSurfaceTypeDirty = true;
		}
	}

	public void setProgressUpdateInterval(float intervalMs) {
		long clamped = (long) clampFloat(intervalMs, 50f, 60000f, 250f);
		if (mProgressUpdateIntervalMs != clamped) {
			mProgressUpdateIntervalMs = clamped;
			mProgressIntervalDirty = true;
		}
	}

	public void setPlayInBackground(boolean playInBackground) {
		if (mPlayInBackground != playInBackground) {
			mPlayInBackground = playInBackground;
			mPlayInBackgroundDirty = true;
		}
	}

	public void setMixWithOthers(@Nullable String mixWithOthers) {
		String normalized = normalizeMixWithOthers(mixWithOthers);
		if (!mMixWithOthers.equals(normalized)) {
			mMixWithOthers = normalized;
			mAudioDirty = true;
		}
	}

	public void setDisableAudioSessionManagement(boolean disable) {
		if (mDisableAudioSessionManagement != disable) {
			mDisableAudioSessionManagement = disable;
			mAudioDirty = true;
		}
	}

	public void commitProps() {
		if (mDestroyed) {
			return;
		}

		if (mSurfaceTypeDirty) {
			mSurfaceTypeDirty = false;
			installRenderSurface();
		}

		if (mSourceDirty) {
			mSourceDirty = false;
			mPausedDirty = false;
			mAudioDirty = false;
			mRateDirty = false;
			mRepeatDirty = false;
			mResizeModeDirty = false;
			mProgressIntervalDirty = false;
			mPlayInBackgroundDirty = false;
			loadCurrentSource();
			return;
		}

		if (mRepeatDirty) {
			mRepeatDirty = false;
			if (mPlayer != null) {
				mPlayer.setRepeatMode(mRepeat ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
			}
		}

		if (mRateDirty) {
			mRateDirty = false;
			if (mPlayer != null) {
				mPlayer.setPlaybackParameters(new PlaybackParameters(mRate));
			}
		}

		if (mAudioDirty) {
			mAudioDirty = false;
			applyAudioSettings();
		}

		if (mResizeModeDirty) {
			mResizeModeDirty = false;
			updateRenderSurfaceLayoutAndTransform();
		}

		if (mProgressIntervalDirty) {
			mProgressIntervalDirty = false;
			if (mPlayer != null && mPlayer.isPlaying()) {
				stopProgressUpdates();
				scheduleProgressUpdates();
			}
		}

		if (mPlayInBackgroundDirty) {
			mPlayInBackgroundDirty = false;
			if (mIsHostPaused) {
				if (mPlayInBackground) {
					if (shouldBePlaying()) {
						playInternal();
					}
				} else {
					pauseInternal();
				}
			}
		}

		if (mPausedDirty) {
			mPausedDirty = false;
			if (mPausedProp) {
				pauseInternal();
			} else {
				playInternal();
			}
		}
	}

	// --- Commands ---

	public void seek(double seconds, double toleranceSeconds) {
		if (mDestroyed || Double.isNaN(seconds) || Double.isInfinite(seconds)) {
			return;
		}
		double safeSeconds = Math.max(0.0, seconds);
		double safeTolerance = (!Double.isNaN(toleranceSeconds) && !Double.isInfinite(toleranceSeconds) && toleranceSeconds >= 0.0)
			? toleranceSeconds
			: 0.0;

		if (mPlayer == null || !mIsReadyToPlay) {
			mHasPendingSeek = true;
			mPendingSeekSeconds = safeSeconds;
			mPendingSeekTolerance = safeTolerance;
			return;
		}
		performSeek(safeSeconds, safeTolerance);
	}

	public void destroy() {
		if (mDestroyed) {
			return;
		}
		mDestroyed = true;
		stopProgressUpdates();
		mReactContext.removeLifecycleEventListener(this);
		mAudioFocusManager.release();
		releasePlayer();
		removeAllViews();
		mTextureView = null;
		mSurfaceView = null;
	}

	// --- LifecycleEventListener ---

	@Override
	public void onHostResume() {
		if (mDestroyed) {
			return;
		}
		mIsHostPaused = false;
		if (shouldBePlaying() && mPlayer != null && !mPlayer.isPlaying()) {
			playInternal();
		}
	}

	@Override
	public void onHostPause() {
		if (mDestroyed) {
			return;
		}
		mIsHostPaused = true;
		if (mPlayInBackground) {
			return;
		}
		mPausedByTransientAudioLoss = false;
		if (mPlayer != null) {
			mPlayer.setPlayWhenReady(false);
		}
		stopProgressUpdates();
		syncAudioFocus(false);
		emitBufferingIfChanged(false);
		emitPlaybackStateIfChanged(false, mIsSeeking);
	}

	@Override
	public void onHostDestroy() {
		destroy();
	}

	// --- VideoAudioFocusManager.Callback ---

	@Override
	public void onAudioFocusLost(boolean permanent) {
		if (mDestroyed || mPlayer == null) {
			return;
		}
		if (permanent) {
			mPausedByTransientAudioLoss = false;
			mPausedByExternalInterruption = true;
			pauseInternal();
		} else if (mPlayer.isPlaying() || mPlayer.getPlayWhenReady()) {
			mPausedByTransientAudioLoss = true;
			mPlayer.setPlayWhenReady(false);
			stopProgressUpdates();
			emitBufferingIfChanged(false);
			emitPlaybackStateIfChanged(false, mIsSeeking);
		}
	}

	@Override
	public void onAudioFocusDuckChanged(boolean ducking) {
		if (mDestroyed) {
			return;
		}
		if (mAudioDucked != ducking) {
			mAudioDucked = ducking;
			applyEffectiveVolume();
		}
	}

	@Override
	public void onAudioFocusRegained() {
		if (mDestroyed) {
			return;
		}
		if (mPausedByTransientAudioLoss) {
			mPausedByTransientAudioLoss = false;
			if (shouldBePlaying()) {
				playInternal();
			}
		}
	}

	@Override
	public void onBecomingNoisy() {
		if (mDestroyed || mDisableAudioSessionManagement || mMuted) {
			return;
		}
		if (mPlayer != null && (mPlayer.isPlaying() || mPlayer.getPlayWhenReady())) {
			mPausedByExternalInterruption = true;
			pauseInternal();
		}
	}

	// --- Layout & Render Surface ---

	@Override
	protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
		super.onLayout(changed, left, top, right, bottom);
		updateRenderSurfaceLayoutAndTransform();
	}

	@Override
	protected void onSizeChanged(int w, int h, int oldw, int oldh) {
		super.onSizeChanged(w, h, oldw, oldh);
		updateRenderSurfaceLayoutAndTransform();
	}

	private void installRenderSurface() {
		if (mPlayer != null) {
			if (mTextureView != null) {
				mPlayer.clearVideoTextureView(mTextureView);
			}
			if (mSurfaceView != null) {
				mPlayer.clearVideoSurfaceView(mSurfaceView);
			}
		}

		removeAllViews();
		mTextureView = null;
		mSurfaceView = null;

		View surfaceChild;
		if ("surface".equals(mSurfaceType)) {
			mSurfaceView = new SurfaceView(getContext());
			if (TextUtils.isEmpty(mSourceUri)) {
				mSurfaceView.setVisibility(View.INVISIBLE);
			}
			surfaceChild = mSurfaceView;
		} else {
			mTextureView = new TextureView(getContext());
			mTextureView.setOpaque(false);
			mTextureView.setAlpha(mFirstFrameRendered ? 1f : 0f);
			surfaceChild = mTextureView;
		}

		addView(surfaceChild, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
		updateRenderSurfaceLayoutAndTransform();

		if (mPlayer != null) {
			bindPlayerToSurface();
		}
	}

	private void hideStaleFrame(boolean hideSurfaceView) {
		if (mTextureView != null) {
			mTextureView.setAlpha(0f);
		}
		if (hideSurfaceView && mSurfaceView != null && mSurfaceView.getVisibility() != View.INVISIBLE) {
			mSurfaceView.setVisibility(View.INVISIBLE);
		}
	}

	private void bindPlayerToSurface() {
		if (mPlayer == null) {
			return;
		}
		if (mTextureView != null) {
			mPlayer.setVideoTextureView(mTextureView);
		} else if (mSurfaceView != null) {
			mPlayer.setVideoSurfaceView(mSurfaceView);
		}
	}

	private void applyVideoSize(@NonNull VideoSize videoSize) {
		if (videoSize.width <= 0 || videoSize.height <= 0) {
			return;
		}
		float ratio = videoSize.pixelWidthHeightRatio > 0f ? videoSize.pixelWidthHeightRatio : 1.0f;
		if (mVideoWidth != videoSize.width
			|| mVideoHeight != videoSize.height
			|| Math.abs(mPixelWidthHeightRatio - ratio) > 0.001f) {
			mVideoWidth = videoSize.width;
			mVideoHeight = videoSize.height;
			mPixelWidthHeightRatio = ratio;
			updateRenderSurfaceLayoutAndTransform();
		}
	}

	private void updateRenderSurfaceLayoutAndTransform() {
		int viewWidth = getWidth();
		int viewHeight = getHeight();
		if (viewWidth <= 0 || viewHeight <= 0) {
			return;
		}

		float scaleX = 1.0f;
		float scaleY = 1.0f;
		if (!"stretch".equals(mResizeMode) && mVideoWidth > 0 && mVideoHeight > 0) {
			float viewAspect = (float) viewWidth / (float) viewHeight;
			float videoAspect = ((float) mVideoWidth * mPixelWidthHeightRatio) / (float) mVideoHeight;
			if (videoAspect > 0f && viewAspect > 0f) {
				if ("cover".equals(mResizeMode)) {
					if (videoAspect > viewAspect) {
						scaleX = videoAspect / viewAspect;
					} else {
						scaleY = viewAspect / videoAspect;
					}
				} else {
					// contain
					if (videoAspect > viewAspect) {
						scaleY = viewAspect / videoAspect;
					} else {
						scaleX = videoAspect / viewAspect;
					}
				}
			}
		}

		if (mTextureView != null) {
			int wSpec = MeasureSpec.makeMeasureSpec(viewWidth, MeasureSpec.EXACTLY);
			int hSpec = MeasureSpec.makeMeasureSpec(viewHeight, MeasureSpec.EXACTLY);
			mTextureView.measure(wSpec, hSpec);
			mTextureView.layout(0, 0, viewWidth, viewHeight);

			Matrix matrix = new Matrix();
			matrix.setScale(scaleX, scaleY, viewWidth / 2f, viewHeight / 2f);
			mTextureView.setTransform(matrix);
		} else if (mSurfaceView != null) {
			int targetW = Math.max(1, Math.round(viewWidth * scaleX));
			int targetH = Math.max(1, Math.round(viewHeight * scaleY));
			int left = (viewWidth - targetW) / 2;
			int top = (viewHeight - targetH) / 2;
			int wSpec = MeasureSpec.makeMeasureSpec(targetW, MeasureSpec.EXACTLY);
			int hSpec = MeasureSpec.makeMeasureSpec(targetH, MeasureSpec.EXACTLY);
			mSurfaceView.measure(wSpec, hSpec);
			mSurfaceView.layout(left, top, left + targetW, top + targetH);
			if (left < 0 || top < 0) {
				mSurfaceView.setClipBounds(new Rect(-left, -top, -left + viewWidth, -top + viewHeight));
			} else {
				mSurfaceView.setClipBounds(null);
			}
		}
	}

	// --- Source Loading & Player Management ---

	private void ensurePlayerCreated() {
		if (mPlayer != null) {
			return;
		}
		AudioAttributes audioAttributes = new AudioAttributes.Builder()
			.setUsage(C.USAGE_MEDIA)
			.setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
			.build();

		mPlayer = new ExoPlayer.Builder(getContext().getApplicationContext()).build();
		// Audio focus is managed explicitly by VideoAudioFocusManager so muted/mix/duck/disable policies are honored.
		mPlayer.setAudioAttributes(audioAttributes, false);
		mPlayer.setRepeatMode(mRepeat ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
		mPlayer.setPlaybackParameters(new PlaybackParameters(mRate));
		mPlayer.addListener(mPlayerListener);
		applyEffectiveVolume();
		bindPlayerToSurface();
	}

	private void releasePlayer() {
		if (mPlayer == null) {
			return;
		}
		mPlayer.removeListener(mPlayerListener);
		if (mTextureView != null) {
			mPlayer.clearVideoTextureView(mTextureView);
		}
		if (mSurfaceView != null) {
			mPlayer.clearVideoSurfaceView(mSurfaceView);
		}
		mPlayer.release();
		mPlayer = null;
	}

	private void loadCurrentSource() {
		stopProgressUpdates();
		mHasEmittedLoad = false;
		mHasEmittedReadyForDisplay = false;
		mFirstFrameRendered = false;
		mIsReadyToPlay = false;
		mReachedEnd = false;
		mIsSeeking = false;
		mHasPendingSeek = false;
		mPausedByTransientAudioLoss = false;
		mPausedByExternalInterruption = false;
		mAudioDucked = false;
		mVideoWidth = 0;
		mVideoHeight = 0;
		mPixelWidthHeightRatio = 1.0f;

		emitBufferingIfChanged(false);
		emitPlaybackStateIfChanged(false, false);

		if (TextUtils.isEmpty(mSourceUri)) {
			hideStaleFrame(true);
			if (mPlayer != null) {
				mPlayer.stop();
				mPlayer.clearMediaItems();
			}
			syncAudioFocus(false);
			return;
		}

		hideStaleFrame(false);
		emitEvent(new VideoEvents.OnLoadStartEvent(getSurfaceId(), getId(), mSourceUri));

		ResolvedUri resolved = resolveUri(mSourceUri);
		if (resolved.uri == null) {
			hideStaleFrame(true);
			if (mPlayer != null) {
				mPlayer.stop();
				mPlayer.clearMediaItems();
			}
			syncAudioFocus(false);
			emitError(
				resolved.errorCode != null ? resolved.errorCode : "INVALID_SOURCE",
				resolved.errorMessage != null ? resolved.errorMessage : ("Invalid video source URI: " + mSourceUri)
			);
			return;
		}

		if (mSurfaceView != null && mSurfaceView.getVisibility() != View.VISIBLE) {
			mSurfaceView.setVisibility(View.VISIBLE);
		}

		ensurePlayerCreated();
		if (mPlayer == null) {
			return;
		}

		DataSource.Factory dataSourceFactory = buildDataSourceFactory();
		MediaSource mediaSource = buildMediaSource(resolved.uri, mSourceType, dataSourceFactory);

		mPlayer.stop();
		mPlayer.setSeekParameters(SeekParameters.EXACT);
		mPlayer.setRepeatMode(mRepeat ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
		mPlayer.setPlaybackParameters(new PlaybackParameters(mRate));
		applyEffectiveVolume();

		mPlayer.setMediaSource(mediaSource);
		mPlayer.prepare();

		if (shouldBePlaying()) {
			playInternal();
		} else {
			mPlayer.setPlayWhenReady(false);
			syncAudioFocus(false);
		}
	}

	private DataSource.Factory buildDataSourceFactory() {
		OkHttpDataSource.Factory httpFactory =
			new OkHttpDataSource.Factory(OkHttpClientProvider.getOkHttpClient());
		if (!mSourceHeaders.isEmpty()) {
			httpFactory.setDefaultRequestProperties(mSourceHeaders);
		}
		return new DefaultDataSource.Factory(getContext().getApplicationContext(), httpFactory);
	}

	private MediaSource buildMediaSource(
		@NonNull Uri uri,
		@Nullable String sourceType,
		@NonNull DataSource.Factory dataSourceFactory
	) {
		boolean isHls = isHlsSource(uri, sourceType);
		MediaItem.Builder itemBuilder = new MediaItem.Builder().setUri(uri);
		if (isHls) {
			itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8);
			return new HlsMediaSource.Factory(dataSourceFactory).createMediaSource(itemBuilder.build());
		}
		return new ProgressiveMediaSource.Factory(dataSourceFactory).createMediaSource(itemBuilder.build());
	}

	private static boolean isHlsSource(@NonNull Uri uri, @Nullable String sourceType) {
		if (!TextUtils.isEmpty(sourceType)) {
			String lowerType = sourceType.toLowerCase(Locale.ROOT);
			if (lowerType.contains("hls") || lowerType.contains("m3u8") || lowerType.contains("mpegurl")) {
				return true;
			}
			// Explicit non-HLS container/MIME hint takes precedence over URL sniffing.
			return false;
		}
		String path = uri.getPath();
		if (path != null && path.toLowerCase(Locale.ROOT).endsWith(".m3u8")) {
			return true;
		}
		String raw = uri.toString().toLowerCase(Locale.ROOT);
		return raw.contains(".m3u8?");
	}

	private static final class ResolvedUri {
		@Nullable
		final Uri uri;
		@Nullable
		final String errorCode;
		@Nullable
		final String errorMessage;

		ResolvedUri(@Nullable Uri uri, @Nullable String errorCode, @Nullable String errorMessage) {
			this.uri = uri;
			this.errorCode = errorCode;
			this.errorMessage = errorMessage;
		}
	}

	private ResolvedUri resolveUri(@NonNull String rawUri) {
		String trimmed = rawUri.trim();
		if (trimmed.isEmpty()) {
			return new ResolvedUri(null, "INVALID_SOURCE", "Video source URI is empty");
		}

		String lower = trimmed.toLowerCase(Locale.ROOT);
		if (lower.startsWith("http://") || lower.startsWith("https://")) {
			Uri parsed = Uri.parse(trimmed);
			if (parsed == null || TextUtils.isEmpty(parsed.getHost())) {
				return new ResolvedUri(null, "INVALID_SOURCE", "Invalid video source URI: " + trimmed);
			}
			return new ResolvedUri(parsed, null, null);
		}

		if (trimmed.startsWith("/")) {
			File file = new File(trimmed);
			if (!file.exists() || file.isDirectory()) {
				return new ResolvedUri(null, "IO_ERROR", "Video file not found: " + trimmed);
			}
			return new ResolvedUri(Uri.fromFile(file), null, null);
		}

		if (lower.startsWith("file://")) {
			Uri parsed = Uri.parse(trimmed);
			String path = parsed != null ? parsed.getPath() : null;
			if (TextUtils.isEmpty(path)) {
				return new ResolvedUri(null, "INVALID_SOURCE", "Invalid video file URI: " + trimmed);
			}
			if (!path.startsWith("/android_asset/") && !path.startsWith("/android_res/")) {
				File file = new File(path);
				if (!file.exists() || file.isDirectory()) {
					return new ResolvedUri(null, "IO_ERROR", "Video file not found: " + path);
				}
			}
			return new ResolvedUri(parsed, null, null);
		}

		if (lower.startsWith("asset://")) {
			String assetPath = trimmed.substring("asset://".length());
			while (assetPath.startsWith("/")) {
				assetPath = assetPath.substring(1);
			}
			if (assetPath.isEmpty()) {
				return new ResolvedUri(null, "INVALID_SOURCE", "Invalid asset video URI: " + trimmed);
			}
			return new ResolvedUri(Uri.parse("asset:///" + assetPath), null, null);
		}

		// Metro Android release assets resolve to bare res/raw resource names without scheme
		if (!trimmed.contains("://") && !trimmed.contains(":")) {
			String resName = trimmed;
			int dotIndex = resName.lastIndexOf('.');
			if (dotIndex > 0) {
				resName = resName.substring(0, dotIndex);
			}
			int rawId = getResources().getIdentifier(resName, "raw", getContext().getPackageName());
			if (rawId != 0) {
				return new ResolvedUri(RawResourceDataSource.buildRawResourceUri(rawId), null, null);
			}
			int drawableId = getResources().getIdentifier(resName, "drawable", getContext().getPackageName());
			if (drawableId != 0) {
				return new ResolvedUri(RawResourceDataSource.buildRawResourceUri(drawableId), null, null);
			}
			return new ResolvedUri(null, "INVALID_SOURCE", "Invalid video source URI: " + trimmed);
		}

		Uri parsed = Uri.parse(trimmed);
		if (parsed == null || TextUtils.isEmpty(parsed.getScheme())) {
			return new ResolvedUri(null, "INVALID_SOURCE", "Invalid video source URI: " + trimmed);
		}
		return new ResolvedUri(parsed, null, null);
	}

	private boolean shouldBePlaying() {
		return !mDestroyed
			&& mPlayer != null
			&& mPlayer.getMediaItemCount() > 0
			&& !TextUtils.isEmpty(mSourceUri)
			&& !mPausedProp
			&& !mPausedByTransientAudioLoss
			&& !mPausedByExternalInterruption
			&& !mReachedEnd
			&& !(mIsHostPaused && !mPlayInBackground);
	}

	private void playInternal() {
		if (mDestroyed || mPlayer == null || mPlayer.getMediaItemCount() == 0 || TextUtils.isEmpty(mSourceUri)
			|| mPausedProp || (mIsHostPaused && !mPlayInBackground)) {
			return;
		}
		mPausedByTransientAudioLoss = false;
		mPausedByExternalInterruption = false;

		boolean granted = syncAudioFocus(true);
		if (!granted && !mDisableAudioSessionManagement && !mMuted && mVolume > 0.001f && !"mix".equals(mMixWithOthers)) {
			// Audio focus denied by system (e.g. active phone call)
			stopProgressUpdates();
			mPlayer.setPlayWhenReady(false);
			emitBufferingIfChanged(false);
			emitPlaybackStateIfChanged(false, mIsSeeking);
			return;
		}

		if (mReachedEnd || mPlayer.getPlaybackState() == Player.STATE_ENDED) {
			mReachedEnd = false;
			mPlayer.setSeekParameters(SeekParameters.EXACT);
			mPlayer.seekTo(0L);
		}
		mPlayer.setPlayWhenReady(true);
		if (mPlayer.getPlaybackState() == Player.STATE_BUFFERING) {
			emitBufferingIfChanged(true);
		}
	}

	private void pauseInternal() {
		mPausedByTransientAudioLoss = false;
		stopProgressUpdates();
		if (mPlayer != null) {
			mPlayer.setPlayWhenReady(false);
		}
		syncAudioFocus(false);
		emitBufferingIfChanged(false);
		emitPlaybackStateIfChanged(false, mIsSeeking);
	}

	private void performSeek(double seconds, double toleranceSeconds) {
		if (mPlayer == null) {
			return;
		}
		mReachedEnd = false;
		mIsSeeking = true;
		emitPlaybackStateIfChanged(mPlayer.isPlaying(), true);

		long toleranceUs = Math.round(toleranceSeconds * 1_000_000.0);
		if (toleranceUs <= 0L) {
			mPlayer.setSeekParameters(SeekParameters.EXACT);
		} else {
			mPlayer.setSeekParameters(new SeekParameters(toleranceUs, toleranceUs));
		}

		long targetMs = Math.round(seconds * 1000.0);
		long durationMs = mPlayer.getDuration();
		if (durationMs != C.TIME_UNSET && durationMs > 0L) {
			targetMs = Math.min(targetMs, durationMs);
		}
		mPlayer.seekTo(Math.max(0L, targetMs));

		if (shouldBePlaying()) {
			boolean granted = syncAudioFocus(true);
			if (granted || mDisableAudioSessionManagement || mMuted || mVolume <= 0.001f || "mix".equals(mMixWithOthers)) {
				mPlayer.setPlayWhenReady(true);
			}
		}
	}

	private void applyAudioSettings() {
		boolean needsFocus = !mDisableAudioSessionManagement
			&& !mMuted
			&& mVolume > 0.001f
			&& !"mix".equals(mMixWithOthers);
		if (mPausedByTransientAudioLoss && !needsFocus) {
			mPausedByTransientAudioLoss = false;
			applyEffectiveVolume();
			if (shouldBePlaying()) {
				playInternal();
				return;
			}
		}
		boolean active = shouldBePlaying();
		boolean granted = syncAudioFocus(active);
		applyEffectiveVolume();
		if (active && needsFocus && !granted && mPlayer != null) {
			mPlayer.setPlayWhenReady(false);
			stopProgressUpdates();
			emitBufferingIfChanged(false);
			emitPlaybackStateIfChanged(false, mIsSeeking);
		}
	}

	private void applyEffectiveVolume() {
		if (mPlayer == null) {
			return;
		}
		float effective = mMuted ? 0f : (mAudioDucked ? mVolume * DUCK_VOLUME_FACTOR : mVolume);
		mPlayer.setVolume(Math.max(0f, Math.min(1f, effective)));
	}

	private boolean syncAudioFocus(boolean activePlayback) {
		boolean needsFocus = activePlayback
			&& !mDisableAudioSessionManagement
			&& !mMuted
			&& mVolume > 0.001f
			&& !"mix".equals(mMixWithOthers);
		if (!needsFocus && mAudioDucked) {
			mAudioDucked = false;
			applyEffectiveVolume();
		}
		return mAudioFocusManager.updateFocus(
			activePlayback,
			mMuted,
			mVolume,
			mMixWithOthers,
			mDisableAudioSessionManagement
		);
	}

	// --- Progress & Event Emission ---

	private void scheduleProgressUpdates() {
		if (mProgressScheduled || mDestroyed) {
			return;
		}
		mProgressScheduled = true;
		mMainHandler.postDelayed(mProgressRunnable, mProgressUpdateIntervalMs);
	}

	private void stopProgressUpdates() {
		mProgressScheduled = false;
		mMainHandler.removeCallbacks(mProgressRunnable);
	}

	private void maybeEmitLoad(boolean force) {
		if (mHasEmittedLoad || mPlayer == null || !mIsReadyToPlay) {
			return;
		}
		VideoSize videoSize = mPlayer.getVideoSize();
		if (mVideoWidth <= 0 && videoSize.width > 0 && videoSize.height > 0) {
			applyVideoSize(videoSize);
		}
		int width = mVideoWidth;
		int height = mVideoHeight;
		boolean hasVideoTrack = mPlayer.getCurrentTracks().containsType(C.TRACK_TYPE_VIDEO);

		// Wait for initial video size callback when a video track exists, unless forced by first frame render
		if (!force && hasVideoTrack && (width <= 0 || height <= 0)) {
			return;
		}

		mHasEmittedLoad = true;
		long durationMs = mPlayer.getDuration();
		double durationSec = (durationMs != C.TIME_UNSET && durationMs > 0L) ? (durationMs / 1000.0) : 0.0;
		double currentSec = Math.max(0.0, mPlayer.getCurrentPosition() / 1000.0);

		int displayWidth = width > 0 ? Math.round(width * mPixelWidthHeightRatio) : 0;
		int displayHeight = Math.max(0, height);
		String orientation = "landscape";
		if (displayHeight > displayWidth) {
			orientation = "portrait";
		} else if (displayWidth > 0 && displayWidth == displayHeight) {
			orientation = "square";
		}

		emitEvent(new VideoEvents.OnLoadEvent(
			getSurfaceId(),
			getId(),
			durationSec,
			currentSec,
			displayWidth,
			displayHeight,
			orientation
		));
	}

	private void emitReadyForDisplayIfNeeded() {
		if (!mHasEmittedReadyForDisplay) {
			mHasEmittedReadyForDisplay = true;
			emitEvent(new VideoEvents.OnReadyForDisplayEvent(getSurfaceId(), getId()));
		}
	}

	private void emitCurrentProgress() {
		if (mPlayer == null) {
			return;
		}
		double currentTime = Math.max(0.0, mPlayer.getCurrentPosition() / 1000.0);
		double playable = Math.max(currentTime, mPlayer.getBufferedPosition() / 1000.0);
		long durationMs = mPlayer.getDuration();
		double seekable = (durationMs != C.TIME_UNSET && durationMs > 0L) ? (durationMs / 1000.0) : 0.0;
		if (seekable > 0.0) {
			playable = Math.min(playable, seekable);
		}
		emitEvent(new VideoEvents.OnProgressEvent(
			getSurfaceId(),
			getId(),
			currentTime,
			playable,
			seekable
		));
	}

	private void emitLoopEndProgress(long oldPositionMs) {
		if (mPlayer == null) {
			return;
		}
		long durationMs = mPlayer.getDuration();
		double seekable = (durationMs != C.TIME_UNSET && durationMs > 0L) ? (durationMs / 1000.0) : 0.0;
		double endPos = oldPositionMs >= 0L ? (oldPositionMs / 1000.0) : seekable;
		if (seekable > 0.0) {
			endPos = Math.min(endPos, seekable);
		}
		double playable = Math.max(endPos, mPlayer.getBufferedPosition() / 1000.0);
		if (seekable > 0.0) {
			playable = Math.min(playable, seekable);
		}
		emitEvent(new VideoEvents.OnProgressEvent(
			getSurfaceId(),
			getId(),
			Math.max(0.0, endPos),
			playable,
			seekable
		));
	}

	private void emitBufferingIfChanged(boolean isBuffering) {
		if (mLastReportedBuffering == isBuffering) {
			return;
		}
		mLastReportedBuffering = isBuffering;
		emitEvent(new VideoEvents.OnBufferEvent(getSurfaceId(), getId(), isBuffering));
	}

	private void emitPlaybackStateIfChanged(boolean isPlaying, boolean isSeeking) {
		if (mLastReportedPlaying == isPlaying && mLastReportedSeeking == isSeeking) {
			return;
		}
		mLastReportedPlaying = isPlaying;
		mLastReportedSeeking = isSeeking;
		emitEvent(new VideoEvents.OnPlaybackStateChangeEvent(getSurfaceId(), getId(), isPlaying, isSeeking));
	}

	private void emitEnd() {
		emitEvent(new VideoEvents.OnEndEvent(getSurfaceId(), getId()));
	}

	private void emitError(@NonNull String code, @NonNull String message) {
		emitEvent(new VideoEvents.OnErrorEvent(getSurfaceId(), getId(), code, message));
	}

	private int getSurfaceId() {
		return UIManagerHelper.getSurfaceId(this);
	}

	private void emitEvent(@NonNull Event<?> event) {
		EventDispatcher dispatcher = UIManagerHelper.getEventDispatcherForReactTag(mReactContext, getId());
		if (dispatcher != null) {
			dispatcher.dispatchEvent(event);
		}
	}

	// --- Helpers ---

	private static float clampFloat(float value, float min, float max, float fallback) {
		if (Float.isNaN(value) || Float.isInfinite(value)) {
			return fallback;
		}
		return Math.max(min, Math.min(max, value));
	}

	@NonNull
	private static String normalizeResizeMode(@Nullable String mode) {
		if ("cover".equals(mode) || "stretch".equals(mode)) {
			return mode;
		}
		return "contain";
	}

	@NonNull
	private static String normalizeMixWithOthers(@Nullable String mode) {
		if ("mix".equals(mode) || "duck".equals(mode)) {
			return mode;
		}
		return "exclusive";
	}

	@NonNull
	private static Map<String, String> parseHeaders(@Nullable ReadableArray headersArray) {
		if (headersArray == null || headersArray.size() == 0) {
			return Collections.emptyMap();
		}
		Map<String, String> map = new LinkedHashMap<>(headersArray.size());
		for (int i = 0; i < headersArray.size(); i++) {
			ReadableMap entry = headersArray.getMap(i);
			if (entry == null) {
				continue;
			}
			String name = entry.hasKey("name") ? entry.getString("name") : null;
			String value = entry.hasKey("value") ? entry.getString("value") : null;
			if (!TextUtils.isEmpty(name) && value != null) {
				map.put(name, value);
			}
		}
		return map.isEmpty() ? Collections.emptyMap() : map;
	}

	@NonNull
	private static String mapPlaybackErrorCode(@NonNull PlaybackException error) {
		int code = error.errorCode;
		if (code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
			|| code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
			|| code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
			|| code == PlaybackException.ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE
			|| code == PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED) {
			return "NETWORK_ERROR";
		}
		if (code >= 2000 && code < 3000) {
			return "IO_ERROR";
		}
		if (code >= 3000 && code < 5000) {
			return "DECODER_ERROR";
		}
		return "PLAYBACK_ERROR";
	}
}
