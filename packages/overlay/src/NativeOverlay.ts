import type { TurboModule, CodegenTypes } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type OverlayMetricsEvent = {
	frameX: CodegenTypes.Double;
	frameY: CodegenTypes.Double;
	frameWidth: CodegenTypes.Double;
	frameHeight: CodegenTypes.Double;
	insetTop: CodegenTypes.Double;
	insetRight: CodegenTypes.Double;
	insetBottom: CodegenTypes.Double;
	insetLeft: CodegenTypes.Double;
};

export interface Spec extends TurboModule {
	setHost(moduleName: string, visible: boolean, passThroughTouches: boolean): void;
	getMetrics(): OverlayMetricsEvent;
	readonly onMetricsChange: CodegenTypes.EventEmitter<OverlayMetricsEvent>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('OverlayHost');
