import { filterLibrary } from './librarySearch';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Directory, File } from 'expo-file-system';
import { nativeApplicationVersion } from 'expo-application';
import { channel as updateChannel, isEnabled as updatesEnabled } from 'expo-updates';
import { requireOptionalNativeModule } from 'expo';
import type { OcrResult } from 'expo-ocr-kit';
import { StatusBar } from 'expo-status-bar';
import { API, ApiError, request, type Book, type CoverResult, type FoundBook } from './api';
import { fetchNativeRelease, type NativeRelease } from './nativeRelease';
import appConfig from './app.json';

type Tab = 'settings' | 'library' | 'add';
const coverOcr = Platform.OS === 'web' ? null : requireOptionalNativeModule<{
  recognizeText(uri: string): Promise<OcrResult>;
}>('ExpoOcrKit');
const normalize = (value: string) => value.replace(/[\s-]/g, '').toUpperCase();
function validIsbn(value: string) {
  if (/^\d{9}[\dX]$/.test(value)) {
    return value.split('').reduce((sum, char, i) => sum + (char === 'X' ? 10 : Number(char)) * (10 - i), 0) % 11 === 0;
  }
  if (/^\d{13}$/.test(value)) {
    return value.split('').reduce((sum, char, i) => sum + Number(char) * (i % 2 ? 3 : 1), 0) % 10 === 0;
  }
  return false;
}

