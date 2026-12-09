package com.reactnative.wheelpicker.wheel;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.text.TextPaint;
import android.text.TextUtils;
import android.util.AttributeSet;
import android.view.Choreographer;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;

import androidx.annotation.Nullable;

/**
 * 3D cylindrical wheel picker view aligned with iOS UIPickerView visuals and scroll physics.
 */
public class WheelView extends View {

    private static final float DEFAULT_FONT_SIZE_DP = 14f;
    private static final float DEFAULT_ITEM_HEIGHT_DP = 36f;
    private static final int DEFAULT_TEXT_COLOR = Color.BLACK;

    // Perspective distance expressed as a multiple of cylinder radius (matches UIPickerView curvature).
    private static final float PERSPECTIVE_DISTANCE_RATIO = 4.5f;
    private static final double MAX_VISIBLE_RADIAN = Math.PI * 0.5 - 0.01;
    private static final float OUTER_ALPHA_BASE = 0.48f;
    private static final double OUTER_ALPHA_POWER = 2.2;

    // iOS UIPickerView-like scroll physics constants.
    private static final float FLING_DECAY_LAMBDA = 4.2f; // ~0.9958/ms exponential decay
    private static final float SPRING_OMEGA_SNAP = 16f;
    private static final float SPRING_OMEGA_TAP = 13f;
    private static final float SPRING_OMEGA_BOUNCE = 14f;
    private static final float RUBBER_BAND_COEFF = 0.55f;
    private static final float SETTLE_POSITION_EPSILON_PX = 0.5f;
    private static final float SETTLE_VELOCITY_EPSILON_DP = 10f;
    private static final float MAX_FLING_VELOCITY_DP = 6000f;
    private static final long MAX_TAP_DURATION_MS = 500L;
    private static final long MIN_HAPTIC_INTERVAL_MS = 18L;

    private static final int ANIM_NONE = 0;
    private static final int ANIM_FLING = 1;
    private static final int ANIM_SPRING = 2;

    private final float density;
    private final int touchSlop;
    private final int minFlingVelocity;
    private final int maxFlingVelocity;
    private final float settleVelocityEpsilonPx;

    private final TextPaint paintCenterText = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint paintOuterText = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix transformMatrix = new Matrix();
    private final float[] matrixValues = new float[9];

    @Nullable
    private WheelAdapter<?> adapter;
    @Nullable
    private OnItemSelectedListener onItemSelectedListener;

    private Typeface typeface = Typeface.DEFAULT;
    private float textSizePx;
    private float itemHeight;
    private int textColorCenter = DEFAULT_TEXT_COLOR;
    private int textColorOut = DEFAULT_TEXT_COLOR;
    private boolean isLoop = false;

    // Cached geometry updated on size / itemHeight / font changes.
    private int viewWidth;
    private int viewHeight;
    private float cylinderRadius;
    private float cameraDistance;
    private float firstLineY;
    private float secondLineY;
    private float textBaselineY;
    private float halfTextSpan;

    // Continuous scroll offset in pixels where k * itemHeight places item k at center.
    private float scrollOffset = 0f;
    private int pendingSelectedIndex = 0;

    // Touch / drag state.
    @Nullable
    private VelocityTracker velocityTracker;
    private boolean isDragging = false;
    private boolean wasAnimatingOnDown = false;
    private float downY = 0f;
    private float lastTouchY = 0f;
    private long downTimeMs = 0L;
    private float rawDragOffset = 0f;

    // Haptic tick state.
    private int lastTickRow = 0;
    private long lastHapticTimeMs = 0L;

    // VSync-driven animation state (UI thread only).
    private int animMode = ANIM_NONE;
    private boolean frameCallbackScheduled = false;
    private boolean animNotifyOnSettle = false;
    private boolean animFlingHasSnapTarget = false;
    private long animStartTimeNanos = 0L;
    private float animStartOffset = 0f;
    private float animTargetOffset = 0f;
    private float animInitialVelocity = 0f;
    private float animDecayLambda = FLING_DECAY_LAMBDA;
    private float animSpringOmega = SPRING_OMEGA_SNAP;

