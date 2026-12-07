import Navigation from 'hybrid-navigation';

import AudioDemo from './AudioDemo';
import AudioPlayerScreen from './AudioPlayerScreen';
import AudioRecorderScreen from './AudioRecorderScreen';
import SoundEffectScreen from './SoundEffectScreen';
import AudioSessionScreen from './AudioSessionScreen';

export function registerAudioComponent() {
	Navigation.registerComponent('AudioDemo', () => AudioDemo);
	Navigation.registerComponent('AudioPlayerScreen', () => AudioPlayerScreen);
	Navigation.registerComponent('AudioRecorderScreen', () => AudioRecorderScreen);
	Navigation.registerComponent('SoundEffectScreen', () => SoundEffectScreen);
	Navigation.registerComponent('AudioSessionScreen', () => AudioSessionScreen);
}