export default function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [tab, setTab] = useState<Tab>('library');
  const [admin, setAdmin] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<number[] | null>(null);
  const [updatingBook, setUpdatingBook] = useState<number | null>(null);
  const [isbn, setIsbn] = useState('');
  const [found, setFound] = useState<FoundBook | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanLocked = useRef(false);
  const [photographing, setPhotographing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cover, setCover] = useState<CoverResult | null>(null);
  const camera = useRef<CameraView>(null);
  const captureLocked = useRef(false);
  const [permission, askPermission] = useCameraPermissions();
  const [message, setMessage] = useState('');
  const [nativeRelease, setNativeRelease] = useState<NativeRelease | null>(null);

  useEffect(() => {
    if (__DEV__ || Platform.OS !== 'android' || !updatesEnabled || updateChannel !== 'production' || !nativeApplicationVersion) return;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 5000);
    void fetchNativeRelease(nativeApplicationVersion, appConfig.expo.extra.nativeReleaseRepository, request.signal)
      .then(release => { if (!request.signal.aborted) setNativeRelease(release); })
      .catch(() => undefined)
      .finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); request.abort(); };
  }, []);

  function offerNativeUpdate(release: NativeRelease) {
    Alert.alert(`Installer la version ${release.version}`,
      'Le navigateur téléchargera l’APK. Ouvre ensuite le fichier téléchargé et suis les instructions d’Android pour installer la mise à jour.', [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Télécharger l’APK', onPress: () => {
          void Linking.openURL(release.downloadUrl).catch(() => {
            Alert.alert('Téléchargement impossible', 'Réessaie quand ta connexion est disponible.');
          });
        } },
      ]);
  }

  const handleError = useCallback((error: unknown, action = 'Application mobile', displayMessage?: string) => {
    if (__DEV__) {
      const status = error instanceof ApiError ? ` (HTTP ${error.status})` : '';
      console.error(`[${action}]${status}`, error);
    }
    if (error instanceof ApiError && error.status === 401) {
      setAuthenticated(false); setAdmin(false); setTab('library'); setFound(null); setScanning(false); setPhotographing(false); setCover(null);
    }
    setMessage(displayMessage ?? (error instanceof Error ? error.message : 'Connexion impossible. Vérifiez votre réseau.'));
  }, []);

  const refresh = useCallback(async () => {
    try { setBooks(await request<Book[]>('/bibliotheque')); }
    catch (error) { handleError(error, 'Chargement de la bibliothèque'); }
  }, [handleError]);

  useEffect(() => {
    request('/users/me').then(() => { setAuthenticated(true); void refresh(); })
      .catch((error) => { if (!(error instanceof ApiError && error.status === 401)) handleError(error); })
      .finally(() => setInitializing(false));
  }, [refresh, handleError]);

  async function settings() {
    setTab('settings'); setMessage(''); setAdmin(false); setLoading(true);
    try { setAdmin((await request<{ permission: number }>('/users/me')).permission === 1); }
    catch (error) { handleError(error); }
    finally { setLoading(false); }
  }

  async function download(table: string, format: string) {
    setLoading(true); setMessage('');
    try {
      const path = table ? '/admin/export/' + table : '/bibliotheque/export';
      const response = await fetch(API + '/v1' + path + '?format=' + format, { credentials: 'include' });
      if (!response.ok) {
        if (response.status === 403) setAdmin(false);
        if (response.status === 429) {
          const seconds = Number(response.headers.get('Retry-After'));
          const wait = Number.isFinite(seconds) && seconds > 0 ? ` Réessaie dans ${Math.ceil(seconds / 60)} min.` : '';
          throw new ApiError(429, 'Tu as atteint la limite d’un export par heure.' + wait);
        }
        throw new ApiError(response.status, 'Export impossible (HTTP ' + response.status + ').');
      }
      const directory = await Directory.pickDirectoryAsync();
      const name = (table || 'ma_bibliotheque') + '_' + new Date().toISOString().slice(0, 10) + '.' + format;
      const data = await response.text();
      const file = directory.createFile(name, format === 'csv' ? 'text/csv' : 'application/json');
      file.write(data);
      setMessage('Fichier enregistré : ' + file.name);
    } catch (error) { handleError(error, 'Export'); }
    finally { setLoading(false); }
  }

  async function login() {
    if (loading) return;
    setLoading(true); setMessage('');
    try {
      await request('/auth/login', 'POST', { email: email.trim(), mot_de_passe: password });
      setPassword(''); setAuthenticated(true); await refresh();
    } catch (error) { handleError(error, 'Connexion'); }
    finally { setLoading(false); }
  }

  async function logout() {
    setLoading(true);
    try { await request('/auth/logout', 'POST'); }
    catch (error) { handleError(error, 'Déconnexion'); }
    finally { setAuthenticated(false); setAdmin(false); setTab('library'); setBooks([]); setFound(null); setScanning(false); setPhotographing(false); setCover(null); setLoading(false); setMessage(''); }
  }

  async function lookup(raw: string) {
    const value = normalize(raw);
    setIsbn(value); setFound(null); setCover(null); setScanning(false);
    if (!validIsbn(value)) { setMessage('Saisissez un ISBN-10 ou ISBN-13 valide.'); return; }
    setLoading(true); setMessage('');
    try { setFound(await request<FoundBook>('/livres/isbn', 'POST', { isbn: value })); }
    catch (error) { handleError(error, 'Recherche par ISBN'); }
    finally { setLoading(false); }
  }

  async function add() {
    if (!found || loading) return;
    setLoading(true); setMessage('');
    try {
      await request('/bibliotheque', 'POST', { livre_id: found.id });
      await refresh(); setFound(null); setIsbn('');
      setMessage('Livre ajouté à votre bibliothèque.');
    } catch (error) { handleError(error); }
    finally { setLoading(false); }
  }

  async function toggleRead(book: Book) {
    if (updatingBook !== null) return;
    setUpdatingBook(book.livre_id); setMessage('');
    try {
      const updated = await request<{ livre_id: number; lu: boolean }>(`/bibliotheque/${book.livre_id}`, 'PATCH', { lu: !book.lu });
      if (updated.livre_id !== book.livre_id || typeof updated.lu !== 'boolean') {
        throw new Error('Réponse inattendue. Actualisez la liste pour vérifier le livre.');
      }
      setBooks(current => current.map(item => item.livre_id === book.livre_id ? { ...item, lu: updated.lu } : item));
    } catch (error) { handleError(error); }
    finally { setUpdatingBook(null); }
  }

  async function openCamera(mode: 'isbn' | 'cover') {
    setMessage('');
    try {
      const access = permission?.granted ? permission : await askPermission();
      if (!access.granted) { setMessage('Autorisez la caméra dans les paramètres pour scanner ou photographier un livre.'); return; }
      scanLocked.current = false;
      setCameraReady(false);
      setScanning(mode === 'isbn');
      setPhotographing(mode === 'cover');
      setFound(null);
      setCover(null);
    } catch (error) {
      handleError(error, 'Autorisation de la caméra', 'Impossible d’accéder à la caméra.');
    }
  }

  function handleCameraError({ message }: { message: string }) {
    setScanning(false);
    setPhotographing(false);
    handleError(new Error(message), 'Ouverture de la caméra', 'Impossible d’ouvrir la caméra.');
  }

  async function lookupCoverText(uri: string): Promise<CoverResult | null> {
    if (!coverOcr) return null;
    const started = performance.now();
    let result: OcrResult;
    try {
      result = await coverOcr.recognizeText(uri);
    } catch (error) {
      if (__DEV__) console.warn('[Couverture] OCR local indisponible', error);
      return null;
    } finally {
      if (__DEV__) console.log(`[Couverture] Lecture sur le téléphone : ${Math.round(performance.now() - started)} ms`);
    }

    const text = result.text.trim().slice(0, 2000);
    if (__DEV__) console.log(`[Couverture] Texte lu sur le téléphone :\n${text || '(aucun texte détecté)'}`);
    if (!text) return null;
    const prominent = [...result.blocks]
      .sort((a, b) => {
        const lineHeight = (block: OcrResult['blocks'][number]) =>
          block.boundingBox.height / block.text.split('\n').length;
        return lineHeight(b) - lineHeight(a);
      })
      .slice(0, 2)
      .map(block => block.text)
      .join(' ')
      .trim();
    const query = (prominent || text).slice(0, 300);
    if (__DEV__) {
      console.log(`[Couverture] OCR local → POST /v1/livres/cover/text (${text.length} caractères)`);
      console.log(`[Couverture] Termes de recherche transmis à l’API : ${JSON.stringify(query)}`);
    }
    try {
      const { match } = await request<{ match: CoverResult | null }>('/livres/cover/text', 'POST', {
        text, query,
      });
      if (__DEV__) {
        const verificationMs = match?.timings?.googleBooksMs;
        const duration = verificationMs == null ? '' : ` · Google Books : ${verificationMs} ms`;
        const outcome = match ? 'correspondance confirmée' : 'aucune correspondance fiable, envoi de la photo à Gemini';
        console.log(`[Couverture] OCR local : ${outcome}${duration}`);
      }
      return match;
    } catch (error) {
      if (!(error instanceof ApiError) || (error.status !== 404 && error.status < 500)) throw error;
      if (__DEV__) console.warn('[Couverture] Vérification du texte indisponible, essai par photo', error);
      return null;
    }
  }

  async function photographCover() {
    if (!camera.current || !cameraReady || captureLocked.current) return;
    captureLocked.current = true;
    setLoading(true);
    setMessage('');
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.55, base64: Platform.OS === 'web' });
      if (!photo?.uri) throw new Error('La photo n’a pas pu être prise.');
      setPhotographing(false);
      const localResult = await lookupCoverText(photo.uri);
      if (localResult) {
        setCover(localResult);
        return;
      }
      const form = new FormData();
      if (Platform.OS === 'web') {
        const data = await fetch(photo.base64 ? `data:image/jpeg;base64,${photo.base64}` : photo.uri);
        form.append('image', await data.blob(), 'couverture.jpg');
      } else {
        form.append('image', new File(photo.uri));
      }
      const result = await request<CoverResult>('/livres/cover', 'POST', form);
      if (__DEV__ && result.timings) {
        const { imageToTextMs, googleBooksMs } = result.timings;
        const verification = googleBooksMs === null ? 'non lancée' : `${googleBooksMs} ms`;
        console.log(`[Couverture] Image → texte (Gemini) : ${imageToTextMs} ms · Vérification (Google Books) : ${verification}`);
      }
      setCover(result);
    } catch (error) {
      const displayMessage = error instanceof ApiError && error.status === 413
        ? 'La photo dépasse 3 Mio. Essayez de reprendre la couverture.'
        : undefined;
      handleError(error, 'Photo de couverture', displayMessage);
    }
    finally { captureLocked.current = false; setLoading(false); }
  }

  async function confirmCover(livreId?: number) {
    if (!cover || loading || captureLocked.current) return;
    captureLocked.current = true;
    setLoading(true);
    setMessage('');
    try {
      await request('/livres/cover/confirm', 'POST', {
        confirmation: cover.confirmation,
        ...(livreId === undefined ? {} : { livre_id: livreId }),
      });
      setCover(null);
      setIsbn('');
      setMessage('Livre ajouté à votre bibliothèque.');
      await refresh();
    } catch (error) { handleError(error, 'Confirmation de la couverture'); }
    finally { captureLocked.current = false; setLoading(false); }
  }

  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );

  const term = search.trim();
  useEffect(() => {
    setMatches(null);
    if (!authenticated || !term) return;
    let active = true;
    const timer = setTimeout(() => {
      request<Book[]>('/bibliotheque/search?q=' + encodeURIComponent(term))
        .then(rows => { if (active) setMatches(rows.map(row => row.livre_id)); })
        .catch(error => {
          if (!active) return;
          setMatches([]);
          handleError(error, 'Recherche par titre');
        });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [term, authenticated, books, handleError]);

  const visibleBooks = filterLibrary(books, term, matches);

  return <SafeAreaProvider><SafeAreaView style={styles.root}>
    <StatusBar style="dark" />
    {nativeRelease && <View style={styles.nativeUpdate}>
      <Text style={styles.bookTitle} accessibilityLiveRegion="polite">Version Android {nativeRelease.version} disponible</Text>
      <Text>Cette mise à jour nécessite une installation.</Text>
      {button('Voir comment l’installer', () => offerNativeUpdate(nativeRelease))}
      <Pressable accessibilityRole="button" onPress={() => setNativeRelease(null)}><Text style={styles.link}>Plus tard</Text></Pressable>
    </View>}
    {initializing ? <ActivityIndicator style={styles.center} size="large" /> : !authenticated ?
      <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Text style={styles.title}>Ma Bibliothèque</Text>
        <Text style={styles.subtitle}>Connectez-vous pour retrouver vos livres.</Text>
        <TextInput style={styles.input} placeholder="Adresse e-mail" accessibilityLabel="Adresse e-mail" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} placeholder="Mot de passe" accessibilityLabel="Mot de passe" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} />
        {button(loading ? 'Connexion…' : 'Se connecter', () => void login(), loading || !email || !password)}
        {!!message && <Text style={styles.error} accessibilityRole="alert">{message}</Text>}
      </KeyboardAvoidingView> : <>
        <View style={styles.header}><Text style={styles.title}>Ma Bibliothèque</Text><Pressable accessibilityRole="button" disabled={loading} onPress={() => void logout()}><Text style={styles.link}>Déconnexion</Text></Pressable></View>
        <View style={styles.tabs}>
          <Pressable accessibilityRole="tab" disabled={loading} accessibilityState={{ selected: tab === 'library' }} onPress={() => { setTab('library'); setMessage(''); setPhotographing(false); void refresh(); }} style={[styles.tab, tab === 'library' && styles.selected]}><Text>Mes livres</Text></Pressable>
          <Pressable accessibilityRole="tab" disabled={loading} accessibilityState={{ selected: tab === 'add' }} onPress={() => { setTab('add'); setMessage(''); }} style={[styles.tab, tab === 'add' && styles.selected]}><Text>Ajouter un livre</Text></Pressable>
          <Pressable accessibilityRole="tab" disabled={loading} accessibilityState={{ selected: tab === 'settings' }} onPress={() => void settings()} style={[styles.tab, tab === 'settings' && styles.selected]}><Text>Paramètres</Text></Pressable>
        </View>
        {!!message && <Text style={styles.notice} accessibilityRole="alert">{message}</Text>}
        {tab === 'settings' ? <ScrollView style={styles.content}>
          <Text style={styles.title}>Export des données</Text>
          {['', ...(admin ? ['livres', 'bibliotheque', 'utilisateurs'] : [])].map(table => (
            <View key={table}>
              <Text style={styles.bookTitle}>{table ? 'Table ' + table : 'Ma bibliothèque'}</Text>
              {button('JSON', () => void download(table, 'json'), loading)}
              {button('CSV', () => void download(table, 'csv'), loading)}
            </View>
          ))}
        </ScrollView> : tab === 'library' ? <View style={styles.content}>
          <>
            <Text style={styles.bookTitle}>Rechercher dans mes livres</Text>
            <Text style={styles.subtitle}>Par titre, auteur ou ISBN</Text>
            <TextInput style={styles.input} placeholder="Titre, auteur ou ISBN…" placeholderTextColor="#65766a" accessibilityLabel="Rechercher dans ma bibliothèque" maxLength={255} value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" />
            {!!search && button('Effacer la recherche', () => setSearch(''))}
          </>
          {button('Actualiser', () => void refresh())}
          <FlatList data={visibleBooks} keyExtractor={book => String(book.livre_id)} keyboardShouldPersistTaps="handled" ListEmptyComponent={<Text style={styles.empty}>{term && matches === null ? 'Recherche en cours…' : books.length === 0 ? 'Votre bibliothèque est vide.' : 'Aucun livre ne correspond à votre recherche.'}</Text>}
            renderItem={({ item }) => <View style={styles.card}><Text style={styles.bookTitle}>{item.titre}</Text><Text>{item.auteur}</Text><Text style={styles.meta}>{item.lu ? 'Lu' : 'Non lu'}{item.isbn ? ` · ISBN ${item.isbn}` : ''}</Text>
              {button(updatingBook === item.livre_id ? 'Enregistrement…' : item.lu ? 'Marquer comme non lu' : 'Marquer comme lu', () => void toggleRead(item), updatingBook !== null)}
            </View>} />
        </View> : <View style={styles.content}>
          {scanning ? <>
            <Text style={styles.subtitle}>Placez le code-barres du livre dans le cadre.</Text>
            <CameraView style={styles.camera} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a'] }}
              onMountError={handleCameraError}
              onBarcodeScanned={({ data }) => { if (scanLocked.current) return; scanLocked.current = true; void lookup(data); }} />
            {button('Annuler le scan', () => setScanning(false))}
          </> : photographing ? <>
            <Text style={styles.subtitle}>Placez la couverture entière dans le cadre.</Text>
            <CameraView ref={camera} style={styles.camera} pictureSize="1920x1080" onCameraReady={() => setCameraReady(true)}
              onMountError={handleCameraError} />
            {button('Prendre la photo', () => void photographCover(), loading || !cameraReady)}
            {button('Annuler', () => setPhotographing(false), loading)}
          </> : <ScrollView keyboardShouldPersistTaps="handled">
            <TitleSearch refresh={refresh} handleError={handleError} />
            <Text style={styles.subtitle}>Scanner le code-barres ISBN avec la caméra</Text>
            {button('Scanner un ISBN', () => void openCamera('isbn'), loading)}
            {button('Photographier une couverture', () => void openCamera('cover'), loading)}
            <Text style={styles.subtitle}>Ou écrire l’ISBN</Text>
            <TextInput style={styles.input} placeholder="9782070612758" accessibilityLabel="ISBN du livre" keyboardType="default" autoCapitalize="characters" value={isbn} onChangeText={value => { setIsbn(value); setFound(null); }} maxLength={24} />
            {button(loading ? 'Recherche…' : 'Rechercher ce livre', () => void lookup(isbn), loading || !isbn.trim())}
            {loading && !found && !cover && <ActivityIndicator accessibilityLabel="Recherche en cours" />}
            {found && <View style={styles.card}><Text style={styles.bookTitle}>{found.title || 'Titre indisponible'}</Text><Text>{found.authors.join(', ') || 'Auteur inconnu'}</Text><Text style={styles.meta}>ISBN {isbn}</Text>{button(loading ? 'Ajout…' : 'Ajouter à ma bibliothèque', () => void add(), loading)}</View>}
            {cover && <View style={styles.card}>
              <Text style={styles.bookTitle}>{cover.title}</Text>
              <Text>{cover.authors.join(', ')}</Text>
              <Text style={styles.meta}>{cover.verified ? 'Titre et auteurs vérifiés avec Google Books' : 'Résultat non vérifié. Contrôlez le titre et les auteurs.'}</Text>
              {cover.existing.length ? cover.existing.map(match => <View key={match.id}>
                {button(match.isbn ? `Ajouter la fiche ISBN ${match.isbn}` : 'Ajouter la fiche existante sans ISBN', () => void confirmCover(match.id), loading)}
              </View>) : button(loading ? 'Ajout…' : 'Confirmer et ajouter à ma bibliothèque', () => void confirmCover(), loading)}
              {button('Annuler', () => setCover(null), loading)}
            </View>}
          </ScrollView>}
        </View>}
      </>}
  </SafeAreaView></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  nativeUpdate: { padding: 14, marginHorizontal: 20, marginTop: 8, gap: 5, borderRadius: 12, backgroundColor: '#e5efe8' },
  root: { flex: 1, backgroundColor: '#f7f6f2' }, center: { flex: 1 }, page: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 }, header: { padding: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 25, fontWeight: '700', color: '#19392d', flexShrink: 1 }, subtitle: { fontSize: 16, color: '#4e6056', marginTop: 12, marginBottom: 8 },
  link: { color: '#116a50', fontWeight: '600' }, input: { backgroundColor: 'white', color: '#19392d', borderWidth: 1, borderColor: '#b8c9be', borderRadius: 10, padding: 14, fontSize: 16 },
  button: { backgroundColor: '#176b50', borderRadius: 10, padding: 14, alignItems: 'center', marginVertical: 7 }, disabled: { opacity: 0.5 }, buttonText: { color: 'white', fontSize: 16, fontWeight: '600' },
  tabs: { flexDirection: 'row', paddingHorizontal: 20, gap: 12 }, tab: { flex: 1, alignItems: 'center', padding: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' }, selected: { borderBottomColor: '#176b50' },
  content: { flex: 1, padding: 20 }, card: { backgroundColor: 'white', borderRadius: 12, padding: 18, marginTop: 12, gap: 7 }, bookTitle: { fontSize: 18, fontWeight: '700', color: '#19392d' }, meta: { color: '#65766a' },
  empty: { textAlign: 'center', marginTop: 36, color: '#65766a' }, error: { color: '#ad312d' }, notice: { paddingHorizontal: 20, color: '#8b481e' }, camera: { flex: 1, borderRadius: 12, overflow: 'hidden' },
});

