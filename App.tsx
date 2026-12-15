import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, FlatList, BackHandler, Alert, StyleSheet, Modal, Animated, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { AmiriQuran_400Regular } from '@expo-google-fonts/amiri-quran';
import { NotoNastaliqUrdu_400Regular } from '@expo-google-fonts/noto-nastaliq-urdu';
import Store from 'expo-sqlite/kv-store';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { File, Directory, Paths } from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import { ExpoSpeechRecognitionModule as Speech, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { parse } from './voice';
import data from './assets/quran.json';

type Pos = { s: number; a: number };
type Screen = 'surahs' | 'paras' | 'marks' | 'settings' | 'read';
const PARA = '1:1 2:142 2:253 3:93 4:24 4:148 5:82 6:111 7:88 8:41 9:93 11:6 12:53 15:1 17:1 18:75 21:1 23:1 25:21 27:56 29:46 33:31 36:28 39:32 41:47 46:1 51:31 58:1 67:1 78:1'
  .split(' ').map(x => { const [s, a] = x.split(':').map(Number); return { s, a }; });
const paraOf = (p: Pos) => PARA.filter(x => x.s < p.s || (x.s === p.s && x.a <= p.a)).length;
const load = <T,>(k: string, d: T): T => { try { const v = Store.getItemSync(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { Store.setItemSync(k, JSON.stringify(v)); } catch {} };
const dir = new Directory(Paths.document, 'audio');
const find = (base: string) => ['.mp3', '.m4a', '.ogg'].map(e => new File(dir, base + e)).find(f => f.exists);
const pad = (n: number) => String(n).padStart(3, '0');
const G = '#1F7A4D';
type Icon = keyof typeof Ionicons.glyphMap;

function Btn({ icon, label, onPress, on, main }: { icon: Icon; label?: string; onPress: () => void; on?: boolean; main?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? icon} onPress={onPress}
      style={({ pressed }) => [st.btn, (on || main) && { backgroundColor: G }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={28} color={on || main ? '#fff' : G} />
      {!!label && <Text style={[st.btnText, (on || main) && { color: '#fff' }]}>{label}</Text>}
    </Pressable>
  );
}

export default function App() {
  const [fonts] = useFonts({ AmiriQuran_400Regular, NotoNastaliqUrdu_400Regular });
  const [screen, setScreen] = useState<Screen>('surahs');
  const [surah, setSurah] = useState(1);
  const [ayah, setAyah] = useState(1);
  const [last, setLast] = useState<Pos>(() => load('last', { s: 1, a: 1 }));
  const [marks, setMarks] = useState<Pos[]>(() => load('marks', []));
  const [size, setSize] = useState<number>(() => load('size', 34));
  const [tr, setTr] = useState<boolean>(() => load('tr', true));
  const [lang, setLang] = useState<'ur' | 'en'>(() => load('lang', 'ur'));
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState(false);
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState<number>(() => load('speed', 1));
  const [mic, setMic] = useState(false);
  const [heard, setHeard] = useState('');
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const list = useRef<FlatList>(null);
  const y = useRef(0), end = useRef(0), loaded = useRef(''), whole = useRef(false);
  const pulse = useRef(new Animated.Value(1)).current;
  const cur = data[surah - 1];
  const t = (ur: string, en: string) => lang === 'ur' ? ur : en;

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
  }, []);
  useEffect(() => {
    const h = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'surahs') return false;
      go('surahs'); return true;
    });
    return () => h.remove();
  }, [screen]);
  useEffect(() => {
    if (!auto) return;
    let pos = y.current;
    const id = setInterval(() => {
      pos += speed;
      if (pos >= end.current) setAuto(false);
      list.current?.scrollToOffset({ offset: pos, animated: false });
    }, 50);
    return () => clearInterval(id);
  }, [auto, speed]);
  useEffect(() => {
    if (!mic) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.25, duration: 600, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]));
    a.start(); return () => a.stop();
  }, [mic]);

  const remember = (p: Pos) => { setLast(p); save('last', p); };
  const stop = () => { player.pause(); setPlaying(false); };
  const go = (to: Screen) => { stop(); setAuto(false); setScreen(to); };
  const scroll = (a: number) => setTimeout(() => list.current?.scrollToIndex({ index: a - 1, viewPosition: 0.1 }), 150);
  const open = (p: Pos) => { go('read'); y.current = 0; setSurah(p.s); setAyah(p.a); remember(p); scroll(p.a); };

  // Per-ayah file (002255) gives highlighting; a full-surah file (002) just plays through.
  function play(p: Pos) {
    const one = find(pad(p.s) + pad(p.a));
    const f = one ?? find(pad(p.s));
    if (!f) { stop(); Alert.alert(t('آڈیو موجود نہیں', 'No audio'), t('سیٹنگز سے آڈیو شامل کریں', 'Import audio in Settings')); return; }
    whole.current = !one;
    if (one || loaded.current !== f.uri || status.didJustFinish) player.replace({ uri: f.uri });
    loaded.current = f.uri;
    player.play();
    player.setActiveForLockScreen(true, { title: data[p.s - 1].transliteration });
    setPlaying(true); setSurah(p.s); setAyah(p.a); remember(p);
    if (one) { setAuto(false); scroll(p.a); }
  }
  useEffect(() => {
    if (!status.didJustFinish || !playing) return;
    if (!whole.current && ayah < cur.total_verses) play({ s: surah, a: ayah + 1 }); else setPlaying(false);
  }, [status.didJustFinish]);

  function step(d: number) {
    const a = Math.min(cur.total_verses, Math.max(1, ayah + d));
    if (playing && !whole.current) play({ s: surah, a }); else { setAyah(a); remember({ s: surah, a }); scroll(a); }
  }

  async function importAudio() {
    const r = await Picker.getDocumentAsync({ type: 'audio/*', multiple: true });
    if (r.canceled) return;
    dir.create({ idempotent: true, intermediates: true });
    let added = 0, kept = 0, bad = 0;
    for (const x of r.assets) {
      const m = x.name.toLowerCase().match(/^(\d{6}|\d{1,3}(?!\d)).*(\.mp3|\.m4a|\.ogg)$/);
      const n = m ? +m[1] : 0;
      if (!m || n < 1 || (m[1].length < 6 && n > 114)) { bad++; continue; }
      const dest = new File(dir, (m[1].length === 6 ? m[1] : pad(n)) + m[2]);
      if (dest.exists) { kept++; continue; }
      try { await new File(x.uri).copy(dest); added++; } catch { bad++; }
    }
    Alert.alert('Import', `Added: ${added}\nAlready there: ${kept}\nSkipped: ${bad}\nName files like 036.mp3 or 036001.mp3`);
  }

  const toggleTr = () => { setTr(!tr); save('tr', !tr); };
  const zoom = (d: number) => { const n = Math.min(60, Math.max(26, size + d)); setSize(n); save('size', n); };

  async function listen() {
    stop(); setAuto(false);
    const p = await Speech.requestPermissionsAsync();
    if (!p.granted) return Alert.alert('Microphone permission needed');
    if (!Speech.supportsOnDeviceRecognition()) return Alert.alert('No offline voice on this phone');
    setHeard(''); setMic(true);
    Speech.start({ lang: 'en-US', requiresOnDeviceRecognition: true, interimResults: true });
  }
  const closeMic = () => { Speech.abort(); setMic(false); };
  useSpeechRecognitionEvent('result', e => {
    const text = e.results[0]?.transcript ?? '';
    setHeard(text);
    if (!e.isFinal) return;
    const c = parse(text, data);
    if (!c) return setHeard(`Did not understand "${text}"`);
    setMic(false);
    if (c.t === 'surah') open({ s: c.n, a: 1 });
    else if (c.t === 'para') open(PARA[c.n - 1]);
    else if (c.t === 'resume') open(last);
    else if (c.t === 'next') step(1);
    else if (c.t === 'prev') step(-1);
    else if (c.t === 'pause') stop();
    else if (c.t === 'translation') toggleTr();
    else { setScreen('read'); play(screen === 'read' ? { s: surah, a: ayah } : last); }
  });
  useSpeechRecognitionEvent('error', e => { if (e.error !== 'aborted') setHeard('Could not hear you. Tap the mic to try again.'); });

  if (!fonts) return null;
  const reading = screen === 'read';
  const marked = marks.some(m => m.s === surah && m.a === ayah);
  const q = query.trim().toLowerCase();
  const card = (key: string, num: number, title: string, sub: string, arabic: string, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} style={({ pressed }) => [st.card, st.row, pressed && { opacity: 0.6 }]}>
      <Text style={st.num}>{num}</Text>
      <View style={{ flex: 1 }}><Text style={st.name}>{title}</Text><Text style={st.sub}>{sub}</Text></View>
      <Text style={st.arName}>{arabic}</Text>
    </Pressable>
  );

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={{ flex: 1, backgroundColor: G }}>
        <View style={st.header}>
          {reading && <Pressable accessibilityLabel="Back" hitSlop={14} onPress={() => go('surahs')}><Ionicons name="arrow-back" size={32} color="#fff" /></Pressable>}
          <View style={{ flex: 1 }}>
            <Text style={st.head} numberOfLines={1}>{reading ? cur.transliteration : t('قرآن', 'Quran')}</Text>
            {reading && <Text style={st.headSub}>{t('پارہ', 'Para')} {paraOf({ s: surah, a: ayah })}، {t('آیت', 'Ayah')} {ayah}/{cur.total_verses}</Text>}
          </View>
          {reading && <>
            <Pressable accessibilityLabel="Smaller text" hitSlop={8} onPress={() => zoom(-4)}><Text style={st.zoom}>A−</Text></Pressable>
            <Pressable accessibilityLabel="Bigger text" hitSlop={8} onPress={() => zoom(4)}><Text style={st.zoom}>A+</Text></Pressable>
          </>}
        </View>

        <View style={{ flex: 1, backgroundColor: '#F4F7F5' }}>
          {screen === 'surahs' && <FlatList contentContainerStyle={st.pad}
            data={data.filter(x => !q || String(x.id) === q || x.transliteration.toLowerCase().includes(q) || x.name.includes(q))}
            keyExtractor={x => String(x.id)}
            ListHeaderComponent={<View style={{ gap: 10, marginBottom: 10 }}>
              <Pressable onPress={() => open(last)} style={[st.card, st.row, { backgroundColor: G }]}>
                <Ionicons name="play-circle" size={52} color="#fff" />
                <View style={{ flex: 1 }}>
                  <Text style={st.headSub}>{t('جہاں چھوڑا تھا', 'Continue reading')}</Text>
                  <Text style={st.head}>{data[last.s - 1].transliteration} {last.a}</Text>
                </View>
              </Pressable>
              <TextInput style={[st.card, st.search]} value={query} onChangeText={setQuery} placeholder={t('سورت تلاش کریں', 'Search surah name or number')} placeholderTextColor="#7A877F" />
            </View>}
            renderItem={({ item }) => card(String(item.id), item.id, item.transliteration, `${item.total_verses} ${t('آیات', 'verses')}`, item.name, () => open({ s: item.id, a: 1 }))} />}
          {screen === 'paras' && <FlatList contentContainerStyle={st.pad} data={PARA} keyExtractor={(_, i) => String(i)}
            renderItem={({ item, index }) => card(String(index), index + 1, `${t('پارہ', 'Para')} ${index + 1}`, `${data[item.s - 1].transliteration} ${item.a}`, data[item.s - 1].name, () => open(item))} />}
          {screen === 'marks' && <FlatList contentContainerStyle={st.pad} data={marks} keyExtractor={m => `${m.s}:${m.a}`}
            ListEmptyComponent={<Text style={[st.sub, { textAlign: 'center' }]}>{t('ابھی کوئی بک مارک نہیں', 'No bookmarks yet. Tap the bookmark on any ayah.')}</Text>}
            renderItem={({ item, index }) => card(`${item.s}:${item.a}`, index + 1, data[item.s - 1].transliteration, `${t('آیت', 'Ayah')} ${item.a}`, data[item.s - 1].name, () => open(item))} />}
          {screen === 'settings' && <View style={[st.pad, { gap: 12 }]}>
            <Text style={st.name}>{t('زبان', 'Language')}</Text>
            <View style={st.row}>
              {(['ur', 'en'] as const).map(l => <Btn key={l} icon="language" label={l === 'ur' ? 'اردو' : 'English'} on={lang === l} onPress={() => { setLang(l); save('lang', l); }} />)}
            </View>
            <View style={st.row}><Btn icon={tr ? 'checkbox' : 'square-outline'} label={t('ترجمہ دکھائیں', 'Show translation')} onPress={toggleTr} /></View>
            <View style={st.row}><Btn icon="musical-notes" label={t('آڈیو شامل کریں', 'Import audio')} onPress={importAudio} /></View>
            <View style={st.row}><Btn icon="mic" label={t('آواز کی ترتیب', 'Voice setup (internet once)')}
              onPress={() => Speech.androidTriggerOfflineModelDownload({ locale: 'en-US' }).catch(e => Alert.alert('Voice setup', String(e.message ?? e)))} /></View>
          </View>}

          {reading && <FlatList ref={list} key={surah} data={cur.verses} extraData={[ayah, size, tr, lang, marks]} keyExtractor={v => String(v.id)}
            contentContainerStyle={[st.pad, { paddingBottom: 90 }]} scrollEventThrottle={32}
            onScroll={e => { const n = e.nativeEvent; y.current = n.contentOffset.y; end.current = n.contentSize.height - n.layoutMeasurement.height; }}
            onContentSizeChange={(_, h) => { if (h > end.current) end.current = h; }}
            onScrollBeginDrag={() => setAuto(false)}
            onScrollToIndexFailed={i => { list.current?.scrollToOffset({ offset: i.averageItemLength * i.index, animated: false }); scroll(i.index + 1); }}
            renderItem={({ item }) => {
              const saved = marks.some(m => m.s === surah && m.a === item.id);
              return (
                <Pressable onPress={() => { stop(); loaded.current = ''; setAyah(item.id); remember({ s: surah, a: item.id }); }}
                  style={[st.card, item.id === ayah && st.current]}>
                  <View style={[st.row, { justifyContent: 'space-between' }]}>
                    <Text style={st.num}>{item.id}</Text>
                    <Pressable accessibilityLabel="Bookmark" hitSlop={14} onPress={() => {
                      const n = saved ? marks.filter(m => !(m.s === surah && m.a === item.id)) : [...marks, { s: surah, a: item.id }];
                      setMarks(n); save('marks', n);
                    }}><Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={30} color={G} /></Pressable>
                  </View>
                  <Text style={[st.arabic, { fontSize: size, lineHeight: size * 2.2 }]}>{item.text}</Text>
                  {tr && <Text style={lang === 'ur'
                    ? [st.urdu, { fontSize: size * 0.65, lineHeight: size * 1.7 }]
                    : [st.english, { fontSize: size * 0.6, lineHeight: size * 0.95 }]}>{lang === 'ur' ? item.translation : item.en}</Text>}
                </Pressable>
              );
            }} />}
        </View>

        {reading ? <View style={st.bar}>
          <Btn icon="play-skip-back" label={t('پچھلی', 'Previous')} onPress={() => step(-1)} />
          <Btn main icon={playing ? 'pause' : 'play'} label={playing ? t('روکیں', 'Pause') : t('سنیں', 'Listen')} onPress={() => playing ? stop() : play({ s: surah, a: ayah })} />
          <Btn icon="play-skip-forward" label={t('اگلی', 'Next')} onPress={() => step(1)} />
          <Btn icon="arrow-down-circle" label={t('اسکرول', 'Scroll')} on={auto} onPress={() => setAuto(!auto)} />
          {auto && <Btn icon="speedometer" label={`${speed}x`} onPress={() => { const n = speed % 3 + 1; setSpeed(n); save('speed', n); }} />}
          <Btn icon="mic" label={t('بولیں', 'Speak')} onPress={listen} />
        </View> : <View style={st.bar}>
          <Btn icon="book" label={t('سورتیں', 'Surahs')} on={screen === 'surahs'} onPress={() => go('surahs')} />
          <Btn icon="albums" label={t('پارے', 'Paras')} on={screen === 'paras'} onPress={() => go('paras')} />
          <Btn main icon="mic" label={t('بولیں', 'Speak')} onPress={listen} />
          <Btn icon="bookmark" label={t('بک مارک', 'Saved')} on={screen === 'marks'} onPress={() => go('marks')} />
          <Btn icon="settings" label={t('سیٹنگز', 'Settings')} on={screen === 'settings'} onPress={() => go('settings')} />
        </View>}

        <Modal visible={mic} transparent animationType="slide" onRequestClose={closeMic}>
          <View style={st.shade}><View style={st.sheet}>
            <Pressable accessibilityLabel="Close" hitSlop={14} onPress={closeMic} style={{ alignSelf: 'flex-end' }}><Ionicons name="close" size={34} color="#333" /></Pressable>
            <Text style={st.heard}>{heard || 'Listening…'}</Text>
            <Text style={st.sub}>Say "Open Surah Yaseen" or "Para five"</Text>
            <Animated.View style={{ transform: [{ scale: pulse }], marginVertical: 24 }}>
              <Pressable accessibilityLabel="Speak again" onPress={listen} style={st.bigMic}><Ionicons name="mic" size={56} color="#fff" /></Pressable>
            </Animated.View>
          </View></View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 12 },
  head: { color: '#fff', fontSize: 26, fontWeight: '700' },
  headSub: { color: '#D9F0E3', fontSize: 16 },
  zoom: { color: '#fff', fontSize: 26, fontWeight: '700' },
  pad: { padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 16, elevation: 1, borderWidth: 2, borderColor: 'transparent' },
  current: { borderColor: G, backgroundColor: '#FFF6D6' },
  num: { minWidth: 44, textAlign: 'center', paddingVertical: 8, borderRadius: 12, backgroundColor: '#E5F2EA', color: G, fontSize: 18, fontWeight: '700' },
  name: { fontSize: 20, fontWeight: '600', color: '#15231B' },
  sub: { fontSize: 16, color: '#66756C' },
  arName: { fontSize: 24, color: '#15231B', fontFamily: 'AmiriQuran_400Regular' },
  search: { fontSize: 18, minHeight: 60, color: '#15231B' },
  arabic: { fontFamily: 'AmiriQuran_400Regular', color: '#111A16', textAlign: 'center', writingDirection: 'rtl' },
  urdu: { fontFamily: 'NotoNastaliqUrdu_400Regular', color: '#34443A', textAlign: 'center', writingDirection: 'rtl' },
  english: { color: '#34443A', textAlign: 'center' },
  bar: { flexDirection: 'row', backgroundColor: '#fff', padding: 6, gap: 4, borderTopWidth: 1, borderColor: '#DDE6E0' },
  btn: { flex: 1, minHeight: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF5F1', padding: 4 },
  btnText: { color: G, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, alignItems: 'center' },
  heard: { fontSize: 28, textAlign: 'center', color: '#15231B', marginVertical: 12 },
  bigMic: { width: 112, height: 112, borderRadius: 56, backgroundColor: G, alignItems: 'center', justifyContent: 'center' },
});
