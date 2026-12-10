import Navigation from 'hybrid-navigation';

import PdfViewerDemo from './PdfViewerDemo';
import PdfReaderScreen from './PdfReaderScreen';
import PdfPagerScreen from './PdfPagerScreen';

export function registerPdfViewerComponent() {
	Navigation.registerComponent('PdfViewerDemo', () => PdfViewerDemo);
	Navigation.registerComponent('PdfReaderScreen', () => PdfReaderScreen, {
		options: {
			statusBarStyle: 'dark-content',
		},
	});
	Navigation.registerComponent('PdfPagerScreen', () => PdfPagerScreen, {
		options: {
			statusBarStyle: 'dark-content',
		},
	});
}