type Edition = {
  title: string; subtitle: string; authors: string[]; publisher: string;
  publishedDate: string; language: string; thumbnail?: string; isbn10?: string; isbn13?: string;
};
type Results = { items: Edition[]; more: boolean };
type Draft = { title: string; author: string; isbn: string; publishedDate: string };

function TitleSearch({ refresh, handleError }: {
  refresh: () => Promise<void>;
  handleError: (error: unknown, action: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [results, setResults] = useState<Results & { page: number; query: string }>();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const path = '/livres/search/external';
  const query = 'title=' + encodeURIComponent(title.trim()) +
    (author.trim() ? '&author=' + encodeURIComponent(author.trim()) : '');

  async function search(params: string, page: number) {
    setBusy(true);
    setNotice('');
    try {
      const data = await request<Results>(path + '?' + params + '&page=' + page);
      setResults({ ...data, page, query: params });
    } catch (error) {
      handleError(error, 'Recherche par titre');
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!draft) return;
    setBusy(true);
    try {
      await request(path + '/confirm', 'POST', {
        ...draft, isbn: draft.isbn.trim() || undefined, publishedDate: draft.publishedDate || undefined,
      });
      setDraft(undefined);
      setNotice('Livre ajouté à votre bibliothèque.');
      await refresh();
    } catch (error) {
      handleError(error, 'Ajout par titre');
    } finally { setBusy(false); }
  }

  function action(label: string, press: () => void, disabled = false) {
    return <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={press}
      style={[styles.button, (busy || disabled) && styles.disabled]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>;
  }

  if (draft) {
    const labels = { title: 'Titre', author: 'Auteur(s)', isbn: 'ISBN (facultatif)', publishedDate: 'Date (AAAA-MM-JJ, facultative)' };
    return <View style={styles.card}>
      {(Object.keys(labels) as (keyof Draft)[]).map(field => <View key={field}>
        <Text>{labels[field]}</Text>
        <TextInput style={styles.input} accessibilityLabel={labels[field]} value={draft[field]}
          editable={!busy} maxLength={255} onChangeText={value => setDraft({ ...draft, [field]: value })} />
      </View>)}
      {action(busy ? 'Ajout…' : 'Ajouter à ma bibliothèque', confirm, !draft.title.trim() || !draft.author.trim())}
      {action('Retour aux résultats', () => setDraft(undefined))}
    </View>;
  }

  return <View>
    <Text style={styles.subtitle}>Rechercher par titre</Text>
    <TextInput style={styles.input} accessibilityLabel="Titre" placeholder="Germinal" value={title} onChangeText={setTitle} maxLength={255} />
    <TextInput style={styles.input} accessibilityLabel="Auteur" placeholder="Auteur (facultatif)" value={author} onChangeText={setAuthor} maxLength={255} />
    {action('Rechercher sur Google Books', () => search(query, 1), !title.trim())}
    {busy && <ActivityIndicator accessibilityLabel="Recherche en cours" />}
    {!!notice && <Text>{notice}</Text>}
    {results && <>
      <Text>{results.items.length ? 'Éditions · Page ' + results.page : 'Aucun résultat.'}</Text>
      {results.items.map((book, index) => <View key={index} style={styles.card}>
        {!!book.thumbnail && <Image source={{ uri: book.thumbnail }} style={{ width: 80, height: 115 }} resizeMode="contain" />}
        <Text style={styles.bookTitle}>{[book.title, book.subtitle].filter(Boolean).join(' — ')}</Text>
        <Text>{book.authors.join(', ') || 'Auteur inconnu'}</Text>
        <Text style={styles.meta}>{[book.publisher, book.publishedDate, book.language,
          book.isbn10 && 'ISBN-10 ' + book.isbn10, book.isbn13 && 'ISBN-13 ' + book.isbn13,
          !book.isbn10 && !book.isbn13 && 'Sans ISBN'].filter(Boolean).join(' · ')}</Text>
        {action('Choisir cette édition', () => setDraft({
          title: book.title, author: book.authors.join(', ') || 'Auteur inconnu',
          isbn: book.isbn13 || book.isbn10 || '',
          publishedDate: /^\d{4}-\d{2}-\d{2}$/.test(book.publishedDate) ? book.publishedDate : '',
        }))}
      </View>)}
      {results.page > 1 && action('Précédente', () => search(results.query, results.page - 1))}
      {results.more && action('Suivante', () => search(results.query, results.page + 1))}
    </>}
  </View>;
}
