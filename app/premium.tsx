import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { reloadExtra, useExtra } from '../src/auth/extra';
import { getToken, useAuth } from '../src/auth/store';
import { Header } from '../src/components/ProfileUI';
import { Screen } from '../src/components/Screen';
import { CONFIGURED, SUPABASE_ANON_KEY, SUPABASE_URL } from '../src/config';
import { fmtMoney } from '../src/lib/format';
import { bestValueId, daysLeft, defaultPlanId, pricePerMonth, remainingText, renewalNote, savingsPercent, type PlanLite } from '../src/lib/plans';
import { useTheme } from '../src/theme';
import { elastic } from '../src/utils/motion';
import { rest } from '../src/utils/rest';
import { notify } from '../src/utils/toast';

type Provider = 'off' | 'chariow' | 'momo';
interface OfferRow { provider: Provider; plan_id: string; label: string; days: number; price: number; currency: string }
interface LegacyOffer { provider: Provider; plan_id: string | null; label: string | null; days: number | null; price: number | null; currency: string | null }
const BENEFITS: { icon: 'ban-outline' | 'heart-outline'; title: string; text: string }[] = [
  { icon: 'ban-outline', title: 'Une application sans publicité', text: 'Plus de bannières, de pop-ups ni de publicités Google.' },
  { icon: 'heart-outline', title: 'Vous soutenez Balade', text: 'Votre abonnement finance le développement de l’application.' },
];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ApiError extends Error { constructor(message: string, readonly body: Record<string, unknown>) { super(message); } }

/** Appelle une fonction du serveur avec le jeton de l'utilisateur (jamais de clé secrète dans l'app). */
async function call(fn: string, body: object): Promise<Record<string, unknown>> {
  const token = await getToken();
  if (!token) throw new Error('Connectez-vous pour continuer.');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !j) throw new ApiError(typeof j?.error === 'string' ? j.error : 'Paiement indisponible pour le moment.', j ?? {});
  return j;
}

/** Formules payables. Repli sur l'ancienne offre unique si le serveur n'a pas encore reçu la migration 0015. */
async function loadOffers(): Promise<{ provider: Provider; plans: PlanLite[] }> {
  try {
    const rows = await rest<OfferRow[]>('rpc/premium_offers', { method: 'POST', body: {} });
    return { provider: rows[0]?.provider ?? 'off', plans: rows.map(({ plan_id, label, days, price, currency }) => ({ id: plan_id, label, days, price, currency })) };
  } catch {
    const r = (await rest<LegacyOffer[]>('rpc/premium_offer', { method: 'POST', body: {} }))[0];
    if (!r || r.provider === 'off') return { provider: 'off', plans: [] };
    if (r.provider === 'chariow') return { provider: 'chariow', plans: r.plan_id && r.price ? [{ id: r.plan_id, label: r.label ?? 'Premium', days: r.days ?? 30, price: r.price, currency: r.currency ?? 'XAF' }] : [] };
    const p = await rest<PlanLite[]>('premium_plans?select=id,label,days,price,currency&active=eq.true&order=sort');
    return { provider: 'momo', plans: p };
  }
}

