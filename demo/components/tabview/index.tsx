import * as React from 'react';
import { StyleSheet } from 'react-native';
import {
	TabView,
	TabBar,
	SceneMap,
	NavigationState,
	SceneRendererProps,
} from 'react-native-tab-view';
import { demoTheme } from '../DemoKit';
import Article from './Shared/Article';
import Albums from './Shared/Albums';
import Chat from './Shared/Chat';
import Contacts from './Shared/Contacts';

type State = NavigationState<{
	key: string;
	title: string;
}>;

const AutoWidthTabBarExample = () => {
	const [index, onIndexChange] = React.useState(1);
	const [routes] = React.useState([
		{ key: 'article', title: 'Article' },
		{ key: 'contacts', title: 'Contacts' },
		{ key: 'albums', title: 'Albums' },
		{ key: 'chat', title: 'Chat' },
		{ key: 'long', title: 'Featured Guide' },
		{ key: 'medium', title: 'Notes' },
	]);

	const renderTabBar = (props: SceneRendererProps & { navigationState: State }) => (
		<TabBar
			{...props}
			scrollEnabled
			activeColor={demoTheme.colors.text}
			inactiveColor={demoTheme.colors.muted}
			indicatorStyle={styles.indicator}
			style={styles.tabbar}
			tabStyle={styles.tabStyle}
		/>
	);

	const renderScene = SceneMap({
		albums: Albums,
		contacts: Contacts,
		article: Article,
		chat: Chat,
		long: Article,
		medium: Article,
	});

	return (
		<TabView
			navigationState={{
				index,
				routes,
			}}
			renderScene={renderScene}
			renderTabBar={renderTabBar}
			onIndexChange={onIndexChange}
		/>
	);
};

AutoWidthTabBarExample.title = 'Scrollable tab bar (auto width)';
AutoWidthTabBarExample.backgroundColor = demoTheme.colors.surface;
AutoWidthTabBarExample.appbarElevation = 0;

export default AutoWidthTabBarExample;

const styles = StyleSheet.create({
	tabbar: {
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
		elevation: 0,
		shadowOpacity: 0,
	},
	indicator: {
		backgroundColor: demoTheme.colors.accent,
		height: 2.5,
		borderRadius: 1.5,
	},
	tabStyle: {
		width: 'auto',
		paddingHorizontal: 16,
	},
});
