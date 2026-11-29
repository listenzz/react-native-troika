package com.reactnative.overlay;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;

import android.app.Activity;
import android.content.Context;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;

import com.facebook.common.logging.FLog;
import com.facebook.react.ReactApplication;
import com.facebook.react.ReactHost;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.defaults.DefaultReactHost;
import com.facebook.react.interfaces.TaskInterface;
import com.facebook.react.interfaces.fabric.ReactSurface;

import java.lang.ref.WeakReference;
import java.util.concurrent.TimeUnit;

public class OverlayModule extends NativeOverlaySpec implements LifecycleEventListener {

	private static final String TAG = "OverlayModule";
	private static final long STOP_WAIT_TIMEOUT_MS = 3000L;

	private final ReactApplicationContext reactContext;

	@Nullable
	private final ReactNativeHost legacyReactNativeHost;

	@Nullable
	private ReactHost cachedReactHost;

	@Nullable
	private OverlayHostContainer hostContainer;

	@Nullable
	private OverlayRootView rootView;

	@Nullable
	private ReactSurface reactSurface;

	@Nullable
	private TaskInterface<Void> startTask;

	@Nullable
	private WeakReference<Activity> attachedActivityRef;

	@Nullable
	private String desiredModuleName;

	private boolean desiredVisible = false;
	private boolean desiredPassThrough = true;

	private volatile OverlayMetrics lastMetrics = OverlayMetrics.ZERO;
	private volatile boolean invalidated = false;

	public OverlayModule(@NonNull ReactApplicationContext reactContext) {
		this(reactContext, null);
	}

	public OverlayModule(
		@NonNull ReactApplicationContext reactContext,
		@Nullable ReactNativeHost reactNativeHost
	) {
		super(reactContext);
		this.reactContext = reactContext;
		this.legacyReactNativeHost = reactNativeHost;
		reactContext.addLifecycleEventListener(this);
		seedInitialMetricsAsync();
	}

	@NonNull
	@Override
	public String getName() {
		return "OverlayHost";
	}

	@Override
	public void setHost(String moduleName, boolean visible, boolean passThroughTouches) {
		UiThreadUtil.runOnUiThread(() -> {
			if (invalidated) {
				return;
			}
			desiredModuleName = moduleName;
			desiredVisible = visible;
			desiredPassThrough = passThroughTouches;
			applyHostState();
		});
	}

	@Override
	public WritableMap getMetrics() {
		return lastMetrics.toEventMap();
	}

	@Override
	public void onHostResume() {
		UiThreadUtil.runOnUiThread(() -> {
			if (invalidated) {
				return;
			}
			if (desiredVisible) {
				applyHostState();
			} else if (lastMetrics == OverlayMetrics.ZERO) {
				seedInitialMetricsOnUiThread();
			}
		});
	}

	@Override
	public void onHostPause() {
		// no-op
	}

	@Override
	public void onHostDestroy() {
		UiThreadUtil.runOnUiThread(this::teardownHost);
	}

	@Override
	public void invalidate() {
		invalidated = true;
		reactContext.removeLifecycleEventListener(this);
		UiThreadUtil.runOnUiThread(this::teardownHost);
	}

