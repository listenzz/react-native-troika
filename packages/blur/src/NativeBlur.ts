import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
	getConstants(): {
		isLiquidGlassSupported: boolean;
		isNativeBlurSupported: boolean;
	};
	isReduceTransparencyEnabled(): boolean;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNBlur');
