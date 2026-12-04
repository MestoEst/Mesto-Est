import { Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../../src/theme';
import { tabFor, tabs } from '../../src/tabs';
import { Brand } from '../../src/ui/Brand';
import { TabIcon } from '../../src/ui/TabIcon';

export default function TabLayout() {
  return <Tabs screenOptions={{
    headerStyle: { backgroundColor: theme.background },
    headerTitle: () => <Brand />,
    headerTitleAlign: 'left', headerShadowVisible: false, headerTintColor: theme.ink,
  }} tabBar={({ state, navigation, insets }) => (
    <View style={[styles.shell, { paddingBottom: 14 + insets.bottom, paddingLeft: 14 + insets.left, paddingRight: 14 + insets.right }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const tab = tabFor(route.name);
          if (!tab) return null;
          const focused = state.index === index;
          const color = focused ? theme.ink : theme.navInactive;
          return <Pressable key={route.key} accessibilityRole="tab" accessibilityLabel={tab.label}
            accessibilityState={{ selected: focused }}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
            }}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            style={({ pressed }) => [styles.tab, focused && styles.active, pressed && styles.pressed]}>
            <TabIcon name={tab.icon} color={color} />
            {focused && <Text numberOfLines={1} style={styles.label}>{tab.label}</Text>}
          </Pressable>;
        })}
      </View>
    </View>
  )}>
    {tabs.map(tab => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label, headerShown: tab.name !== 'index' }} />)}
  </Tabs>;
}
const styles = StyleSheet.create({
  shell: { backgroundColor: theme.background, paddingTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, padding: 6, borderRadius: theme.pill, backgroundColor: theme.ink },
  tab: { flex: 1, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: theme.pill, gap: 6, paddingHorizontal: 4 },
  active: { flex: 2, backgroundColor: theme.accent },
  label: { color: theme.ink, fontSize: 14, fontWeight: '500', flexShrink: 1 },
  pressed: { opacity: 0.8 },
});
