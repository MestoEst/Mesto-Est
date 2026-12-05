import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { ActionButton } from '../../ui/ActionButton';
import ParkingDiagnostics from '../map/ParkingDiagnostics';
import { allowLegacyNavigation, canFinishNavigation, isCurrentNavigation, legacyPageTab, legacyPageUrl, routeBridge, routeFromMessage } from '../map/navigation';
import type { TabName } from '../../tabs';
import { theme } from '../../theme';

const LOAD_TIMEOUT_MS = 20000;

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
  const attempt = useRef(1);
  const [source, setSource] = useState<{ uri: string } | null>(() => requested ? { uri: legacyPageUrl(base, tab, attempt.current) } : null);
  const currentSource = useRef(source?.uri ?? '');
  const failed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState(false);
  const [processRevision, setProcessRevision] = useState(0);
  const processLost = useRef(false);

  function clearDeadline() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  function fail(message: string) {
    clearDeadline();
    failed.current = true;
    setError(message);
  }
  function startDeadline(uri: string) {
    clearDeadline();
    timer.current = setTimeout(() => {
      if (currentSource.current === uri && pending.current !== null) {
        fail('Сервер не ответил вовремя. Повторите загрузку.');
        web.current?.stopLoading();
      }
    }, LOAD_TIMEOUT_MS);
  }
  function navigate(next: TabName) {
    const uri = legacyPageUrl(base, next, ++attempt.current);
    currentSource.current = uri;
    active.current = next;
    pending.current = next;
    failed.current = false;
    setError(null);
    setDiagnostics(false);
    setSource({ uri });
    startDeadline(uri);
    if (processLost.current) {
      processLost.current = false;
      setProcessRevision(n => n + 1);
    }
  }

  useEffect(() => {
    if (currentSource.current && pending.current !== null) startDeadline(currentSource.current);
    return clearDeadline;
  }, []);

  useEffect(() => {
    const explicit = previousRevision.current !== revision;
    previousRevision.current = revision;
    if (!requested || (!explicit && active.current === tab)) return;
    navigate(tab);
  }, [tab, revision, requested]);

  function acceptRoute(next: TabName) {
    active.current = next;
    if (next !== tab) onRoute(next);
    if (next !== 'index') setDiagnostics(false);
  }
  function retry() {
    if (requested) navigate(tab);
  }
  function processTerminated() {
    processLost.current = true;
    fail('Мобильная страница остановлена системой. Повторите загрузку; может потребоваться снова войти.');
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
      <WebView key={processRevision} ref={web} style={styles.web} source={source}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => allowLegacyNavigation(request.url, source.uri)}
        javaScriptEnabled domStorageEnabled incognito cacheEnabled={false} sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false} allowFileAccess={false} mixedContentMode="never"
        setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false}
        startInLoadingState renderLoading={() => <View style={styles.loading}><ActivityIndicator accessibilityLabel="Загрузка" /></View>}
        onLoad={event => {
          if (failed.current || !isCurrentNavigation(event.nativeEvent.url, currentSource.current, pending.current === null)) return;
          const next = legacyPageTab(event.nativeEvent.url, currentSource.current);
          if (!next || !canFinishNavigation(pending.current, next)) return;
          pending.current = null;
          clearDeadline();
          acceptRoute(next);
          web.current?.injectJavaScript(routeBridge(currentSource.current));
        }}
        onMessage={event => {
          if (failed.current || pending.current !== null) return;
          const next = routeFromMessage(event.nativeEvent.data, event.nativeEvent.url, currentSource.current);
          if (next) acceptRoute(next);
        }}
        onError={event => { if (isCurrentNavigation(event.nativeEvent.url, currentSource.current, pending.current === null)) fail('Не удалось открыть приложение. Проверьте сеть и HTTPS-адрес тестового сервера.'); }}
        onHttpError={event => { if (isCurrentNavigation(event.nativeEvent.url, currentSource.current, pending.current === null)) fail(`Сервер: HTTP ${event.nativeEvent.statusCode}`); }}
        onContentProcessDidTerminate={processTerminated}
        onRenderProcessGone={processTerminated} />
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
