const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const envPort = Number.parseInt(process.env.RCT_METRO_PORT || '', 10);

const config =
	Number.isInteger(envPort) && envPort > 0
		? {
				server: {
					port: envPort,
				},
			}
		: {};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
