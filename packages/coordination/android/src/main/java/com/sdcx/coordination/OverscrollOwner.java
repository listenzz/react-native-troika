package com.sdcx.coordination;

public interface OverscrollOwner {
	int OVERSCROLL_NONE = 0;
	int OVERSCROLL_TOP = 1;
	int OVERSCROLL_BOTTOM = 1 << 1;

	int getOverscrollOwnership();

	default boolean isOverscrollHandledExternally() {
		return true;
	}
}
