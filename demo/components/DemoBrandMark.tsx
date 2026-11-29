import React from 'react';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

interface DemoBrandMarkProps {
	size?: number;
}

/**
 * Vector twin of the MyUiDemo / Troika launch icon:
 * three harmonized stacked sheets on matte obsidian.
 */
export function DemoBrandMark({ size = 40 }: DemoBrandMarkProps) {
	return (
		<Svg width={size} height={size} viewBox="0 0 120 120">
			<Defs>
				<RadialGradient id="brandSheen" cx="50%" cy="18%" r="54%">
					<Stop offset="0" stopColor="#3B82F6" stopOpacity="0.2" />
					<Stop offset="1" stopColor="#181A20" stopOpacity="0" />
				</RadialGradient>
				<LinearGradient id="brandBack" x1="0" y1="0" x2="1" y2="1">
					<Stop offset="0" stopColor="#5B9BFF" />
					<Stop offset="1" stopColor="#2563EB" />
				</LinearGradient>
				<LinearGradient id="brandMid" x1="0" y1="0" x2="0" y2="1">
					<Stop offset="0" stopColor="#E5EAF1" />
					<Stop offset="1" stopColor="#BCC7D6" />
				</LinearGradient>
				<LinearGradient id="brandFront" x1="0" y1="0" x2="0" y2="1">
					<Stop offset="0" stopColor="#FFFFFF" />
					<Stop offset="1" stopColor="#F2F4F7" />
				</LinearGradient>
			</Defs>
			<Rect x="0" y="0" width="120" height="120" rx="28" fill="#181A20" />
			<Rect x="0" y="0" width="120" height="120" rx="28" fill="url(#brandSheen)" />
			<Rect x="40" y="27" width="40" height="25" rx="7" fill="url(#brandBack)" />
			<Rect x="34" y="39" width="52" height="30" rx="8" fill="url(#brandMid)" />
			<Rect x="28" y="52" width="64" height="39" rx="10" fill="url(#brandFront)" />
			<Rect x="51" y="59" width="18" height="2.6" rx="1.3" fill="#18181B" fillOpacity="0.16" />
			<Rect x="43" y="71" width="23" height="5.4" rx="2.7" fill="#18181B" />
			<Circle cx="73.5" cy="73.7" r="2.7" fill="#2563EB" />
		</Svg>
	);
}
