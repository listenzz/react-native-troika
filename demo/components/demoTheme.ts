export const demoTheme = {
	colors: {
		background: '#F7F7F5',
		surface: '#FFFFFF',
		surfaceMuted: '#EFECE6',
		surfacePressed: '#F4F2ED',
		text: '#18181B',
		textSecondary: '#4B5563',
		muted: '#6B7280',
		subtle: '#9CA3AF',
		line: '#E4E2DC',
		lineSoft: '#EFECE6',
		accent: '#18181B',
		brand: '#2563EB',
		// Restrained semantic palette for interactive controls and status states
		blue: '#2563EB',
		cyan: '#0E7490',
		green: '#15803D',
		amber: '#B45309',
		rose: '#BE123C',
		indigo: '#3B5BDB',
		violet: '#6D28D9',
		orange: '#C2410C',
	},
	radii: {
		xs: 8,
		sm: 10,
		md: 12,
		lg: 16,
		xl: 20,
		pill: 999,
	},
};

export function demoTint(color: string, alpha: string) {
	if (color.startsWith('#') && color.length === 7) {
		return `${color}${alpha}`;
	}
	return '#EFECE6';
}
