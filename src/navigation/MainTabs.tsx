import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { Platform, StyleSheet, Text, View } from 'react-native';

import DeviceSpecsScreen from '../screens/tabs/DeviceSpecsScreen';
import StoreScreen from '../screens/tabs/StoreScreen';
import CommunityScreen from '../screens/tabs/CommunityScreen';
import ChatsScreen from '../screens/tabs/ChatsScreen';
import AdvancedScreen from '../screens/tabs/AdvancedScreen';
import { colors, spacing, typography } from '../theme/tokens';
import type { MainTabParamList } from './types';

const Tab = createBottomTabNavigator<MainTabParamList>();

type IoniconName = keyof typeof Ionicons.glyphMap;

const TAB_META: Record<
  keyof MainTabParamList,
  { label: string; icon: IoniconName; iconActive: IoniconName }
> = {
  DeviceSpecs: { label: 'Device', icon: 'phone-portrait-outline', iconActive: 'phone-portrait' },
  Store: { label: 'Sensi', icon: 'game-controller-outline', iconActive: 'game-controller' },
  Community: { label: 'Community', icon: 'megaphone-outline', iconActive: 'megaphone' },
  Chats: { label: 'Chats', icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
  Advanced: { label: 'Advanced', icon: 'grid-outline', iconActive: 'grid' },
};

function TabIcon({
  name,
  focused,
}: {
  name: keyof MainTabParamList;
  focused: boolean;
}) {
  const meta = TAB_META[name];
  return (
    <View style={styles.tabItem}>
      <Ionicons
        name={focused ? meta.iconActive : meta.icon}
        size={22}
        color={focused ? colors.primaryBright : colors.textFaint}
      />
      <Text style={[styles.tabLabel, focused && styles.tabLabelActive]} numberOfLines={1}>
        {meta.label}
      </Text>
      {focused ? <View style={styles.activeDot} /> : null}
    </View>
  );
}

/** The five fixed main sections — this navigation never changes. */
export function MainTabs() {
  return (
    <Tab.Navigator
      initialRouteName="DeviceSpecs"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: styles.tabBar,
        tabBarHideOnKeyboard: true,
        tabBarIcon: ({ focused }) => (
          <TabIcon name={route.name as keyof MainTabParamList} focused={focused} />
        ),
        sceneStyle: { backgroundColor: 'transparent' },
      })}
    >
      <Tab.Screen name="DeviceSpecs" component={DeviceSpecsScreen} />
      <Tab.Screen name="Store" component={StoreScreen} />
      <Tab.Screen name="Community" component={CommunityScreen} />
      <Tab.Screen name="Chats" component={ChatsScreen} />
      <Tab.Screen name="Advanced" component={AdvancedScreen} />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: 'rgba(8, 10, 20, 0.82)',
    borderTopColor: colors.surfaceBorder,
    borderTopWidth: 1,
    height: Platform.OS === 'ios' ? 84 : 68,
    paddingTop: spacing.sm,
    paddingBottom: Platform.OS === 'ios' ? 22 : spacing.sm,
    elevation: 0,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minWidth: 56,
  },
  tabLabel: {
    color: colors.textFaint,
    fontSize: typography.tiny.fontSize,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  tabLabelActive: { color: colors.primaryBright },
  activeDot: {
    position: 'absolute',
    bottom: -7,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.primaryBright,
  },
});
