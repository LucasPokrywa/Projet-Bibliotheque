import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { request } from './api';
import { styles } from './styles';

type Edition = {
  title: string; subtitle: string; authors: string[]; publisher: string;
  publishedDate: string; language: string; thumbnail?: string; isbn10?: string; isbn13?: string;
};
type Results = { items: Edition[]; more: boolean };
type Draft = { title: string; author: string; isbn: string; publisher: string; publishedDate: string };

export function TitleSearch({ refresh, handleError }: {
  refresh: () => Promise<void>;
  handleError: (error: unknown, action: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [results, setResults] = useState<Results & { page: number; query: string }>();
  const [draft, setDraft] = useState<Draft>();
  const [reuse, setReuse] = useState(false);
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
        ...draft, reuse, isbn: draft.isbn.trim() || undefined, publishedDate: draft.publishedDate || undefined,
      });
      setReuse(false);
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
    const labels = { title: 'Titre', author: 'Auteur(s)', isbn: 'ISBN (facultatif)', publisher: 'Éditeur', publishedDate: 'Date facultative (AAAA, AAAA-MM ou AAAA-MM-JJ)' };
    return <View style={styles.card}>
      {(Object.keys(labels) as (keyof Draft)[]).map(field => <View key={field}>
        <Text>{labels[field]}</Text>
        <TextInput style={styles.input} accessibilityLabel={labels[field]} value={draft[field]}
          editable={!busy} maxLength={255} onChangeText={value => { setReuse(false); setDraft({ ...draft, [field]: value }); }} />
      </View>)}
      {!draft.isbn.trim() && <>
        <Text>Accepter une fiche existante de même titre, auteur, éditeur et date</Text>
        <Switch value={reuse} onValueChange={setReuse} accessibilityLabel="Accepter une fiche identique" />
      </>}
      {action(busy ? 'Ajout…' : 'Ajouter à ma bibliothèque', confirm, !draft.title.trim() || !draft.author.trim())}
      {action('Retour aux résultats', () => { setReuse(false); setDraft(undefined); })}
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
          title: book.title, author: book.authors.join(', '),
          isbn: book.isbn13 || book.isbn10 || '',
          publisher: book.publisher, publishedDate: book.publishedDate,
        }))}
      </View>)}
      {results.page > 1 && action('Précédente', () => search(results.query, results.page - 1))}
      {results.more && action('Suivante', () => search(results.query, results.page + 1))}
    </>}
  </View>;
}
