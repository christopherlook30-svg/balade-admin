import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image, Linking, Pressable, ScrollView, Share, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useExtra } from '../../src/auth/extra';
import { authedRest, useAuth } from '../../src/auth/store';
import { Avatar } from '../../src/components/Avatar';
import { Group, Row, SectionTitle } from '../../src/components/ProfileUI';
import { useData } from '../../src/data/store';
import { useHistory, usePrefs } from '../../src/data/prefs';
import { useFavorites } from '../../src/hooks/favorites';
import { replayIntro } from '../../src/hooks/intro';
import { useThemePref, type ThemePref } from '../../src/hooks/theme-pref';
import { daysLeft } from '../../src/lib/plans';
import { useTheme } from '../../src/theme';
import { isAnalyticsEnabled, setAnalyticsEnabled } from '../../src/utils/analytics';
import { elastic } from '../../src/utils/motion';

const THEMES: { id: ThemePref; label: string }[] = [{ id: 'light', label: 'Clair' }, { id: 'dark', label: 'Sombre' }, { id: 'auto', label: 'Auto' }];

export default function Profile() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const ex = useExtra();
  const { places, categories } = useData();
  const { ids } = useFavorites();
  const seen = useHistory();
  const prefs = usePrefs();
  const { pref, set } = useThemePref();
  const [stats, setStats] = useState(true);
  const [reviews, setReviews] = useState<number | null>(null);
  const go = (p: string) => router.push(p as never);
  const signedIn = auth.status === 'in';
  const favCount = places.filter((p) => ids.includes(p.id)).length;

  useEffect(() => { void isAnalyticsEnabled().then(setStats); }, []);
  useEffect(() => {
    const uid = auth.session?.user.id;
    if (!uid) { setReviews(null); return; }
    authedRest<{ id: string }[]>(`reviews?select=id&user_id=eq.${uid}`).then((r) => setReviews(r.length)).catch(() => setReviews(null));
  }, [auth.session?.user.id]);

  return (
    <ScrollView {...elastic} style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ paddingBottom: 30 }}>
      <View style={{ backgroundColor: t.hero, paddingTop: insets.top + 18, paddingHorizontal: 18, paddingBottom: signedIn ? 50 : 24, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
        <Pressable onPress={signedIn ? () => go('/account') : undefined} disabled={!signedIn} accessibilityRole={signedIn ? 'button' : undefined} accessibilityLabel={signedIn ? 'Modifier mon profil' : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {signedIn ? <Avatar uri={ex.avatar} name={auth.name} size={64} /> : <Image source={require('../../assets/balade/logo.png')} style={{ width: 64, height: 64, borderRadius: 16 }} accessibilityLabel="Logo Balade" />}
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.onHero, fontSize: 22, fontWeight: '800' }}>{signedIn ? auth.name ?? 'Utilisateur' : 'Bienvenue sur Balade'}</Text>
            <Text style={{ color: '#CFEFDD' }}>{signedIn ? auth.session?.user.email : 'Vous consultez en mode invité'}</Text>
            {signedIn && <Text style={{ color: '#fff', backgroundColor: 'rgba(255,255,255,0.18)', alignSelf: 'flex-start', marginTop: 5, paddingHorizontal: 9, paddingVertical: 2, borderRadius: 9, overflow: 'hidden', fontSize: 12, fontWeight: '700' }}>{ex.badge === 'team' ? 'Équipe Balade' : ex.premium ? 'Premium' : 'Membre'}</Text>}
          </View>
          {signedIn && <Ionicons name="create-outline" size={22} color="#CFEFDD" />}
        </Pressable>
      </View>

      {signedIn ? (
        <View style={{ flexDirection: 'row', marginHorizontal: 14, marginTop: -30, backgroundColor: t.card, borderRadius: 16, borderWidth: 1, borderColor: t.border }}>
          {[{ n: favCount, l: 'Favoris' }, { n: reviews ?? '–', l: 'Avis' }, { n: seen.length, l: 'Consultés' }].map((s, i) => (
            <View key={s.l} style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.border }}>
              <Text style={{ color: t.accent, fontSize: 22, fontWeight: '800' }}>{s.n}</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>{s.l}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View style={{ marginHorizontal: 14, marginTop: 14, backgroundColor: t.card, borderRadius: 16, borderWidth: 1, borderColor: t.border, padding: 16, gap: 8 }}>
          <Text style={{ color: t.text, fontWeight: '800', fontSize: 16 }}>Créez votre compte</Text>
          {['Donnez des avis et des étoiles', 'Gardez votre pseudo et vos préférences', 'Supprimez votre compte quand vous voulez'].map((x) => <Text key={x} style={{ color: t.sub }}>✓  {x}</Text>)}
          <Pressable onPress={() => go('/auth')} accessibilityRole="button" style={{ backgroundColor: t.accent, borderRadius: 12, padding: 13, alignItems: 'center', marginTop: 4 }}>
            <Text style={{ color: t.onAccent, fontWeight: '800' }}>Se connecter ou créer un compte</Text>
          </Pressable>
        </View>
      )}

      <SectionTitle>Mon activité</SectionTitle>
      <Group>
        <Row icon="heart-outline" label="Mes favoris" value={String(favCount)} onPress={() => go('/favorites')} />
        {signedIn ? <Row icon="star-outline" label="Mes avis" value={reviews === null ? undefined : String(reviews)} onPress={() => go('/my-reviews')} /> : null}
        <Row icon="add-circle-outline" label="Proposer un lieu" onPress={() => go(signedIn ? '/propose' : '/auth')} />
        {signedIn ? <Row icon="map-outline" label="Mes propositions" onPress={() => go('/my-proposals')} /> : null}
        <Row icon="time-outline" label="Lieux consultés" value={String(seen.length)} onPress={() => go('/history')} />
      </Group>

      <SectionTitle>Préférences</SectionTitle>
      <Group>
        <View style={{ padding: 14, gap: 10 }}>
          <Text style={{ color: t.text, fontSize: 15 }}>Apparence</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {THEMES.map((o) => (
              <Pressable key={o.id} onPress={() => set(o.id)} accessibilityRole="button" accessibilityState={{ selected: pref === o.id }} style={{ flex: 1, padding: 10, borderRadius: 12, alignItems: 'center', backgroundColor: pref === o.id ? t.accent : t.soft }}>
                <Text style={{ color: pref === o.id ? t.onAccent : t.text, fontWeight: '700' }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Row icon="options-outline" label="Mes préférences" value={[prefs.city ?? 'Toutes les villes', prefs.maxKm ? `${prefs.maxKm} km` : null].filter(Boolean).join(' · ')} onPress={() => go('/prefs')} />
      </Group>

      <SectionTitle>Confidentialité</SectionTitle>
      <Group>
        <Row icon="analytics-outline" label="Statistiques anonymes" chevron={false}
          right={<Switch value={stats} onValueChange={(v) => { setStats(v); void setAnalyticsEnabled(v); }} trackColor={{ true: t.accent, false: t.border }} accessibilityLabel="Statistiques anonymes d'utilisation" />} />
        <Row icon="location-outline" label="Autorisations de position" onPress={() => { void Linking.openSettings(); }} />
      </Group>

      <Pressable onPress={() => go(signedIn ? '/premium' : '/auth')} accessibilityRole="button" style={{ marginHorizontal: 14, marginTop: 20, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.accent, backgroundColor: t.soft }}>
        <Text style={{ color: t.text, fontWeight: '800' }}>{ex.premium ? 'Balade Premium · actif' : 'Passer à Balade Premium'}</Text>
        <Text style={{ color: t.sub, marginTop: 4 }}>{ex.premium ? (ex.lifetime ? 'À vie. Merci de votre soutien !' : `Jusqu'au ${new Date(ex.until ?? '').toLocaleDateString('fr-FR')}${(daysLeft(ex.until) ?? 99) <= 7 ? ` · plus que ${daysLeft(ex.until)} j, pensez à prolonger` : ''}.`) : 'Sans bannières ni pop-ups, payable en Mobile Money.'}</Text>
      </Pressable>
      <Pressable onPress={() => go('/promote')} accessibilityRole="button" style={{ marginHorizontal: 14, marginTop: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
        <Text style={{ color: t.text, fontWeight: '800' }}>Promouvoir mon activité</Text>
        <Text style={{ color: t.sub, marginTop: 4 }}>Lieu mis en avant, bannière, pop-up ou fiche vérifiée.</Text>
      </Pressable>

      <SectionTitle>Aide et infos</SectionTitle>
      <Group>
        <Row icon="bulb-outline" label="Revoir le tutoriel" onPress={replayIntro} />
        <Row icon="share-social-outline" label="Partager Balade" onPress={() => { void Share.share({ message: "Découvre Balade : l'application pour trouver où sortir, avec carte, itinéraires et avis." }); }} />
        <Row icon="chatbubble-ellipses-outline" label="Aide et suggestions" onPress={() => go('/feedback')} />
        <Row icon="information-circle-outline" label="À propos et confidentialité" onPress={() => go('/about')} />
      </Group>
      <Text style={{ color: t.sub, textAlign: 'center', marginTop: 20, fontSize: 12 }}>Balade · version {Constants.expoConfig?.version ?? '1.0.0'}</Text>
    </ScrollView>
  );
}
