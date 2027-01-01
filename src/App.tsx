import { useEffect, useMemo, useState, type ComponentType } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { can, isStaff, type Action } from './lib/permissions.ts';
import { navDecision, UNSAVED_MSG } from './lib/navigation.ts';
import { validateConfig } from './lib/validate.ts';
import { clearConfig, loadConfig, makeClient, saveConfig, type Config } from './supabase.ts';
import { useThemePref } from './theme.ts';
import { Ctx, Field, errText, type Profile } from './ui.tsx';
import { Queue } from './pages/Queue.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Status } from './pages/Status.tsx';
import { Reports } from './pages/Reports.tsx';
import { Places } from './pages/Places.tsx';
import { Activities } from './pages/Activities.tsx';
import { Submissions, Reports as Signalements, Reviews } from './pages/Moderation.tsx';
import { Messages } from './pages/Messages.tsx';
import { Ads } from './pages/Ads.tsx';
import { AdControls } from './pages/AdControls.tsx';
import { Categories, Settings, Users } from './pages/Admin.tsx';
import { Premium } from './pages/Premium.tsx';
import { Applications } from './pages/Applications.tsx';
import { AdPacks } from './pages/AdPacks.tsx';
import { Campaigns } from './pages/Campaigns.tsx';
import { Requests } from './pages/Requests.tsx';
import { Proposals } from './pages/Proposals.tsx';
import { Import } from './pages/Import.tsx';
import { Cities } from './pages/Cities.tsx';
import { Promotion } from './pages/Promotion.tsx';
import { Errors as ClientErrors } from './pages/Errors.tsx';

interface PageDef { id: string; label: string; icon: string; need: Action; el: ComponentType; tab?: boolean }
const PAGES: PageDef[] = [
  { id: 'queue', label: 'À traiter', icon: 'ti-inbox', need: 'dashboard.view', el: Queue, tab: true },
  { id: 'dashboard', label: 'Tableau de bord', icon: 'ti-chart-pie', need: 'dashboard.view', el: Dashboard, tab: true },
  { id: 'proposals', label: 'Propositions', icon: 'ti-map-pin-plus', need: 'places.moderate', el: Proposals },
  { id: 'applications', label: 'Candidatures', icon: 'ti-user-check', need: 'applications.review', el: Applications },
  { id: 'campaigns', label: 'Campagnes', icon: 'ti-speakerphone', need: 'campaigns.manage', el: Campaigns },
  { id: 'packs', label: 'Packs', icon: 'ti-packages', need: 'campaigns.manage', el: AdPacks },
  { id: 'requests', label: 'Demandes', icon: 'ti-message-check', need: 'requests.review', el: Requests },
  { id: 'places', label: 'Lieux', icon: 'ti-map-pin', need: 'places.view', el: Places, tab: true },
  { id: 'activities', label: 'Activités', icon: 'ti-ticket', need: 'places.write', el: Activities },
  { id: 'import', label: 'Importation', icon: 'ti-upload', need: 'places.import', el: Import },
  { id: 'ads', label: 'Publicités Balade', icon: 'ti-speakerphone', need: 'ads.manage', el: Ads, tab: true },
  { id: 'ad-controls', label: 'Contrôle publicitaire', icon: 'ti-adjustments', need: 'ads.manage', el: AdControls },
  { id: 'reports', label: 'Rapports', icon: 'ti-chart-bar', need: 'dashboard.view', el: Reports, tab: true },
  { id: 'status', label: 'Statut en direct', icon: 'ti-activity', need: 'dashboard.view', el: Status },
  { id: 'subs', label: 'Soumissions', icon: 'ti-link', need: 'submissions.view', el: Submissions },
  { id: 'flags', label: 'Signalements', icon: 'ti-flag', need: 'reports.handle', el: Signalements },
  { id: 'messages', label: 'Messages', icon: 'ti-message', need: 'reports.handle', el: Messages },
  { id: 'reviews', label: 'Avis', icon: 'ti-star', need: 'reviews.moderate', el: Reviews },
  { id: 'cats', label: 'Catégories', icon: 'ti-tags', need: 'categories.manage', el: Categories },
  { id: 'cities', label: 'Villes', icon: 'ti-building-community', need: 'cities.manage', el: Cities },
  { id: 'promo', label: 'Promotion', icon: 'ti-rocket', need: 'promo.manage', el: Promotion },
  { id: 'errors', label: 'Erreurs de l\'app', icon: 'ti-bug', need: 'errors.view', el: ClientErrors },
  { id: 'premium', label: 'Premium', icon: 'ti-diamond', need: 'premium.manage', el: Premium },
  { id: 'users', label: 'Utilisateurs', icon: 'ti-users', need: 'users.manage', el: Users },
  { id: 'settings', label: 'Mise à jour de l’app', icon: 'ti-device-mobile-up', need: 'settings.manage', el: Settings },
];
const NAV_GROUPS = [
  { id: 'overview', label: 'Accueil & pilotage', icon: 'ti-layout-dashboard', pages: ['queue', 'dashboard', 'reports', 'status'] },
  { id: 'places', label: 'Lieux & contenus', icon: 'ti-map-pin', pages: ['places', 'activities', 'proposals', 'import', 'subs', 'cities', 'cats'] },
  { id: 'moderation', label: 'Modération & support', icon: 'ti-shield-check', pages: ['flags', 'messages', 'reviews', 'requests', 'errors'] },
  { id: 'growth', label: 'Publicité & partenaires', icon: 'ti-speakerphone', pages: ['ads', 'ad-controls', 'campaigns', 'packs', 'promo', 'applications'] },
  { id: 'management', label: 'Gestion', icon: 'ti-settings', pages: ['premium', 'users', 'settings'] },
] as const;
const THEME_ICON = { light: 'ti-sun', dark: 'ti-moon', auto: 'ti-device-mobile' } as const;
const THEME_LABEL = { light: 'Thème clair', dark: 'Thème sombre', auto: 'Thème automatique' } as const;