export default function PremiumScreen() {
  const t = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const ex = useExtra();
  const uid = auth.session?.user.id ?? null;
  const [provider, setProvider] = useState<Provider | null>(null);
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!CONFIGURED) { setProvider('off'); return; }
    loadOffers()
      .then((o) => { setProvider(o.provider); setPlans(o.plans); setSel(defaultPlanId(o.plans)); })
      .catch(() => setProvider('off'));
  }, []);
  // Un paiement fait juste avant la fermeture de l'app est réglé à l'ouverture de cet écran.
  useEffect(() => {
    if (!uid || !provider || provider === 'off') return;
    void call(provider === 'chariow' ? 'chariow-status' : 'momo-status', {})
      .then((s) => { if (s.status === 'completed') void reloadExtra(uid, true); }).catch(() => {});
  }, [uid, provider]);

  const waitFor = useCallback(async (fn: string, key: string, ref: string, pendingValue: string, tries: number) => {
    let status = pendingValue; let note = '';
    for (let i = 0; i < tries && status === pendingValue; i++) {
      await sleep(3000);
      const s = await call(fn, { [key]: ref });
      status = String(s.status); note = typeof s.message === 'string' ? s.message : '';
    }
    return { status, note };
  }, []);

  const best = useMemo(() => bestValueId(plans), [plans]);
  const chosen = plans.find((p) => p.id === sel) ?? null;
  const left = ex.premium && !ex.lifetime ? daysLeft(ex.until) : null;
  const note = renewalNote(left);
  const active = ex.premium;

  const done = async () => { await reloadExtra(uid, true); setMsg(''); notify('Premium activé. Merci !'); };

  const pay = async () => {
    if (auth.status !== 'in') { router.push('/auth' as never); return; }
    if (!chosen) return;
    if (phone.replace(/\D/g, '').length < 8) { Alert.alert('Numéro invalide', 'Saisissez votre numéro de téléphone Mobile Money.'); return; }
    setBusy(true); setMsg('');
    try {
      if (provider === 'chariow') {
        let j: Record<string, unknown>;
        try { j = await call('chariow-checkout', { phone, plan_id: chosen.id, seen_price: chosen.price }); }
        catch (e) {
          if (e instanceof ApiError && e.body.error === 'price_changed') {
            setPlans((ps) => ps.map((p) => (p.id === chosen.id ? { ...p, price: Number(e.body.price), currency: String(e.body.currency) } : p)));
            Alert.alert('Le prix a changé', `Le nouveau prix est ${fmtMoney(Number(e.body.price), String(e.body.currency))}. Touchez de nouveau le bouton pour continuer.`);
            return;
          }
          throw e;
        }
        await WebBrowser.openBrowserAsync(String(j.url));
        setMsg('Vérification du paiement…');
        const { status, note: n } = await waitFor('chariow-status', 'sale_id', String(j.sale_id), 'awaiting_payment', 80);
        if (status === 'completed') await done();
        else if (status === 'failed') setMsg(n || 'Le paiement n’a pas abouti.');
        else if (status === 'abandoned') setMsg('Paiement abandonné. Vous pouvez recommencer.');
        else if (status === 'mismatch') setMsg('Paiement à vérifier : contactez-nous, nous réglerons cela rapidement.');
        else setMsg('Paiement non confirmé pour le moment. Si vous avez payé, Premium s’activera dans quelques minutes : rouvrez cet écran.');
      } else if (provider === 'momo') {
        const { reference } = (await call('momo-checkout', { plan_id: chosen.id, phone })) as { reference: string };
        setMsg('Confirmez le paiement sur votre téléphone MTN en saisissant votre code PIN.');
        const { status } = await waitFor('momo-status', 'reference', reference, 'pending', 40);
        if (status === 'completed') await done();
        else if (status === 'failed') setMsg('Le paiement n’a pas abouti (refusé ou annulé).');
        else setMsg('Paiement non confirmé pour le moment. Si vous avez payé, Premium s’activera dans quelques minutes : rouvrez cet écran.');
      }
    } catch (e) { setMsg(''); Alert.alert('Paiement impossible', e instanceof Error ? e.message : 'Erreur'); }
    finally { setBusy(false); }
  };

  const canPay = !!chosen && chosen.price > 0 && (provider === 'chariow' || provider === 'momo');
  const payLabel = busy ? 'Patientez…' : chosen ? `${active ? 'Prolonger' : 'Payer'} · ${fmtMoney(chosen.price, chosen.currency)}` : 'Choisissez une formule';

  return (
    <Screen>
      <Header title="Balade Premium" onBack={() => router.back()} />
      <ScrollView {...elastic} contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 14 }} keyboardShouldPersistTaps="handled">
        {active && (
          <View style={{ backgroundColor: t.soft, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: t.accent, gap: 4 }} accessibilityRole="summary">
            <Text style={{ color: t.text, fontWeight: '800', fontSize: 16 }}>Premium actif</Text>
            <Text style={{ color: t.sub }}>
              {ex.lifetime ? 'À vie. Merci de votre soutien !' : `Jusqu'au ${new Date(ex.until ?? '').toLocaleDateString('fr-FR')}${left !== null ? ` (${remainingText(left)})` : ''}.`}
            </Text>
            {!ex.lifetime && !!note && <Text style={{ color: '#C2410C', fontWeight: '700', marginTop: 4 }}>{note}</Text>}
          </View>
        )}

        <View style={{ gap: 10 }}>
          {BENEFITS.map((b) => (
            <View key={b.title} style={{ flexDirection: 'row', gap: 12, backgroundColor: t.card, borderRadius: 16, borderWidth: 1, borderColor: t.border, padding: 14 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.soft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={b.icon} size={22} color={t.accent} /></View>
              <View style={{ flex: 1 }}><Text style={{ color: t.text, fontWeight: '800' }}>{b.title}</Text><Text style={{ color: t.sub, marginTop: 2 }}>{b.text}</Text></View>
            </View>
          ))}
        </View>

        {provider === null && <Text style={{ color: t.sub }}>Chargement des formules…</Text>}
        {provider !== null && (provider === 'off' || plans.length === 0) && <Text style={{ color: t.sub }}>Premium sera bientôt disponible.</Text>}

        {plans.length > 0 && <Text style={{ color: t.text, fontWeight: '800', fontSize: 17, marginTop: 4 }}>Choisissez votre formule</Text>}
        {plans.map((p) => {
          const on = sel === p.id;
          const pct = savingsPercent(p, plans);
          return (
            <Pressable key={p.id} onPress={() => setSel(p.id)} disabled={busy} accessibilityRole="radio" accessibilityState={{ selected: on }}
              accessibilityLabel={`${p.label}, ${fmtMoney(p.price, p.currency)}${pct ? `, ${pct} % d’économie` : ''}`}
              style={{ borderRadius: 18, borderWidth: 2, borderColor: on ? t.accent : t.border, backgroundColor: on ? t.soft : t.card, padding: 16, minHeight: 84, justifyContent: 'center' }}>
              {(p.id === best || pct > 0) && (
                <View style={{ position: 'absolute', top: -12, right: 14, backgroundColor: p.id === best ? t.accent : t.soft, borderWidth: p.id === best ? 0 : 1, borderColor: t.accent, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ color: p.id === best ? t.onAccent : t.accent, fontWeight: '800', fontSize: 12 }}>{p.id === best ? `Le plus avantageux · -${pct} %` : `-${pct} %`}</Text>
                </View>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? t.accent : t.border, alignItems: 'center', justifyContent: 'center' }}>
                  {on && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: t.accent }} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: '800', fontSize: 17 }}>{p.label}</Text>
                  {p.days > 30 && <Text style={{ color: t.sub, marginTop: 2 }}>soit {fmtMoney(pricePerMonth(p), p.currency)} par mois</Text>}
                </View>
                <Text style={{ color: t.accent, fontWeight: '800', fontSize: 18 }}>{fmtMoney(p.price, p.currency)}</Text>
              </View>
            </Pressable>
          );
        })}

        {plans.length > 0 && (provider === 'chariow' || provider === 'momo') && (
          <>
            <Text style={{ color: t.text, fontWeight: '700', marginTop: 4 }}>Votre numéro Mobile Money</Text>
            <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="06 123 45 67" placeholderTextColor={t.sub} maxLength={20} editable={!busy}
              style={{ backgroundColor: t.card, color: t.text, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: t.border, fontSize: 17 }} />
            <Pressable onPress={() => { void pay(); }} disabled={busy || !canPay} accessibilityRole="button"
              style={{ backgroundColor: t.accent, borderRadius: 14, minHeight: 54, justifyContent: 'center', alignItems: 'center', opacity: busy || !canPay ? 0.6 : 1 }}>
              <Text style={{ color: t.onAccent, fontWeight: '800', fontSize: 16 }}>{payLabel}</Text>
            </Pressable>
          </>
        )}
        {!!msg && <Text style={{ color: t.sub, textAlign: 'center' }} accessibilityLiveRegion="polite">{msg}</Text>}
        <Text style={{ color: t.sub, fontSize: 12 }}>
          Paiement unique, sans renouvellement automatique : vous payez une période à la fois. Si vous prolongez avant la fin, la nouvelle période s’ajoute au temps restant. Premium s’active uniquement après confirmation du paiement par nos serveurs.
        </Text>
      </ScrollView>
    </Screen>
  );
}
