import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from '../../src/ui/ActionButton';
import ParkingDiagnostics from '../../src/features/map/ParkingDiagnostics';
import { allowMapNavigation, parkingMapUrl } from '../../src/features/map/navigation';
import { theme } from '../../src/theme';

export default function MapScreen() {
  const [diagnostics, setDiagnostics] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  let uri: string | null = null;
  let configError: string | null = null;
  try { uri = parkingMapUrl(process.env.EXPO_PUBLIC_API_URL); }
  catch (e) { configError = e instanceof Error ? e.message : 'Некорректный адрес сервера'; }
  const sourceUrl = uri;
  function retry() { setError(null); setRevision(n => n + 1); }
  return <SafeAreaView edges={['top', 'left', 'right']} style={styles.page}>
    <View style={styles.toolbar}>
      <Text style={styles.note}>Тестовый контур. Отметки не гарантируют доступность. Не вводите реальные персональные данные.</Text>
      <ActionButton compact label={diagnostics ? 'Вернуться к карте' : 'Проверить API'} onPress={() => setDiagnostics(v => !v)} />
    </View>
    {diagnostics ? <ParkingDiagnostics /> : configError ? <Text style={styles.error} accessibilityRole="alert">{configError}</Text> :
      Platform.OS === 'web' ? <Text style={styles.error}>Мобильная карта предназначена для iOS и Android. Для браузера используйте существующую страницу Django /map.</Text> :
      error ? <View style={styles.failure}><Text accessibilityRole="alert" style={styles.error}>{error}</Text><ActionButton label="Повторить" onPress={retry} /></View> :
      sourceUrl && <WebView key={revision} style={styles.map} source={{uri:sourceUrl}}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => allowMapNavigation(request.url, sourceUrl)}
        javaScriptEnabled domStorageEnabled incognito sharedCookiesEnabled={false}
        thirdPartyCookiesEnabled={false} allowFileAccess={false} mixedContentMode="never"
        setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false}
        startInLoadingState renderLoading={() => <View style={styles.loading}><ActivityIndicator accessibilityLabel="Загрузка карты" /></View>}
        onError={() => setError('Не удалось открыть карту. Проверьте сеть и HTTPS-адрес тестового сервера.')}
        onHttpError={event => { if (allowMapNavigation(event.nativeEvent.url, sourceUrl)) setError(`Сервер карты: HTTP ${event.nativeEvent.statusCode}`); }} />}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page:{flex:1,backgroundColor:theme.background}, toolbar:{paddingHorizontal:16,paddingVertical:8,gap:6,backgroundColor:theme.surface},
  note:{color:theme.muted,fontSize:12,lineHeight:17}, map:{flex:1,backgroundColor:theme.land},
  error:{padding:16,color:theme.ink,fontSize:15}, failure:{padding:16,gap:12},
  loading:{...StyleSheet.absoluteFillObject,alignItems:'center',justifyContent:'center',backgroundColor:theme.background}
});
