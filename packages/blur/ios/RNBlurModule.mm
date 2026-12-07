#import "RNBlurModule.h"
#import "RNBlurSupport.h"

#import <UIKit/UIKit.h>

BOOL RNBlurIsLiquidGlassAvailable(void) {
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
	if (@available(iOS 26.0, *)) {
		id compatFlag = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"UIDesignRequiresCompatibility"];
		if ([compatFlag isKindOfClass:[NSNumber class]] && [(NSNumber *)compatFlag boolValue]) {
			return NO;
		}
		return NSClassFromString(@"UIGlassEffect") != nil;
	}
#endif
	return NO;
}

@implementation RNBlurModule

RCT_EXPORT_MODULE(RNBlur)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeBlurSpecJSI>(params);
}

- (facebook::react::ModuleConstants<JS::NativeBlur::Constants>)getConstants {
	return facebook::react::typedConstants<JS::NativeBlur::Constants::Builder>({
		.isLiquidGlassSupported = static_cast<bool>(RNBlurIsLiquidGlassAvailable()),
		.isNativeBlurSupported = true,
	});
}

- (facebook::react::ModuleConstants<JS::NativeBlur::Constants>)constantsToExport {
	return [self getConstants];
}

- (NSNumber *)isReduceTransparencyEnabled {
	return @(UIAccessibilityIsReduceTransparencyEnabled());
}

@end