function Setup({ onDone }: { onDone: (c: Config) => void }) {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const err = url || key ? validateConfig(url, key) : null;
  return (
    <div className="content"><div className="card">
      <small className="muted">Balade · Administration</small>
      <h1>Connexion au serveur</h1>
      <p className="muted">Une seule fois sur cet appareil. Collez l'adresse du projet Supabase et la clé publique « anon ». N'utilisez jamais la clé « service_role ».</p>
      <Field label="Adresse du projet"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" /></Field>
      <Field label="Clé publique « anon »"><textarea value={key} onChange={(e) => setKey(e.target.value)} placeholder="eyJ…" /></Field>
      {err && <p className="err">{err}</p>}
      <button className="primary" disabled={!url || !key || !!err} onClick={() => { const c = { url: url.trim(), anonKey: key.trim() }; saveConfig(c); onDone(c); }}>Enregistrer</button>
    </div></div>
  );
}

function Login({ sb }: { sb: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const frError = (m: string) => /invalid login credentials/i.test(m) ? 'E-mail ou mot de passe incorrect.'
    : /email not confirmed/i.test(m) ? 'Adresse e-mail non confirmée. Vérifiez votre boîte de réception.'
    : /rate limit|too many/i.test(m) ? 'Trop de tentatives. Réessayez dans un instant.' : m;
  const go = async () => {
    // Mêmes conditions que le bouton « Se connecter » : Entrée ne doit pas
    // contourner le disabled (champs vides ou requête déjà en cours).
    if (busy || !email.trim() || !pw) return;
    setBusy(true); setMsg(null);
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw });
    if (error) setMsg('Connexion impossible : ' + frError(error.message));
    setBusy(false);
  };
  const reset = async () => {
    if (!email.trim()) { setMsg('Indiquez votre e-mail pour recevoir un lien de réinitialisation.'); return; }
    setBusy(true); setMsg(null);
    const { error } = await sb.auth.resetPasswordForEmail(email.trim());
    setMsg(error ? 'Envoi impossible : ' + frError(error.message) : 'Lien de réinitialisation envoyé à ' + email.trim() + '.');
    setBusy(false);
  };
  return (
    <div className="content"><div className="card" style={{ maxWidth: 420, margin: '8vh auto 0' }}>
      <h1>Balade · Administration</h1>
      <Field label="E-mail"><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Mot de passe"><div style={{ display: 'flex', gap: 6 }}><input type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go(); }} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show} style={{ flex: '0 0 auto' }}>{show ? 'Masquer' : 'Afficher'}</button></div></Field>
      {msg && <p className={/^(Connexion impossible|Envoi impossible|Indiquez votre e-mail)/.test(msg) ? 'err' : 'muted'}>{msg}</p>}
      <p><button className="primary" disabled={busy || !email.trim() || !pw} onClick={() => void go()}>Se connecter</button></p>
      {!busy && (!email.trim() || !pw) && <p className="muted">Renseignez l'e-mail et le mot de passe pour activer la connexion.</p>}
      <p><button disabled={busy} onClick={() => void reset()}>Mot de passe oublié ?</button></p>
      <p><button onClick={() => { clearConfig(); location.reload(); }}>Changer de serveur</button></p>
    </div></div>
  );
}

