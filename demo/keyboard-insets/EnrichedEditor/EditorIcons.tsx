import React from 'react';
import Svg, { Circle, Line, Path, Polyline, Rect } from 'react-native-svg';

export type EditorIconName =
	| 'palette'
	| 'bold'
	| 'italic'
	| 'underline'
	| 'strike'
	| 'code'
	| 'quote'
	| 'code-block'
	| 'checkbox'
	| 'ul'
	| 'ol'
	| 'link'
	| 'at'
	| 'hash'
	| 'align-left'
	| 'align-center'
	| 'align-right'
	| 'keyboard-down'
	| 'keyboard'
	| 'undo'
	| 'redo'
	| 'reset'
	| 'chevron-right'
	| 'enter';

interface EditorIconProps {
	name: EditorIconName;
	size?: number;
	color?: string;
	strokeWidth?: number;
}

export function EditorIcon({
	name,
	size = 18,
	color = '#18181B',
	strokeWidth = 1.85,
}: EditorIconProps) {
	const common = {
		stroke: color,
		strokeWidth,
		strokeLinecap: 'round' as const,
		strokeLinejoin: 'round' as const,
		fill: 'none',
	};

	return (
		<Svg width={size} height={size} viewBox="0 0 24 24">
			{name === 'palette' && (
				<>
					<Path
						d="M12 3a9 9 0 1 0 0 18h1.2a2.3 2.3 0 0 0 1.6-3.9 2.2 2.2 0 0 1 1.6-3.7H18a3 3 0 0 0 3-3A7.4 7.4 0 0 0 12 3z"
						{...common}
					/>
					<Circle cx="7.8" cy="11" r="1.1" fill={color} />
					<Circle cx="10.8" cy="7.6" r="1.1" fill={color} />
					<Circle cx="15.2" cy="8.2" r="1.1" fill={color} />
				</>
			)}
			{name === 'bold' && (
				<>
					<Path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z" {...common} strokeWidth={2.2} />
					<Path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z" {...common} strokeWidth={2.2} />
				</>
			)}
			{name === 'italic' && (
				<>
					<Line x1="14.5" y1="5" x2="9.5" y2="19" {...common} />
					<Line x1="10.5" y1="5" x2="17" y2="5" {...common} />
					<Line x1="7" y1="19" x2="13.5" y2="19" {...common} />
				</>
			)}
			{name === 'underline' && (
				<>
					<Path d="M7 5v6.5a5 5 0 0 0 10 0V5" {...common} />
					<Line x1="5.5" y1="19.5" x2="18.5" y2="19.5" {...common} />
				</>
			)}
			{name === 'strike' && (
				<>
					<Path d="M16.5 7.5c-.6-1.6-2.3-2.5-4.5-2.5-2.6 0-4.3 1.3-4.3 3.2 0 1.4.9 2.3 2.7 2.8" {...common} />
					<Path d="M7.5 16.5c.7 1.6 2.4 2.5 4.7 2.5 2.7 0 4.5-1.3 4.5-3.3 0-1.2-.6-2-1.8-2.6" {...common} />
					<Line x1="4.5" y1="12" x2="19.5" y2="12" {...common} />
				</>
			)}
			{name === 'code' && (
				<>
					<Polyline points="8.5 8 4.5 12 8.5 16" {...common} />
					<Polyline points="15.5 8 19.5 12 15.5 16" {...common} />
					<Line x1="13.2" y1="6.5" x2="10.8" y2="17.5" {...common} />
				</>
			)}
			{name === 'quote' && (
				<>
					<Line x1="5" y1="6" x2="5" y2="18" {...common} strokeWidth={2.4} />
					<Line x1="9.5" y1="8.5" x2="19" y2="8.5" {...common} />
					<Line x1="9.5" y1="12.5" x2="18" y2="12.5" {...common} />
					<Line x1="9.5" y1="16.5" x2="15" y2="16.5" {...common} />
				</>
			)}
			{name === 'code-block' && (
				<>
					<Rect x="3.5" y="4.5" width="17" height="15" rx="3" {...common} />
					<Polyline points="9.5 9.5 7 12 9.5 14.5" {...common} />
					<Polyline points="14.5 9.5 17 12 14.5 14.5" {...common} />
				</>
			)}
			{name === 'checkbox' && (
				<>
					<Rect x="4" y="5" width="6" height="6" rx="1.5" {...common} />
					<Polyline points="5.6 8 6.8 9.2 8.8 6.8" {...common} strokeWidth={1.6} />
					<Line x1="13" y1="8" x2="20" y2="8" {...common} />
					<Rect x="4" y="13.5" width="6" height="6" rx="1.5" {...common} />
					<Line x1="13" y1="16.5" x2="20" y2="16.5" {...common} />
				</>
			)}
			{name === 'ul' && (
				<>
					<Circle cx="5.5" cy="7.5" r="1.2" fill={color} />
					<Circle cx="5.5" cy="12" r="1.2" fill={color} />
					<Circle cx="5.5" cy="16.5" r="1.2" fill={color} />
					<Line x1="10" y1="7.5" x2="19.5" y2="7.5" {...common} />
					<Line x1="10" y1="12" x2="19.5" y2="12" {...common} />
					<Line x1="10" y1="16.5" x2="19.5" y2="16.5" {...common} />
				</>
			)}
			{name === 'ol' && (
				<>
					<Path d="M4.8 6.5L6 5.5v4" {...common} strokeWidth={1.6} />
					<Path d="M4.5 14.5c0-.9.8-1.4 1.6-1.4s1.5.5 1.5 1.3c0 .8-.7 1.3-1.6 2l-1.5 1.1h3.2" {...common} strokeWidth={1.5} />
					<Line x1="10.5" y1="7.5" x2="19.5" y2="7.5" {...common} />
					<Line x1="10.5" y1="12" x2="19.5" y2="12" {...common} />
					<Line x1="10.5" y1="16.5" x2="19.5" y2="16.5" {...common} />
				</>
			)}
			{name === 'link' && (
				<>
					<Path d="M10.2 13.8a4 4 0 0 0 5.6 0l2.2-2.2a4 4 0 0 0-5.6-5.6l-1.2 1.2" {...common} />
					<Path d="M13.8 10.2a4 4 0 0 0-5.6 0L6 12.4a4 4 0 0 0 5.6 5.6l1.2-1.2" {...common} />
				</>
			)}
			{name === 'at' && (
				<>
					<Circle cx="12" cy="12" r="3.4" {...common} />
					<Path d="M15.4 12v1.2a2.4 2.4 0 0 0 4.8 0V12a8.2 8.2 0 1 0-3.2 6.5" {...common} />
				</>
			)}
			{name === 'hash' && (
				<>
					<Line x1="9.5" y1="4.5" x2="7.5" y2="19.5" {...common} />
					<Line x1="16.5" y1="4.5" x2="14.5" y2="19.5" {...common} />
					<Line x1="4.5" y1="9.5" x2="19.5" y2="9.5" {...common} />
					<Line x1="4.5" y1="14.5" x2="19.5" y2="14.5" {...common} />
				</>
			)}
			{name === 'align-left' && (
				<>
					<Line x1="4.5" y1="7" x2="19.5" y2="7" {...common} />
					<Line x1="4.5" y1="12" x2="14.5" y2="12" {...common} />
					<Line x1="4.5" y1="17" x2="17.5" y2="17" {...common} />
				</>
			)}
			{name === 'align-center' && (
				<>
					<Line x1="4.5" y1="7" x2="19.5" y2="7" {...common} />
					<Line x1="7" y1="12" x2="17" y2="12" {...common} />
					<Line x1="5.5" y1="17" x2="18.5" y2="17" {...common} />
				</>
			)}
			{name === 'align-right' && (
				<>
					<Line x1="4.5" y1="7" x2="19.5" y2="7" {...common} />
					<Line x1="9.5" y1="12" x2="19.5" y2="12" {...common} />
					<Line x1="6.5" y1="17" x2="19.5" y2="17" {...common} />
				</>
			)}
			{name === 'keyboard-down' && (
				<>
					<Rect x="3.5" y="5" width="17" height="10" rx="2.5" {...common} />
					<Line x1="7" y1="8.5" x2="8.5" y2="8.5" {...common} />
					<Line x1="11.2" y1="8.5" x2="12.8" y2="8.5" {...common} />
					<Line x1="15.5" y1="8.5" x2="17" y2="8.5" {...common} />
					<Line x1="8.5" y1="11.8" x2="15.5" y2="11.8" {...common} />
					<Polyline points="9.5 18 12 20.5 14.5 18" {...common} />
				</>
			)}
			{name === 'keyboard' && (
				<>
					<Rect x="3" y="6" width="18" height="12" rx="2.5" {...common} />
					<Line x1="6.8" y1="9.8" x2="8.2" y2="9.8" {...common} />
					<Line x1="11.3" y1="9.8" x2="12.7" y2="9.8" {...common} />
					<Line x1="15.8" y1="9.8" x2="17.2" y2="9.8" {...common} />
					<Line x1="8.5" y1="14" x2="15.5" y2="14" {...common} />
				</>
			)}
			{name === 'undo' && (
				<>
					<Polyline points="9 14 4 9 9 4" {...common} />
					<Path d="M20 20v-7a4 4 0 0 0-4-4H4" {...common} />
				</>
			)}
			{name === 'redo' && (
				<>
					<Polyline points="15 14 20 9 15 4" {...common} />
					<Path d="M4 20v-7a4 4 0 0 1 4-4h12" {...common} />
				</>
			)}
			{name === 'reset' && (
				<>
					<Path d="M4.5 12a7.5 7.5 0 1 0 2.1-5.2L4.5 9" {...common} />
					<Polyline points="4.5 4.8 4.5 9 8.7 9" {...common} />
				</>
			)}
			{name === 'chevron-right' && (
				<Polyline points="9.5 6 15.5 12 9.5 18" {...common} />
			)}
			{name === 'enter' && (
				<>
					<Path d="M19 6v5a4 4 0 0 1-4 4H6" {...common} />
					<Polyline points="10 11 6 15 10 19" {...common} />
				</>
			)}
		</Svg>
	);
}