    private final Choreographer.FrameCallback frameCallback = new Choreographer.FrameCallback() {
        @Override
        public void doFrame(long frameTimeNanos) {
            frameCallbackScheduled = false;
            if (animMode == ANIM_NONE) {
                return;
            }
            stepAnimation(frameTimeNanos);
            if (animMode != ANIM_NONE) {
                scheduleNextFrame();
            }
        }
    };

    public WheelView(Context context) {
        this(context, null);
    }

    public WheelView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        density = context.getResources().getDisplayMetrics().density;
        ViewConfiguration vc = ViewConfiguration.get(context);
        touchSlop = vc.getScaledTouchSlop();
        minFlingVelocity = vc.getScaledMinimumFlingVelocity();
        maxFlingVelocity = Math.min(
            vc.getScaledMaximumFlingVelocity(),
            Math.round(MAX_FLING_VELOCITY_DP * density)
        );
        settleVelocityEpsilonPx = SETTLE_VELOCITY_EPSILON_DP * density;

        textSizePx = DEFAULT_FONT_SIZE_DP * density;
        itemHeight = DEFAULT_ITEM_HEIGHT_DP * density;

        initPaints();
        updateFontMetrics();
    }

    private void initPaints() {
        paintCenterText.setColor(textColorCenter);
        paintCenterText.setTypeface(typeface);
        paintCenterText.setTextSize(textSizePx);
        paintCenterText.setTextAlign(Paint.Align.CENTER);
        paintCenterText.setSubpixelText(true);

        paintOuterText.setColor(textColorOut);
        paintOuterText.setTypeface(typeface);
        paintOuterText.setTextSize(textSizePx);
        paintOuterText.setTextAlign(Paint.Align.CENTER);
        paintOuterText.setSubpixelText(true);
    }

    private void updateFontMetrics() {
        Paint.FontMetrics fm = paintCenterText.getFontMetrics();
        textBaselineY = -(fm.ascent + fm.descent) * 0.5f;
        halfTextSpan = Math.max(itemHeight * 0.5f, (fm.descent - fm.ascent) * 0.5f + 2f);
    }

    private void updateGeometry() {
        if (viewHeight <= 0) {
            return;
        }
        float halfHeight = viewHeight * 0.5f;
        cylinderRadius = Math.max(halfHeight, itemHeight * 0.5f);
        cameraDistance = cylinderRadius * PERSPECTIVE_DISTANCE_RATIO;
        firstLineY = halfHeight - itemHeight * 0.5f;
        secondLineY = halfHeight + itemHeight * 0.5f;
        updateFontMetrics();
    }

    public boolean isCyclicEffective() {
        return isLoop && getItemsCount() > 1;
    }

    public boolean isLoop() {
        return isLoop;
    }

    public void setCyclic(boolean cyclic) {
        if (this.isLoop == cyclic) {
            return;
        }
        this.isLoop = cyclic;
        if (!isCyclicEffective()) {
            int current = getCurrentItem();
            stopAnimation();
            scrollOffset = current * itemHeight;
            lastTickRow = current;
        }
        invalidate();
    }

    public void setTypeface(@Nullable Typeface font) {
        Typeface next = font != null ? font : Typeface.DEFAULT;
        if (this.typeface == next) {
            return;
        }
        this.typeface = next;
        paintCenterText.setTypeface(next);
        paintOuterText.setTypeface(next);
        updateFontMetrics();
        invalidate();
    }

    public void setTextSize(float sizeDp) {
        if (sizeDp <= 0f) {
            return;
        }
        float nextPx = sizeDp * density;
        if (Math.abs(this.textSizePx - nextPx) < 0.01f) {
            return;
        }
        this.textSizePx = nextPx;
        paintCenterText.setTextSize(nextPx);
        paintOuterText.setTextSize(nextPx);
        updateFontMetrics();
        invalidate();
    }

    public void setItemHeight(float heightPx) {
        float clamped = Math.max(1f, heightPx);
        if (Math.abs(this.itemHeight - clamped) < 0.01f) {
            return;
        }
        float rowPosition = this.itemHeight > 0f ? (this.scrollOffset / this.itemHeight) : 0f;
        this.itemHeight = clamped;
        if (animMode != ANIM_NONE) {
            stopAnimation();
            this.scrollOffset = Math.round(rowPosition) * this.itemHeight;
        } else {
            this.scrollOffset = rowPosition * this.itemHeight;
        }
        updateGeometry();
        requestLayout();
        invalidate();
    }

    public float getItemHeight() {
        return itemHeight;
    }

    public void setTextColorCenter(int color) {
        if (this.textColorCenter == color) {
            return;
        }
        this.textColorCenter = color;
        paintCenterText.setColor(color);
        invalidate();
    }

    public void setTextColorOut(int color) {
        if (this.textColorOut == color) {
            return;
        }
        this.textColorOut = color;
        paintOuterText.setColor(color);
        invalidate();
    }

    public void setAdapter(@Nullable WheelAdapter<?> adapter) {
        this.adapter = adapter;
        int count = getItemsCount();
        stopAnimation();
        if (count == 0) {
            scrollOffset = 0f;
            lastTickRow = 0;
        } else {
            int clamped = clampIndex(pendingSelectedIndex, count);
            scrollOffset = clamped * itemHeight;
            lastTickRow = clamped;
        }
        invalidate();
    }

    @Nullable
    public WheelAdapter<?> getAdapter() {
        return adapter;
    }

    public int getItemsCount() {
        return adapter != null ? adapter.getItemsCount() : 0;
    }

    public void setOnItemSelectedListener(@Nullable OnItemSelectedListener listener) {
        this.onItemSelectedListener = listener;
    }

    public void setCurrentItem(int index) {
        stopAnimation();
        pendingSelectedIndex = Math.max(0, index);
        int count = getItemsCount();
        int clamped = count > 0 ? clampIndex(index, count) : 0;
        scrollOffset = clamped * itemHeight;
        lastTickRow = clamped;
        invalidate();
    }

    public int getCurrentItem() {
        int count = getItemsCount();
        if (count <= 0 || itemHeight <= 0f) {
            return 0;
        }
        int nearestRow = Math.round(scrollOffset / itemHeight);
        if (isCyclicEffective()) {
            return wrapIndex(nearestRow, count);
        }
        return clampIndex(nearestRow, count);
    }

    public void stopScroll() {
        stopAnimation();
        recycleVelocityTracker();
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int defaultHeight = Math.round((itemHeight * 16f) / (float) Math.PI);
        int width = resolveSize(0, widthMeasureSpec);
        int height = resolveSize(defaultHeight, heightMeasureSpec);
        setMeasuredDimension(width, height);
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        viewWidth = w;
        viewHeight = h;
        updateGeometry();
    }

    @Override
    protected void onDetachedFromWindow() {
        super.onDetachedFromWindow();
        stopScroll();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int count = getItemsCount();
        if (adapter == null || count <= 0 || viewWidth <= 0 || viewHeight <= 0 || itemHeight <= 0f || cylinderRadius <= 0f) {
            return;
        }

        float centerX = viewWidth * 0.5f;
        float centerY = viewHeight * 0.5f;
        float invD = 1f / cameraDistance;
        float availableWidth = Math.max(0f, viewWidth - getPaddingLeft() - getPaddingRight());
        boolean cyclic = isCyclicEffective();

        int baseRow = Math.round(scrollOffset / itemHeight);
        int maxDelta = (int) Math.ceil((Math.PI * 0.5 * cylinderRadius) / itemHeight) + 1;

        for (int delta = -maxDelta; delta <= maxDelta; delta++) {
            int virtualRow = baseRow + delta;
            if (!cyclic && (virtualRow < 0 || virtualRow >= count)) {
                continue;
            }

            float arcOffset = virtualRow * itemHeight - scrollOffset;
            double radian = arcOffset / cylinderRadius;
            if (Math.abs(radian) >= MAX_VISIBLE_RADIAN) {
                continue;
            }

            int logicalIndex = cyclic ? wrapIndex(virtualRow, count) : virtualRow;
            Object rawItem = adapter.getItem(logicalIndex);
            String text = rawItem != null ? rawItem.toString() : "";
            if (text.isEmpty()) {
                continue;
            }

            CharSequence drawText = text;
            if (availableWidth > 0f && paintCenterText.measureText(text) > availableWidth) {
                drawText = TextUtils.ellipsize(text, paintCenterText, availableWidth, TextUtils.TruncateAt.END);
            }

            float cos = (float) Math.cos(radian);
            float sin = (float) Math.sin(radian);

            // Build exact 3D cylinder tangent perspective projection matrix around (centerX, centerY).
            matrixValues[0] = 1f;
            matrixValues[1] = 0f;
            matrixValues[2] = 0f;
            matrixValues[3] = 0f;
            matrixValues[4] = cos;
            matrixValues[5] = cylinderRadius * sin;
            matrixValues[6] = 0f;
            matrixValues[7] = sin * invD;
            matrixValues[8] = 1f + cylinderRadius * (1f - cos) * invD;
            transformMatrix.setValues(matrixValues);
            transformMatrix.postTranslate(centerX, centerY);

            float topY = projectY(-halfTextSpan, cos, sin, invD) + centerY;
            float bottomY = projectY(halfTextSpan, cos, sin, invD) + centerY;

            if (topY >= firstLineY && bottomY <= secondLineY) {
                // Entirely within center selection band.
                canvas.save();
                canvas.concat(transformMatrix);
                canvas.drawText(drawText, 0, drawText.length(), 0f, textBaselineY, paintCenterText);
                canvas.restore();
            } else if (bottomY <= firstLineY || topY >= secondLineY) {
                // Entirely outside center selection band.
                int outAlpha = computeOuterAlpha(radian);
                if (outAlpha > 0) {
                    paintOuterText.setAlpha(outAlpha);
                    canvas.save();
                    canvas.concat(transformMatrix);
                    canvas.drawText(drawText, 0, drawText.length(), 0f, textBaselineY, paintOuterText);
                    canvas.restore();
                }
            } else {
                // Straddling center selection band boundary: clip in screen space before applying the
                // identical 3D matrix so glyphs align sub-pixel seamlessly across the color transition.
                canvas.save();
                canvas.clipRect(0f, firstLineY, viewWidth, secondLineY);
                canvas.concat(transformMatrix);
                canvas.drawText(drawText, 0, drawText.length(), 0f, textBaselineY, paintCenterText);
                canvas.restore();

                int outAlpha = computeOuterAlpha(radian);
                if (outAlpha > 0) {
                    paintOuterText.setAlpha(outAlpha);
                    if (topY < firstLineY) {
                        canvas.save();
                        canvas.clipRect(0f, 0f, viewWidth, firstLineY);
                        canvas.concat(transformMatrix);
                        canvas.drawText(drawText, 0, drawText.length(), 0f, textBaselineY, paintOuterText);
                        canvas.restore();
                    }
                    if (bottomY > secondLineY) {
                        canvas.save();
                        canvas.clipRect(0f, secondLineY, viewWidth, viewHeight);
                        canvas.concat(transformMatrix);
                        canvas.drawText(drawText, 0, drawText.length(), 0f, textBaselineY, paintOuterText);
                        canvas.restore();
                    }
                }
            }
        }
    }

    private float projectY(float localY, float cos, float sin, float invD) {
        float yPrime = localY * cos + cylinderRadius * sin;
        float wPrime = localY * sin * invD + 1f + cylinderRadius * (1f - cos) * invD;
        return yPrime / wPrime;
    }

    private int computeOuterAlpha(double radian) {
        double cosVal = Math.max(0.0, Math.cos(radian));
        float factor = (float) (OUTER_ALPHA_BASE * Math.pow(cosVal, OUTER_ALPHA_POWER));
        return Math.round(Color.alpha(textColorOut) * factor);
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override
    public boolean onTouchEvent(MotionEvent event) {
        int count = getItemsCount();
        if (count <= 0 || itemHeight <= 0f) {
            return false;
        }

        int action = event.getActionMasked();
        switch (action) {
            case MotionEvent.ACTION_DOWN: {
                wasAnimatingOnDown = (animMode != ANIM_NONE);
                stopAnimation();
                isDragging = false;
                downY = event.getY();
                lastTouchY = downY;
                downTimeMs = event.getEventTime();
                rawDragOffset = computeRawOffsetFromVisual(scrollOffset);
                lastTickRow = getFeedbackRow();

                recycleVelocityTracker();
                velocityTracker = VelocityTracker.obtain();
                velocityTracker.addMovement(event);
                return true;
            }

            case MotionEvent.ACTION_MOVE: {
                if (velocityTracker != null) {
                    velocityTracker.addMovement(event);
                }
                float y = event.getY();
                float dy = lastTouchY - y;
                lastTouchY = y;

                if (!isDragging && Math.abs(y - downY) > touchSlop) {
                    isDragging = true;
                }

                if (isDragging) {
                    rawDragOffset += dy;
                    if (isCyclicEffective()) {
                        scrollOffset = rawDragOffset;
                    } else {
                        scrollOffset = applyRubberBand(rawDragOffset, 0f, getMaxOffset(), getRubberBandDimension());
                    }
                    checkAndTriggerTickHaptic();
                    invalidate();
                }
                return true;
            }

            case MotionEvent.ACTION_UP: {
                float scrollVelocity = 0f;
                if (velocityTracker != null) {
                    velocityTracker.addMovement(event);
                    velocityTracker.computeCurrentVelocity(1000, maxFlingVelocity);
                    // Finger moving up (negative y velocity) increases scrollOffset.
                    scrollVelocity = -velocityTracker.getYVelocity();
                    recycleVelocityTracker();
                }

                if (!isDragging) {
                    handleTapRelease(event.getY(), event.getEventTime() - downTimeMs);
                } else {
                    handleDragRelease(scrollVelocity);
                }
                return true;
            }

            case MotionEvent.ACTION_CANCEL: {
                recycleVelocityTracker();
                boolean shouldSettle = isDragging
                    || wasAnimatingOnDown
                    || Math.abs(scrollOffset - nearestValidOffset()) >= SETTLE_POSITION_EPSILON_PX;
                isDragging = false;
                wasAnimatingOnDown = false;
                if (shouldSettle) {
                    handleDragRelease(0f);
                }
                return true;
            }

            default:
                return super.onTouchEvent(event);
        }
    }

    private void handleTapRelease(float tapY, long durationMs) {
        if (wasAnimatingOnDown) {
            // Tapping a spinning wheel catches it and settles on the nearest item (matches UIPickerView).
            float target = nearestValidOffset();
            if (Math.abs(scrollOffset - target) < SETTLE_POSITION_EPSILON_PX) {
                animTargetOffset = target;
                finishSettle(true);
            } else {
                startSpringTo(target, 0f, SPRING_OMEGA_SNAP, true);
            }
            return;
        }

        if (durationMs <= MAX_TAP_DURATION_MS) {
            int tappedRow = findTappedVirtualRow(tapY);
            int currentRow = Math.round(scrollOffset / itemHeight);
            if (!isCyclicEffective()) {
                int count = getItemsCount();
                tappedRow = clampIndex(tappedRow, count);
                currentRow = clampIndex(currentRow, count);
            }
            float targetOffset = tappedRow * itemHeight;
            if (tappedRow != currentRow) {
                startSpringTo(targetOffset, 0f, SPRING_OMEGA_TAP, true);
            } else if (Math.abs(scrollOffset - targetOffset) >= SETTLE_POSITION_EPSILON_PX) {
                startSpringTo(targetOffset, 0f, SPRING_OMEGA_SNAP, true);
            }
        } else {
            float target = nearestValidOffset();
            if (Math.abs(scrollOffset - target) >= SETTLE_POSITION_EPSILON_PX) {
                startSpringTo(target, 0f, SPRING_OMEGA_SNAP, true);
            }
        }
    }

    private void handleDragRelease(float velocityPxPerSec) {
        boolean cyclic = isCyclicEffective();
        float maxOffset = getMaxOffset();

        if (!cyclic && (scrollOffset < 0f || scrollOffset > maxOffset)) {
            float boundary = scrollOffset < 0f ? 0f : maxOffset;
            float adjustedVel = velocityPxPerSec;
            // Dampen outward velocity when releasing from an already rubber-banded position.
            if ((scrollOffset < 0f && adjustedVel < 0f) || (scrollOffset > maxOffset && adjustedVel > 0f)) {
                adjustedVel *= 0.35f;
            }
            float maxBounceVel = getMaxBounceVelocity();
            adjustedVel = clamp(adjustedVel, -maxBounceVel, maxBounceVel);
            startSpringTo(boundary, adjustedVel, SPRING_OMEGA_BOUNCE, true);
            return;
        }

        if (Math.abs(velocityPxPerSec) >= minFlingVelocity) {
            startFling(velocityPxPerSec);
            return;
        }

        float target = nearestValidOffset();
        if (Math.abs(scrollOffset - target) < SETTLE_POSITION_EPSILON_PX) {
            animTargetOffset = target;
            finishSettle(true);
        } else {
            startSpringTo(target, velocityPxPerSec, SPRING_OMEGA_SNAP, true);
        }
    }

    private void startFling(float velocityPxPerSec) {
        float v0 = clamp(velocityPxPerSec, -maxFlingVelocity, maxFlingVelocity);
        boolean cyclic = isCyclicEffective();
        float maxOffset = getMaxOffset();
        float projected = scrollOffset + v0 / FLING_DECAY_LAMBDA;

        if (!cyclic && (projected < 0f || projected > maxOffset)) {
            // Free exponential deceleration until crossing the boundary, then spring bounce back.
            animMode = ANIM_FLING;
            animFlingHasSnapTarget = false;
            animNotifyOnSettle = true;
            animStartTimeNanos = System.nanoTime();
            animStartOffset = scrollOffset;
            animInitialVelocity = v0;
            animDecayLambda = FLING_DECAY_LAMBDA;
            animTargetOffset = projected < 0f ? 0f : maxOffset;
            scheduleNextFrame();
            return;
        }

        float snappedTarget = Math.round(projected / itemHeight) * itemHeight;
        if (!cyclic) {
            snappedTarget = clamp(snappedTarget, 0f, maxOffset);
        }

        float delta = snappedTarget - scrollOffset;
        if (Math.abs(delta) < SETTLE_POSITION_EPSILON_PX) {
            animTargetOffset = snappedTarget;
            finishSettle(true);
            return;
        }

        // Single continuous exponential arrival matching initial velocity v0 and exact landing target.
        if (delta * v0 > 0f && Math.abs(delta) >= itemHeight * 0.6f) {
            float lambdaEff = v0 / delta;
            if (lambdaEff >= FLING_DECAY_LAMBDA * 0.5f && lambdaEff <= FLING_DECAY_LAMBDA * 2.2f) {
                animMode = ANIM_FLING;
                animFlingHasSnapTarget = true;
                animNotifyOnSettle = true;
                animStartTimeNanos = System.nanoTime();
                animStartOffset = scrollOffset;
                animTargetOffset = snappedTarget;
                animInitialVelocity = v0;
                animDecayLambda = lambdaEff;
                scheduleNextFrame();
                return;
            }
        }

        // Short toss (< ~1 item) or direction reversal: critically damped spring directly to target.
        startSpringTo(snappedTarget, v0, SPRING_OMEGA_SNAP, true);
    }

    private void startSpringTo(float targetOffset, float initialVelocity, float omega, boolean notifyOnSettle) {
        animMode = ANIM_SPRING;
        animNotifyOnSettle = notifyOnSettle;
        animStartTimeNanos = System.nanoTime();
        animStartOffset = scrollOffset;
        animTargetOffset = targetOffset;
        animInitialVelocity = initialVelocity;
        animSpringOmega = omega;
        scheduleNextFrame();
    }

    private void stepAnimation(long frameTimeNanos) {
        float t = Math.max(0f, (frameTimeNanos - animStartTimeNanos) * 1e-9f);

        if (animMode == ANIM_FLING) {
            double expTerm = Math.exp(-animDecayLambda * t);
            if (animFlingHasSnapTarget) {
                float delta = animTargetOffset - animStartOffset;
                float remaining = (float) (delta * expTerm);
                float velocity = remaining * animDecayLambda;
                scrollOffset = animTargetOffset - remaining;
                checkAndTriggerTickHaptic();

                if ((Math.abs(remaining) < SETTLE_POSITION_EPSILON_PX && Math.abs(velocity) < settleVelocityEpsilonPx)
                        || t > 4.0f) {
                    finishSettle(animNotifyOnSettle);
                    return;
                }
            } else {
                float traveled = (float) ((animInitialVelocity / animDecayLambda) * (1.0 - expTerm));
                float velocity = (float) (animInitialVelocity * expTerm);
                scrollOffset = animStartOffset + traveled;
                checkAndTriggerTickHaptic();

                float maxOffset = getMaxOffset();
                if (scrollOffset < 0f || scrollOffset > maxOffset) {
                    float boundary = scrollOffset < 0f ? 0f : maxOffset;
                    float maxBounceVel = getMaxBounceVelocity();
                    float impactVel = clamp(velocity * RUBBER_BAND_COEFF, -maxBounceVel, maxBounceVel);
                    // Transition seamlessly into boundary overshoot + spring bounce without a 1-frame snap.
                    scrollOffset = applyRubberBand(scrollOffset, 0f, maxOffset, getRubberBandDimension());
                    animMode = ANIM_SPRING;
                    animStartTimeNanos = frameTimeNanos;
                    animStartOffset = scrollOffset;
                    animTargetOffset = boundary;
                    animInitialVelocity = impactVel;
                    animSpringOmega = SPRING_OMEGA_BOUNCE;
                    invalidate();
                    return;
                }

                if (Math.abs(velocity) < settleVelocityEpsilonPx || t > 4.0f) {
                    float target = nearestValidOffset();
                    startSpringTo(target, velocity, SPRING_OMEGA_SNAP, animNotifyOnSettle);
                    invalidate();
                    return;
                }
            }
            invalidate();
            return;
        }

        if (animMode == ANIM_SPRING) {
            float u0 = animStartOffset - animTargetOffset;
            float v0 = animInitialVelocity;
            float omega = animSpringOmega;
            double expTerm = Math.exp(-omega * t);
            float c2 = v0 + omega * u0;
            float u = (float) ((u0 + c2 * t) * expTerm);
            float v = (float) ((v0 - omega * c2 * t) * expTerm);

            scrollOffset = animTargetOffset + u;
            checkAndTriggerTickHaptic();

            if ((Math.abs(u) < SETTLE_POSITION_EPSILON_PX && Math.abs(v) < settleVelocityEpsilonPx) || t > 3.0f) {
                finishSettle(animNotifyOnSettle);
                return;
            }
            invalidate();
        }
    }

    private void finishSettle(boolean notify) {
        animMode = ANIM_NONE;
        if (frameCallbackScheduled) {
            Choreographer.getInstance().removeFrameCallback(frameCallback);
            frameCallbackScheduled = false;
        }
        scrollOffset = animTargetOffset;
        normalizeCyclicOffset();
        int settledIndex = getCurrentItem();
        pendingSelectedIndex = settledIndex;
        lastTickRow = getFeedbackRow();
        invalidate();

        if (notify && onItemSelectedListener != null && getItemsCount() > 0) {
            onItemSelectedListener.onItemSelected(settledIndex);
        }
    }

    private void stopAnimation() {
        animMode = ANIM_NONE;
        if (frameCallbackScheduled) {
            Choreographer.getInstance().removeFrameCallback(frameCallback);
            frameCallbackScheduled = false;
        }
    }

    private void scheduleNextFrame() {
        if (!frameCallbackScheduled) {
            frameCallbackScheduled = true;
            Choreographer.getInstance().postFrameCallback(frameCallback);
        }
    }

    private void normalizeCyclicOffset() {
        int count = getItemsCount();
        if (!isCyclicEffective() || count <= 0 || itemHeight <= 0f) {
            return;
        }
        float totalSpan = count * itemHeight;
        float mod = scrollOffset % totalSpan;
        scrollOffset = mod < 0f ? mod + totalSpan : mod;
    }

    private float nearestValidOffset() {
        int count = getItemsCount();
        if (count <= 0 || itemHeight <= 0f) {
            return 0f;
        }
        int row = Math.round(scrollOffset / itemHeight);
        if (!isCyclicEffective()) {
            row = clampIndex(row, count);
        }
        return row * itemHeight;
    }

    private int findTappedVirtualRow(float tapY) {
        int count = getItemsCount();
        if (count <= 0 || viewHeight <= 0 || itemHeight <= 0f || cylinderRadius <= 0f) {
            return 0;
        }
        int baseRow = Math.round(scrollOffset / itemHeight);
        int maxDelta = (int) Math.ceil((Math.PI * 0.5 * cylinderRadius) / itemHeight) + 1;
        float invD = 1f / cameraDistance;
        float centerY = viewHeight * 0.5f;
        boolean cyclic = isCyclicEffective();

        int bestRow = baseRow;
        float bestDist = Float.MAX_VALUE;

        for (int delta = -maxDelta; delta <= maxDelta; delta++) {
            int virtualRow = baseRow + delta;
            if (!cyclic && (virtualRow < 0 || virtualRow >= count)) {
                continue;
            }
            float arcOffset = virtualRow * itemHeight - scrollOffset;
            double radian = arcOffset / cylinderRadius;
            if (Math.abs(radian) >= MAX_VISIBLE_RADIAN) {
                continue;
            }
            float cos = (float) Math.cos(radian);
            float sin = (float) Math.sin(radian);
            float projectedCenterY = projectY(0f, cos, sin, invD) + centerY;
            float dist = Math.abs(tapY - projectedCenterY);
            if (dist < bestDist) {
                bestDist = dist;
                bestRow = virtualRow;
            }
        }
        return bestRow;
    }

    private int getFeedbackRow() {
        int count = getItemsCount();
        if (count <= 0 || itemHeight <= 0f) {
            return 0;
        }
        int row = Math.round(scrollOffset / itemHeight);
        if (!isCyclicEffective()) {
            return clampIndex(row, count);
        }
        return row;
    }

    private void checkAndTriggerTickHaptic() {
        int currentRow = getFeedbackRow();
        if (currentRow == lastTickRow) {
            return;
        }
        lastTickRow = currentRow;
        long now = SystemClock.uptimeMillis();
        if (now - lastHapticTimeMs < MIN_HAPTIC_INTERVAL_MS) {
            return;
        }
        lastHapticTimeMs = now;
        int constant = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
            ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
            : HapticFeedbackConstants.CLOCK_TICK;
        performHapticFeedback(constant);
    }

    private float getMaxOffset() {
        int count = getItemsCount();
        return count > 1 ? (count - 1) * itemHeight : 0f;
    }

    private float getRubberBandDimension() {
        return Math.max(viewHeight, itemHeight * 4f);
    }

    private float getMaxBounceVelocity() {
        return Math.max(viewHeight, itemHeight * 4f) * 2.5f;
    }

    private float computeRawOffsetFromVisual(float visualOffset) {
        if (isCyclicEffective()) {
            return visualOffset;
        }
        float maxOffset = getMaxOffset();
        float dim = getRubberBandDimension();
        if (visualOffset < 0f) {
            return -invertRubberBandDistance(-visualOffset, dim);
        }
        if (visualOffset > maxOffset) {
            return maxOffset + invertRubberBandDistance(visualOffset - maxOffset, dim);
        }
        return visualOffset;
    }

    private static float applyRubberBand(float rawOffset, float minOffset, float maxOffset, float dimension) {
        if (rawOffset < minOffset) {
            return minOffset - rubberBandDistance(minOffset - rawOffset, dimension);
        }
        if (rawOffset > maxOffset) {
            return maxOffset + rubberBandDistance(rawOffset - maxOffset, dimension);
        }
        return rawOffset;
    }

    private static float rubberBandDistance(float offset, float dimension) {
        if (dimension <= 0f || offset <= 0f) {
            return 0f;
        }
        return (offset * RUBBER_BAND_COEFF * dimension) / (dimension + RUBBER_BAND_COEFF * offset);
    }

    private static float invertRubberBandDistance(float visualOffset, float dimension) {
        if (dimension <= 0f || visualOffset <= 0f) {
            return 0f;
        }
        float clamped = Math.min(visualOffset, dimension * 0.95f);
        return (clamped * dimension) / (RUBBER_BAND_COEFF * (dimension - clamped));
    }

    private void recycleVelocityTracker() {
        if (velocityTracker != null) {
            velocityTracker.recycle();
            velocityTracker = null;
        }
    }

    private static int clampIndex(int index, int count) {
        if (count <= 0) {
            return 0;
        }
        return Math.max(0, Math.min(index, count - 1));
    }

    private static int wrapIndex(int index, int count) {
        if (count <= 0) {
            return 0;
        }
        int mod = index % count;
        return mod < 0 ? mod + count : mod;
    }

    private static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }
}