export default function App() {
  const theme = useThemePref();
  const [config, setConfig] = useState<Config | null>(loadConfig);
  const sb = useMemo(() => (config ? makeClient(config) : null), [config]);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [page, setPage] = useState('queue');
  const [pageTitle, setPageTitle] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [more, setMore] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState('overview');
  const [navSearch, setNavSearch] = useState('');
  const [toastMsg, setToastMsg] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => {
    if (!sb) return;
    void sb.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setUserId(s?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  useEffect(() => {
    if (!sb || !userId) { setProfile(null); return; }
    sb.from('profiles').select('id,email,display_name,role').eq('id', userId).single()
      .then(({ data, error }) => { if (error) setProblem(error.message); else setProfile(data as Profile); }, (e: unknown) => setProblem(errText(e)));
  }, [sb, userId]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    const group = NAV_GROUPS.find((g) => g.pages.some((id) => id === page));
    if (group) setExpandedGroup(group.id);
  }, [page]);
  // a572b2c : fermeture du menu « Plus » au clavier (accessibilité)
  useEffect(() => {
    if (!more) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setMore(false); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [more]);

  if (!config || !sb) return <Setup onDone={setConfig} />;
  // a572b2c : la déconnexion passe par la même confirmation que la navigation,
  // et réinitialise l'état « non enregistré » (sinon la prochaine navigation
  // redemande d'abandonner des modifications qui n'existent plus).
  const signOut = async () => {
    if (dirty && !window.confirm(UNSAVED_MSG)) return;
    const { error } = await sb.auth.signOut();
    if (error) { setProblem('Déconnexion impossible : ' + error.message); return; }
    setDirty(false); setPageTitle(null); setMore(false); setProblem(null);
  };
  if (userId === undefined) return <div className="content"><p className="muted">Chargement…</p></div>;
  if (!userId) return <Login sb={sb} />;
  if (problem) return <div className="content"><div className="card"><p className="err">Erreur : {problem}</p><button onClick={() => void signOut()}>Se déconnecter</button></div></div>;
  if (!profile) return <div className="content"><p className="muted">Chargement du profil…</p></div>;
  if (!isStaff(profile.role)) {
    return <div className="content"><div className="card"><h1>Accès refusé</h1><p>Ce compte n'a pas accès à l'administration. Demandez un rôle au super administrateur.</p><button onClick={() => void signOut()}>Se déconnecter</button></div></div>;
  }

  const visible = PAGES.filter((p) => can(profile.role, p.need));
  const current = visible.find((p) => p.id === page) ?? visible[0];
  const Page = current?.el;
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: visible.filter((p) => (g.pages as readonly string[]).includes(p.id)) })).filter((g) => g.items.length > 0);
  const tabs = visible.filter((p) => ['queue', 'dashboard', 'places'].includes(p.id));
  const filteredGroups = groups.map((g) => ({ ...g, items: g.items.filter((p) => !navSearch.trim() || p.label.toLocaleLowerCase('fr').includes(navSearch.trim().toLocaleLowerCase('fr')) || g.label.toLocaleLowerCase('fr').includes(navSearch.trim().toLocaleLowerCase('fr'))) })).filter((g) => g.items.length > 0);
  // a572b2c : confirmation avant de quitter une fiche non enregistrée.
  // Cliquer sur la page déjà ouverte ne réinitialise rien (les éditions survivraient
  // sinon au reset, et la fiche n'est pas re-montée) : on referme juste le menu.
  const go = (id: string) => {
    const decision = navDecision(page, id, dirty, window.confirm);
    if (decision === 'same-page') { setMore(false); return; }
    if (decision === 'blocked') return;
    setDirty(false); setPageTitle(null); setPage(id); setMore(false); window.scrollTo({ top: 0 });
  };
  const themeBtn = (
    <button className="iconbtn" onClick={theme.next} aria-label={THEME_LABEL[theme.pref]} title={THEME_LABEL[theme.pref]}>
      <i className={`ti ${THEME_ICON[theme.pref]}`} aria-hidden="true" />
    </button>
  );

  return (
    <Ctx.Provider value={{ sb, profile, go, dirty, markDirty: (d = true) => setDirty(d), setTitle: setPageTitle, toast: (text, bad = false) => setToastMsg({ text, bad }) }}>
      <div className="shell">
        <nav className="side" aria-label="Navigation">
          <div className="brand"><span className="brand-mark"><i className="ti ti-map-2" aria-hidden="true" /></span><span className="brand-copy">Balade <small>STUDIO · ADMINISTRATION</small></span></div>
          <input className="nav-search desktop-search" aria-label="Rechercher une page" placeholder="Rechercher une rubrique…" value={navSearch} onChange={(e) => setNavSearch(e.target.value)} />
          <div className="nav-scroll">
            {filteredGroups.map((g) => <section className="nav-group" key={g.id}>
              <button className="nav-group-toggle" aria-expanded={expandedGroup === g.id || !!navSearch} onClick={() => setExpandedGroup((v) => v === g.id ? '' : g.id)}>
                <span><i className={`ti ${g.icon}`} aria-hidden="true" />{g.label}</span><i className={`ti ${expandedGroup === g.id || navSearch ? 'ti-chevron-down' : 'ti-chevron-right'}`} aria-hidden="true" />
              </button>
              {(expandedGroup === g.id || !!navSearch) && <div className="nav-group-items">
                {g.items.map((p) => <button key={p.id} className={'nl' + (p.id === current?.id ? ' on' : '')} onClick={() => go(p.id)}><i className={`ti ${p.icon}`} aria-hidden="true" />{p.label}</button>)}
              </div>}
            </section>)}
          </div>
          <div className="side-account"><span className="account-avatar">{(profile.display_name || profile.email || 'B').charAt(0).toUpperCase()}</span><span className="account-copy"><b>{profile.display_name || 'Équipe Balade'}</b><small>{profile.role.replace('_', ' ')}</small></span><button className="account-exit" title="Se déconnecter" aria-label="Se déconnecter" onClick={() => void signOut()}><i className="ti ti-logout" aria-hidden="true" /></button></div>
        </nav>
        <header className="topbar">
          <div className="topbar-context"><small><span>ESPACE DE PILOTAGE</span><i className="ti ti-chevron-right" aria-hidden="true" />{current?.label}</small><b>{pageTitle ?? current?.label}</b></div>
          <div className="topbar-actions"><div className="profile-chip"><span className="account-avatar">{(profile.display_name || profile.email || 'B').charAt(0).toUpperCase()}</span><span><b>{profile.display_name || 'Équipe Balade'}</b><small>{profile.role.replace('_', ' ')}</small></span></div>{themeBtn}</div>
        </header>
        <main className="content"><div className="page-stage" key={current?.id}>{Page ? <Page /> : <p>Aucune page disponible pour ce rôle.</p>}</div></main>
      </div>
      <nav className="tabs" aria-label="Navigation principale">
        {tabs.map((p) => <button key={p.id} className={p.id === current?.id ? 'on' : ''} aria-current={p.id === current?.id ? 'page' : undefined} onClick={() => go(p.id)}><i className={`ti ${p.icon}`} aria-hidden="true" />{p.label}</button>)}
        <button className={more || !tabs.some((p) => p.id === current?.id) ? 'on' : ''} aria-current={more ? 'page' : undefined} onClick={() => { setMore(true); setNavSearch(''); }}><i className="ti ti-menu-2" aria-hidden="true" />Menu</button>
      </nav>
      {more && (
        <div className="sheetbg" onClick={() => setMore(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Navigation" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><div><b>Navigation</b><p className="muted">{profile.email}</p></div><button className="iconbtn sheet-close" aria-label="Fermer le menu" onClick={() => setMore(false)}><i className="ti ti-x" aria-hidden="true" /></button></div>
            <input className="nav-search mobile-search" aria-label="Rechercher une page" placeholder="Rechercher une rubrique…" value={navSearch} onChange={(e) => setNavSearch(e.target.value)} />
            <div className="sheet-groups">
              {filteredGroups.map((g) => <section className="nav-group" key={g.id}>
                <button className="nav-group-toggle" aria-expanded={expandedGroup === g.id || !!navSearch} onClick={() => setExpandedGroup((v) => v === g.id ? '' : g.id)}>
                  <span><i className={`ti ${g.icon}`} aria-hidden="true" />{g.label}<small>{g.items.length}</small></span><i className={`ti ${expandedGroup === g.id || navSearch ? 'ti-chevron-down' : 'ti-chevron-right'}`} aria-hidden="true" />
                </button>
                {(expandedGroup === g.id || !!navSearch) && <div className="nav-group-items">
                  {g.items.map((p) => <button key={p.id} className={'nl' + (p.id === current?.id ? ' on' : '')} onClick={() => go(p.id)}><i className={`ti ${p.icon}`} aria-hidden="true" />{p.label}</button>)}
                </div>}
              </section>)}
              {filteredGroups.length === 0 && <p className="muted">Aucune rubrique trouvée.</p>}
            </div>
            <button className="nl" onClick={theme.next}><i className={`ti ${THEME_ICON[theme.pref]}`} aria-hidden="true" />{THEME_LABEL[theme.pref]}</button>
            <button className="nl" onClick={() => void signOut()}><i className="ti ti-logout" aria-hidden="true" />Quitter</button>
          </div>
        </div>
      )}
      {toastMsg && <div className={'toast' + (toastMsg.bad ? ' bad' : '')} role="status">{toastMsg.text}</div>}
    </Ctx.Provider>
  );
}
