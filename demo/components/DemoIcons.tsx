import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

export type DemoIconName =
	| 'layers'
	| 'refresh'
	| 'sheet'
	| 'cards'
	| 'keyboard'
	| 'overlay'
	| 'crop'
	| 'loader'
	| 'picker'
	| 'chevron-left'
	| 'chevron-right'
	| 'close'
	| 'check'
	| 'sparkles'
	| 'bell'
	| 'sliders'
	| 'grid'
	| 'document'
	| 'folder'
	| 'archive'
	| 'share'
	| 'blur'
	| 'video'
	| 'audio'
	| 'camera'
	| 'pager';

interface DemoIconProps {
	name: DemoIconName;
	size?: number;
	color?: string;
	strokeWidth?: number;
}

export function DemoIcon({
	name,
	size = 20,
	color = '#18181B',
	strokeWidth = 1.8,
}: DemoIconProps) {
	const common = {
		stroke: color,
		strokeWidth,
		strokeLinecap: 'round' as const,
		strokeLinejoin: 'round' as const,
		fill: 'none',
	};

	return (
		<Svg width={size} height={size} viewBox="0 0 24 24">
			{name === 'layers' && (
				<>
					<Path d="M12 3L3 8l9 5 9-5-9-5z" {...common} />
					<Path d="M3 12.5l9 5 9-5" {...common} />
					<Path d="M3 17l9 5 9-5" {...common} />
				</>
			)}
			{name === 'refresh' && (
				<>
					<Path d="M20 11a8 8 0 0 0-14.9-3" {...common} />
					<Polyline points="4 4 4.8 8.3 9 7.5" {...common} />
					<Path d="M4 13a8 8 0 0 0 14.9 3" {...common} />
					<Polyline points="20 20 19.2 15.7 15 16.5" {...common} />
				</>
			)}
			{name === 'sheet' && (
				<>
					<Rect x="3" y="4" width="18" height="16" rx="4" {...common} />
					<Line x1="3" y1="12" x2="21" y2="12" {...common} />
					<Line x1="9.5" y1="15.5" x2="14.5" y2="15.5" {...common} />
				</>
			)}
			{name === 'cards' && (
				<>
					<Rect x="5" y="5" width="14" height="14" rx="3" {...common} />
					<Path d="M2.5 8v8" {...common} />
					<Path d="M21.5 8v8" {...common} />
				</>
			)}
			{name === 'keyboard' && (
				<>
					<Rect x="2.5" y="5.5" width="19" height="13" rx="3" {...common} />
					<Line x1="6.5" y1="9.5" x2="7.5" y2="9.5" {...common} />
					<Line x1="10.5" y1="9.5" x2="11.5" y2="9.5" {...common} />
					<Line x1="14.5" y1="9.5" x2="17.5" y2="9.5" {...common} />
					<Line x1="6.5" y1="12.5" x2="8.5" y2="12.5" {...common} />
					<Line x1="11.5" y1="12.5" x2="13.5" y2="12.5" {...common} />
					<Line x1="16.5" y1="12.5" x2="17.5" y2="12.5" {...common} />
					<Line x1="8" y1="15.5" x2="16" y2="15.5" {...common} />
				</>
			)}
			{name === 'overlay' && (
				<>
					<Rect x="4" y="4" width="11" height="11" rx="3" {...common} />
					<Path d="M10 15v2a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3v-4a3 3 0 0 0-3-3h-2" {...common} />
				</>
			)}
			{name === 'crop' && (
				<>
					<Path d="M6.5 3v12.5a2 2 0 0 0 2 2H21" {...common} />
					<Path d="M3 6.5h12.5a2 2 0 0 1 2 2V21" {...common} />
				</>
			)}
			{name === 'loader' && (
				<>
					<Line x1="12" y1="3" x2="12" y2="6.5" {...common} />
					<Line x1="12" y1="17.5" x2="12" y2="21" {...common} />
					<Line x1="4.8" y1="6.2" x2="7.3" y2="8.7" {...common} />
					<Line x1="16.7" y1="15.3" x2="19.2" y2="17.8" {...common} />
					<Line x1="3" y1="12" x2="6.5" y2="12" {...common} />
					<Line x1="17.5" y1="12" x2="21" y2="12" {...common} />
					<Line x1="4.8" y1="17.8" x2="7.3" y2="15.3" {...common} />
					<Line x1="16.7" y1="8.7" x2="19.2" y2="6.2" {...common} />
				</>
			)}
			{name === 'picker' && (
				<>
					<Rect x="4" y="4" width="16" height="16" rx="4" {...common} />
					<Line x1="7.5" y1="9.5" x2="16.5" y2="9.5" {...common} />
					<Line x1="7.5" y1="14.5" x2="16.5" y2="14.5" {...common} />
					<Circle cx="12" cy="12" r="0.8" fill={color} />
				</>
			)}
			{name === 'chevron-left' && <Polyline points="15 6 9 12 15 18" {...common} />}
			{name === 'chevron-right' && <Polyline points="9 6 15 12 9 18" {...common} />}
			{name === 'close' && (
				<>
					<Line x1="6" y1="6" x2="18" y2="18" {...common} />
					<Line x1="18" y1="6" x2="6" y2="18" {...common} />
				</>
			)}
			{name === 'check' && <Polyline points="5 12.5 9.8 17 19 7.5" {...common} />}
			{name === 'sparkles' && (
				<>
					<Path
						d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
						{...common}
					/>
					<Line x1="18.5" y1="4.5" x2="18.5" y2="7.5" {...common} />
					<Line x1="17" y1="6" x2="20" y2="6" {...common} />
				</>
			)}
			{name === 'bell' && (
				<>
					<Path
						d="M6.5 16.5h11l-1.3-2.2a6 6 0 0 1-.8-3V10a3.4 3.4 0 0 0-6.8 0v1.3a6 6 0 0 1-.8 3L6.5 16.5z"
						{...common}
					/>
					<Path d="M10 19a2.2 2.2 0 0 0 4 0" {...common} />
				</>
			)}
			{name === 'sliders' && (
				<>
					<Line x1="4" y1="7" x2="20" y2="7" {...common} />
					<Line x1="4" y1="12" x2="20" y2="12" {...common} />
					<Line x1="4" y1="17" x2="20" y2="17" {...common} />
					<Circle cx="9" cy="7" r="2" fill="#FFFFFF" stroke={color} strokeWidth={strokeWidth} />
					<Circle cx="15" cy="12" r="2" fill="#FFFFFF" stroke={color} strokeWidth={strokeWidth} />
					<Circle cx="10" cy="17" r="2" fill="#FFFFFF" stroke={color} strokeWidth={strokeWidth} />
				</>
			)}
			{name === 'grid' && (
				<>
					<Rect x="4" y="4" width="6.5" height="6.5" rx="2" {...common} />
					<Rect x="13.5" y="4" width="6.5" height="6.5" rx="2" {...common} />
					<Rect x="4" y="13.5" width="6.5" height="6.5" rx="2" {...common} />
					<Rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" {...common} />
				</>
			)}
			{name === 'document' && (
				<>
					<Path d="M6.5 3.5h7.5l4.5 4.5v12.5a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5V5a1.5 1.5 0 0 1 1.5-1.5z" {...common} />
					<Polyline points="14 3.5 14 8.5 18.5 8.5" {...common} />
					<Line x1="8.5" y1="12.5" x2="15.5" y2="12.5" {...common} />
					<Line x1="8.5" y1="16" x2="13.5" y2="16" {...common} />
				</>
			)}
			{name === 'folder' && (
				<Path
					d="M3.5 6.5A2 2 0 0 1 5.5 4.5h4.2l2 2.2h6.8a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5z"
					{...common}
				/>
			)}
			{name === 'archive' && (
				<>
					<Rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5" {...common} />
					<Path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9" {...common} />
					<Line x1="10" y1="13.5" x2="14" y2="13.5" {...common} />
				</>
			)}
			{name === 'share' && (
				<>
					<Path d="M12 3.5v11" {...common} />
					<Polyline points="8 7.5 12 3.5 16 7.5" {...common} />
					<Path d="M5 13.5v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" {...common} />
				</>
			)}
			{name === 'blur' && (
				<>
					<Circle cx="10" cy="10" r="5.5" {...common} />
					<Circle cx="14.5" cy="14.5" r="5" {...common} strokeDasharray="2.2 2.2" />
				</>
			)}
			{name === 'video' && (
				<>
					<Rect x="3" y="5.5" width="18" height="13" rx="3" {...common} />
					<Path d="M10 9.5l5 2.5-5 2.5v-5z" {...common} />
				</>
			)}
			{name === 'audio' && (
				<>
					<Line x1="4" y1="10" x2="4" y2="14" {...common} />
					<Line x1="8" y1="6.5" x2="8" y2="17.5" {...common} />
					<Line x1="12" y1="4" x2="12" y2="20" {...common} />
					<Line x1="16" y1="7.5" x2="16" y2="16.5" {...common} />
					<Line x1="20" y1="10" x2="20" y2="14" {...common} />
				</>
			)}
			{name === 'camera' && (
				<>
					<Path
						d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.3-2h5l1.3 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8z"
						{...common}
					/>
					<Circle cx="12" cy="12.5" r="3" {...common} />
				</>
			)}
			{name === 'pager' && (
				<>
					<Rect x="4.5" y="4.5" width="15" height="12" rx="2.5" {...common} />
					<Path d="M2.5 8v5" {...common} />
					<Path d="M21.5 8v5" {...common} />
					<Circle cx="9" cy="19.5" r="0.9" fill={color} />
					<Circle cx="12" cy="19.5" r="0.9" fill={color} />
					<Circle cx="15" cy="19.5" r="0.9" fill={color} />
				</>
			)}
		</Svg>
	);
}