	private void applyHostState() {
		if (!desiredVisible) {
			if (rootView != null) {
				rootView.setPassThroughTouches(true);
			}
			if (hostContainer != null) {
				hostContainer.setVisibility(View.GONE);
			}
			return;
		}

		Activity activity = getCurrentActivity();
		if (!isActivityUsable(activity) || desiredModuleName == null) {
			return;
		}
		ViewGroup decorView = getDecorView(activity);
		if (decorView == null) {
			return;
		}

		Activity attached = attachedActivityRef != null ? attachedActivityRef.get() : null;
		if (hostContainer != null && attached != activity) {
			teardownHost();
		}

		if (hostContainer == null) {
			hostContainer = new OverlayHostContainer(activity);
			hostContainer.setMetricsListener(metrics -> {
				if (!invalidated) {
					updateAndEmitMetrics(metrics);
				}
			});
			attachedActivityRef = new WeakReference<>(activity);
		}
		hostContainer.attachToDecorView(decorView);
		if (hostContainer.getVisibility() != View.VISIBLE) {
			hostContainer.setVisibility(View.VISIBLE);
			ViewCompat.requestApplyInsets(hostContainer);
		}

		OverlayMetrics metrics = hostContainer.readCurrentMetrics();
		updateAndEmitMetrics(metrics);

		if (reactSurface == null) {
			ReactHost reactHost = resolveReactHost();
			if (reactHost == null) {
				return;
			}
			WritableMap props = Arguments.createMap();
			props.putMap("frame", metrics.toFrameMap());
			props.putMap("insets", metrics.toInsetsMap());

			ReactSurface surface = reactHost.createSurface(
				activity,
				desiredModuleName,
				Arguments.toBundle(props)
			);
			OverlayRootView root = new OverlayRootView(activity);
			root.setPassThroughTouches(desiredPassThrough);
			root.attachSurfaceView(surface.getView());
			hostContainer.addView(root, new ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT));

			reactSurface = surface;
			rootView = root;
			startTask = surface.start();
		} else if (rootView != null) {
			rootView.setPassThroughTouches(desiredPassThrough);
		}
	}

	private void teardownHost() {
		OverlayRootView oldRoot = rootView;
		ReactSurface oldSurface = reactSurface;
		TaskInterface<Void> oldStartTask = startTask;

		rootView = null;
		reactSurface = null;
		startTask = null;
		attachedActivityRef = null;

		if (hostContainer != null) {
			hostContainer.setMetricsListener(null);
			hostContainer.removeAllViews();
			hostContainer.detachFromParent();
			hostContainer = null;
		}

		if (oldSurface != null) {
			stopSurfaceSafely(oldSurface, oldStartTask, oldRoot);
		} else if (oldRoot != null) {
			oldRoot.detachSurfaceView();
		}
	}

	private static void stopSurfaceSafely(
		@NonNull ReactSurface surface,
		@Nullable TaskInterface<Void> task,
		@Nullable OverlayRootView root
	) {
		if (task == null || task.isCompleted()) {
			try {
				surface.stop();
			} catch (RuntimeException ignored) {
			}
			if (root != null) {
				root.detachSurfaceView();
			}
			return;
		}
		Thread cleanup = new Thread(() -> {
			try {
				task.waitForCompletion(STOP_WAIT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
			} catch (InterruptedException ignored) {
			}
			try {
				surface.stop();
			} catch (RuntimeException ignored) {
			}
			if (root != null) {
				UiThreadUtil.runOnUiThread(root::detachSurfaceView);
			}
		}, "OverlaySurfaceCleanup");
		cleanup.setDaemon(true);
		cleanup.start();
	}

	private void seedInitialMetricsAsync() {
		UiThreadUtil.runOnUiThread(() -> {
			if (!invalidated) {
				seedInitialMetricsOnUiThread();
			}
		});
	}

	private void seedInitialMetricsOnUiThread() {
		Activity activity = getCurrentActivity();
		if (!isActivityUsable(activity)) {
			return;
		}
		ViewGroup decorView = getDecorView(activity);
		if (decorView != null) {
			updateAndEmitMetrics(OverlayMetrics.fromView(decorView, null));
		}
	}

	private void updateAndEmitMetrics(@NonNull OverlayMetrics metrics) {
		if (metrics.frameWidth <= 0 || metrics.frameHeight <= 0 || metrics.equals(lastMetrics)) {
			return;
		}
		lastMetrics = metrics;
		if (!invalidated && mEventEmitterCallback != null) {
			emitOnMetricsChange(metrics.toEventMap());
		}
	}

	@Nullable
	@SuppressWarnings("deprecation")
	private ReactHost resolveReactHost() {
		if (cachedReactHost != null) {
			return cachedReactHost;
		}
		Context appContext = reactContext.getApplicationContext();
		if (appContext instanceof ReactApplication) {
			ReactApplication reactApp = (ReactApplication) appContext;
			ReactHost host = reactApp.getReactHost();
			if (host != null) {
				cachedReactHost = host;
				return host;
			}
			try {
				ReactNativeHost nativeHost = reactApp.getReactNativeHost();
				if (nativeHost != null) {
					cachedReactHost = DefaultReactHost.getDefaultReactHost(appContext, nativeHost, null);
					return cachedReactHost;
				}
			} catch (RuntimeException ignored) {
			}
		}
		if (legacyReactNativeHost != null) {
			cachedReactHost = DefaultReactHost.getDefaultReactHost(appContext, legacyReactNativeHost, null);
			return cachedReactHost;
		}
		FLog.w(TAG, "Unable to resolve ReactHost.");
		return null;
	}

	private static boolean isActivityUsable(@Nullable Activity activity) {
		return activity != null && !activity.isFinishing() && !activity.isDestroyed();
	}

	@Nullable
	private static ViewGroup getDecorView(@NonNull Activity activity) {
		Window window = activity.getWindow();
		return window != null ? (ViewGroup) window.getDecorView() : null;
	}
}
