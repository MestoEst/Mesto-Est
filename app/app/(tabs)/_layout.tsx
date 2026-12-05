import { Slot, usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LegacyPortal } from '../../src/features/legacy/LegacyPortal';
import { theme } from '../../src/theme';
import { nativeTabPath, tabFromPath, tabs, type TabName } from '../../src/tabs';
import { TabIcon } from '../../src/ui/TabIcon';

export default function TabLayout() {
  const router = useRouter();
  const tab = tabFromPath(usePathname());
  const [revision, setRevision] = useState(0);
  function select(next: TabName) {
    if (next === tab) return; // Do not reload a form on a repeated tab tap.
    setRevision(n => n + 1);
    router.replace(nativeTabPath(next));
  }
  return <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.page}>
    <LegacyPortal tab={tab} revision={revision} onRoute={next => {
      if (next !== tab) router.replace(nativeTabPath(next));
    }} />
    {/* Expo Router outlet stays mounted. The four route files are markers until
        their native screens replace the transitional portal. */}
    <Slot />
    <View style={styles.shell}>
      <View style={styles.bar} accessibilityRole="tablist">
        {tabs.map(item => {
          const focused = tab === item.name;
          const color = focused ? theme.ink : theme.navInactive;
          return <Pressable key={item.name} accessibilityRole="tab" accessibilityLabel={item.label}
            accessibilityState={{ selected: focused }} onPress={() => select(item.name)}
            style={({ pressed }) => [styles.tab, focused && styles.active, pressed && styles.pressed]}>
            <TabIcon name={item.icon} color={color} />
            {focused && <Text numberOfLines={1} style={styles.label}>{item.label}</Text>}
          </Pressable>;
        })}
      </View>
    </View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  shell: { backgroundColor: theme.background, paddingTop: 6, paddingBottom: 14, paddingHorizontal: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, padding: 6, borderRadius: theme.pill, backgroundColor: theme.ink },
  tab: { flex: 1, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: theme.pill, gap: 6, paddingHorizontal: 4 },
  active: { flex: 2, backgroundColor: theme.accent },
  label: { color: theme.ink, fontSize: 14, fontWeight: '500', flexShrink: 1 },
  pressed: { opacity: 0.8 },
});
