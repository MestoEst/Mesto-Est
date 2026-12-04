import { Tabs } from 'expo-router';
import { theme } from '../../src/theme';

export default function TabLayout() {
  return <Tabs screenOptions={{headerStyle: {backgroundColor: theme.background}, headerTintColor: theme.ink, tabBarActiveTintColor: theme.ink, tabBarInactiveTintColor: theme.muted, tabBarActiveBackgroundColor: theme.accent, tabBarStyle: {backgroundColor: theme.white}}}>
    <Tabs.Screen name="index" options={{ title: 'Карта' }} />
    <Tabs.Screen name="rent" options={{ title: 'Аренда' }} />
    <Tabs.Screen name="offer" options={{ title: 'Сдать' }} />
    <Tabs.Screen name="account" options={{ title: 'Аккаунт' }} />
  </Tabs>;
}
