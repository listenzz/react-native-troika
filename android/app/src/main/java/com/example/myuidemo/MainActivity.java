package com.example.myuidemo;

import com.navigation.androidx.AwesomeFragment;
import com.reactnative.hybridnavigation.ReactAppCompatActivity;

public class MainActivity extends ReactAppCompatActivity {

	@Override
	protected void setActivityRootFragmentSync(AwesomeFragment fragment) {
		super.setActivityRootFragmentSync(fragment);
		getWindow().setBackgroundDrawableResource(R.color.app_background);
	}
}
