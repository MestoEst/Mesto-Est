import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { ActionButton } from '../../ui/ActionButton';
import ParkingDiagnostics from '../map/ParkingDiagnostics';
import { allowLegacyNavigation, canFinishNavigation, legacyPageTab, legacyPageUrl, routeBridge, routeFromMessage } from '../map/navigation';
import type { TabName } from '../../tabs';
import { theme } from '../../theme';

interface Props {
  tab: TabName;
  revision: number;
  onRoute: (tab: TabName) => void;
}

// One WebView, kept mounted across the four native routes. Django owns the
// same-origin session and CSRF cookies; nothing is copied to native storage.
export function LegacyPortal({ tab, revision, onRoute }: Props) {
  const base = process.env.EXPO_PUBLIC_API_URL;
  let requested: string | null = null;
  let configError: string | null = null;
  try { requested = legacyPageUrl(base, tab); }
  catch (e) { configError = e instanceof Error ? e.message : 'Некорректный адрес сервера'; }
  const web = useRef<WebView>(null);
  const active = useRef<TabName>(tab);
  const pending = useRef<TabName | null>(tab);
  const previousRevision = useRef(revision);
  const [source, setSource] = useState<{ uri: string } | null>(() => requested ? { uri: requested } : null);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState(false);

  useEffect(() => {
    const explicit = previousRevision.current !== revision;
    previousRevision.current = revision;
    if (!requested || (!explicit && active.current === tab)) return;
    active.current = tab;
    pending.current = tab;
    setError(null);
    setDiagnostics(false);
    if (source?.uri === requested) {
      // A History API transition may have changed the page without changing source.
      // Return to the tab's canonical URL without remounting the cookie store.
      web.current?.injectJavaScript(`window.location.replace(${JSON.stringify(requested)}); true;`);
    } else setSource({ uri: requested });
  }, [tab, revision, requested, source?.uri]);

  function acceptRoute(next: TabName) {
    active.current = next;
    if (next !== tab) onRoute(next);
    if (next !== 'index') setDiagnostics(false);
  }
  function retry() {
    setError(null);
    setDiagnostics(false);
    pending.current = tab;
    if (requested && source?.uri !== requested) setSource({ uri: requested });
    else web.current?.reload();
  }
  if (configError) return <View style={styles.failure}><Text accessibilityRole="alert" style={styles.error}>{configError}</Text></View>;
  if (Platform.OS === 'web') return <View style={styles.failure}><Text style={styles.note}>Для браузера используйте существующую веб-версию Django. Эта оболочка предназначена для iOS и Android.</Text></View>;
  if (!source) return null;
  return <View style={styles.page}>
    <View style={styles.toolbar}>
      <Text style={styles.note}>Закрытый тестовый контур. Только вымышленные данные. Отметки не гарантируют доступность.</Text>
      {tab === 'index' && <ActionButton compact label={diagnostics ? 'Вернуться к карте' : 'Проверить API'} onPress={() => setDiagnostics(v => !v)} />}
    </View>
    {diagnostics && <View style={styles.content}><ParkingDiagnostics /></View>}
    {error && !diagnostics && <View style={styles.failure}><Text accessibilityRole="alert" style={styles.error}>{error}</Text><ActionButton label="Повторить" onPress={retry} /></View>}
    <View style={[styles.content, (diagnostics || error) && styles.hidden]}>
      <WebView ref={web} style={styles.web} source={source}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => allowLegacyNavigation(request.url, source.uri)}
        javaScriptEnabled domStorageEnabled incognito cacheEnabled={false} sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false} allowFileAccess={false} mixedContentMode="never"
        setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false}
        startInLoadingState renderLoading={() => <View style={styles.loading}><ActivityIndicator accessibilityLabel="Загрузка" /></View>}
        onLoad={event => {
          const next = legacyPageTab(event.nativeEvent.url, source.uri);
          if (!next || !canFinishNavigation(pending.current, next)) return;
          pending.current = null;
          acceptRoute(next);
          web.current?.injectJavaScript(routeBridge(source.uri));
        }}
        onMessage={event => {
          if (pending.current !== null) return;
          const next = routeFromMessage(event.nativeEvent.data, event.nativeEvent.url, source.uri);
          if (next) acceptRoute(next);
        }}
        onError={() => setError('Не удалось открыть приложение. Проверьте сеть и HTTPS-адрес тестового сервера.')}
        onHttpError={event => { if (allowLegacyNavigation(event.nativeEvent.url, source.uri)) setError(`Сервер: HTTP ${event.nativeEvent.statusCode}`); }} />
    </View>
  </View>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  content: { flex: 1 }, hidden: { display: 'none' },
  toolbar: { paddingHorizontal: 16, paddingVertical: 8, gap: 6, backgroundColor: theme.surface },
  note: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  web: { flex: 1, backgroundColor: theme.land },
  error: { color: theme.ink, fontSize: 15 },
  failure: { flex: 1, padding: 16, gap: 12 },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background },
});
