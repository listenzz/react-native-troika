package com.sdcx.coordination;

public interface GestureClaimParticipant {
	int POLICY_DEFAULT = 0;
	int POLICY_EXCLUSIVE_VERTICAL = 1;
	int POLICY_HORIZONTAL_PREFERRED = 2;

	int getGestureClaimPolicy();
}
