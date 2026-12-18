import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
  nativeUpdate: { padding: 14, marginHorizontal: 20, marginTop: 8, gap: 5, borderRadius: 12, backgroundColor: '#e5efe8' },
  root: { flex: 1, backgroundColor: '#f7f6f2' }, center: { flex: 1 }, page: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 }, header: { padding: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 25, fontWeight: '700', color: '#19392d', flexShrink: 1 }, subtitle: { fontSize: 16, color: '#4e6056', marginTop: 12, marginBottom: 8 },
  link: { color: '#116a50', fontWeight: '600' }, input: { backgroundColor: 'white', color: '#19392d', borderWidth: 1, borderColor: '#b8c9be', borderRadius: 10, padding: 14, fontSize: 16 },
  button: { backgroundColor: '#176b50', borderRadius: 10, padding: 14, alignItems: 'center', marginVertical: 7 }, disabled: { opacity: 0.5 }, buttonText: { color: 'white', fontSize: 16, fontWeight: '600' },
  tabs: { flexDirection: 'row', paddingHorizontal: 20, gap: 12 }, tab: { flex: 1, alignItems: 'center', padding: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' }, selected: { borderBottomColor: '#176b50' },
  content: { flex: 1, padding: 20 }, card: { backgroundColor: 'white', borderRadius: 12, padding: 18, marginTop: 12, gap: 7 }, bookTitle: { fontSize: 18, fontWeight: '700', color: '#19392d' }, meta: { color: '#65766a' },
  empty: { textAlign: 'center', marginTop: 36, color: '#65766a' }, error: { color: '#ad312d' }, notice: { paddingHorizontal: 20, color: '#8b481e' }, camera: { flex: 1, borderRadius: 12, overflow: 'hidden' },
});
