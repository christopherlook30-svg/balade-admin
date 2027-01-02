import { Loading, must, useApp, useLoad } from '../ui.tsx';

interface AdRow { id: string; title: string; status: string; placement: string; impressions: number; clicks: number }
interface PaymentRow { amount: number; currency: string; status: string }
interface BillingRow { price_xaf: number }

export function Dashboard() {
  const { sb, go } = useApp();
  const s = useLoad(async () => {
    const count = async (table: string, f: (q: any) => any) => {
      const r = await f(sb.from(table).select('*', { count: 'exact', head: true }));
      if (r.error) throw new Error(r.error.message);
      return (r.count ?? 0) as number;
    };
    const [published, pending, subs, reports, activeAds, photosUnconfirmed, placesMissingGps, noCategory, pendingApplications, approvedMerchants, activeCampaigns, pendingCampaigns, pendingActivities, premiumPayments, paidAdBilling] = await Promise.all([
      count('places', (q) => q.eq('status', 'published')),
      count('places', (q) => q.eq('status', 'pending')),
      count('source_submissions', (q) => q.eq('status', 'pending')),
      count('reports', (q) => q.eq('resolved', false)),
      count('ads', (q) => q.eq('status', 'active')),
      count('place_photos', (q) => q.eq('rights_confirmed', false)),
      count('places', (q) => q.or('lat.is.null,lng.is.null')),
      count('places', (q) => q.is('category_id', null)),
      count('role_applications', (q) => q.eq('status', 'pending')),
      count('merchant_accounts', (q) => q.not('approved_at', 'is', null)),
      count('campaigns', (q) => q.eq('status', 'active')),
      count('campaigns', (q) => q.eq('status', 'pending')),
      count('place_activities', (q) => q.eq('status', 'pending')),
      must(await sb.from('premium_payments').select('amount,currency,status').eq('status', 'completed')) as PaymentRow[] | null,
      must(await sb.from('ad_billing').select('price_xaf').eq('paid', true)) as BillingRow[] | null,
    ]);
    const ads = must(await sb.from('ads').select('id,title,status,placement,impressions,clicks').order('impressions', { ascending: false }).limit(10)) as AdRow[] | null;
    const premiumRevenue = (premiumPayments ?? []).filter((p) => p.currency === 'XAF').reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const adsRevenue = (paidAdBilling ?? []).reduce((sum, p) => sum + Number(p.price_xaf || 0), 0);
    return { published, pending, subs, reports, activeAds, photosUnconfirmed, placesMissingGps, noCategory, pendingApplications, approvedMerchants, activeCampaigns, pendingCampaigns, pendingActivities, revenueXaf: premiumRevenue + adsRevenue, ads: ads ?? [] };
  }, []);
  const d = s.data;
  const maxAdImpressions = Math.max(1, ...(d?.ads ?? []).map((a) => Number(a.impressions) || 0));
  return (
    <>
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <span className="eyebrow"><i className="ti ti-layout-dashboard" /> BALADE STUDIO <span className="eyebrow-dot">/</span> VUE D’ENSEMBLE</span>
          <h1>Tout Balade, <em>sous contrôle.</em></h1>
          <p>Suivez vos lieux, votre communauté et votre activité depuis un seul espace.</p>
        </div>
        <div className="dashboard-hero-side"><span className="sync-indicator"><i /> {d ? 'Données chargées' : 'Actualisation en cours'}</span><span className="dashboard-date">{new Date().toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span></div>
      </section>
      <Loading s={s} />
      {d && (
        <>
          <section className="metric-grid metric-grid-primary" aria-label="Indicateurs principaux">
            <button className="metric-card metric-places" onClick={() => go('places')}><span className="metric-icon"><i className="ti ti-map-pin" /></span><span className="metric-label">Lieux publiés</span><b>{d.published.toLocaleString('fr-FR')}</b><span className="metric-foot">Dans le catalogue <i className="ti ti-arrow-up-right" /></span></button>
            <button className="metric-card metric-pending" onClick={() => go('queue')}><span className="metric-icon"><i className="ti ti-inbox" /></span><span className="metric-label">Lieux & alertes à traiter</span><b>{(d.pending+d.subs+d.reports).toLocaleString('fr-FR')}</b><span className="metric-foot">{d.pending} lieux · {d.subs} soumissions · {d.reports} alertes <i className="ti ti-arrow-up-right" /></span></button>
            <button className="metric-card metric-ads" onClick={() => go('ads')}><span className="metric-icon"><i className="ti ti-speakerphone" /></span><span className="metric-label">Annonces actives</span><b>{d.activeAds.toLocaleString('fr-FR')}</b><span className="metric-foot">Diffusion publicitaire <i className="ti ti-arrow-up-right" /></span></button>
            <button className="metric-card metric-revenue" onClick={() => go('premium')}><span className="metric-icon"><i className="ti ti-wallet" /></span><span className="metric-label">Revenus confirmés</span><b>{d.revenueXaf.toLocaleString('fr-FR')} <small>FCFA</small></b><span className="metric-foot">Premium + publicité <i className="ti ti-arrow-up-right" /></span></button>
          </section>
          <section className="dashboard-section">
            <div className="dashboard-section-head"><div><span className="eyebrow">SANTÉ DU CATALOGUE</span><h2>Qualité des contenus</h2><p>Les points à contrôler pour garder un catalogue fiable.</p></div><button className="text-action" onClick={() => go('places')}>Gérer les lieux <i className="ti ti-arrow-up-right" /></button></div>
            <div className="quality-grid">
              <button className="quality-card" onClick={() => go('places')}><span className="quality-icon"><i className="ti ti-photo" /></span><span><b>{d.photosUnconfirmed}</b><small>Photos à vérifier</small></span><i className="ti ti-chevron-right quality-arrow" /></button>
              <button className="quality-card" onClick={() => go('places')}><span className="quality-icon"><i className="ti ti-map-pin-off" /></span><span><b>{d.placesMissingGps}</b><small>Lieux sans GPS</small></span><i className="ti ti-chevron-right quality-arrow" /></button>
              <button className="quality-card" onClick={() => go('places')}><span className="quality-icon"><i className="ti ti-category-2" /></span><span><b>{d.noCategory}</b><small>Sans catégorie</small></span><i className="ti ti-chevron-right quality-arrow" /></button>
            </div>
          </section>
          <section className="dashboard-lower">
            <div className="dashboard-panel">
              <div className="dashboard-section-head compact"><div><span className="eyebrow">PUBLICITÉ</span><h2>Performance des annonces</h2><p>Volume d’affichage et taux de clic par annonce.</p></div><button className="text-action" onClick={() => go('ads')}>Tout voir <i className="ti ti-arrow-up-right" /></button></div>
              <div className="ad-chart-legend"><span><i className="ad-chart-legend-volume" /> Affichages</span><span><i className="ad-chart-legend-clicks" /> Taux de clic (CTR)</span></div>
              {d.ads.length === 0 && <p className="muted">Aucune annonce pour l'instant.</p>}
              {d.ads.map((a) => {
                const impressions = Math.max(0, Number(a.impressions) || 0);
                const clicks = Math.max(0, Number(a.clicks) || 0);
                const rate = impressions ? Math.min(100, (clicks / impressions) * 100) : 0;
                const volume = Math.min(100, (impressions / maxAdImpressions) * 100);
                return (
                  <div className="ad-performance ad-chart-item" key={a.id}>
                    <div className="ad-performance-title"><b>{a.title}</b><span>{a.status === 'active' ? 'Active' : a.status}</span></div>
                    <div className="ad-chart-meta"><small>{a.placement}</small><b>{impressions.toLocaleString('fr-FR')} <span>affichages</span></b></div>
                    <div className="ad-chart-row">
                      <div className="ad-chart-track" role="img" aria-label={`${impressions} affichages`}><i style={{ width: `${volume}%` }} /></div>
                      <span className="ad-chart-volume">{volume.toFixed(0)}<small>%</small></span>
                    </div>
                    <div className="ad-chart-footer"><span>{clicks.toLocaleString('fr-FR')} clics</span><span className="ad-chart-ctr"><i /> {rate.toFixed(1)} % CTR</span></div>
                  </div>
                );
              })}
            </div>
            <div className="dashboard-panel">
              <div className="dashboard-section-head compact"><div><span className="eyebrow">DÉVELOPPEMENT</span><h2>Partenaires & campagnes</h2><p>Suivez les activités en cours.</p></div></div>
              <div className="partner-stat"><span className="partner-stat-icon"><i className="ti ti-building-store" /></span><div><b>{d.approvedMerchants}</b><small>Commerçants approuvés</small></div><button onClick={() => go('applications')} aria-label="Voir les candidatures"><i className="ti ti-arrow-up-right" /></button></div>
              <div className="partner-stat"><span className="partner-stat-icon"><i className="ti ti-speakerphone" /></span><div><b>{d.activeCampaigns}</b><small>Campagnes actives</small></div><button onClick={() => go('campaigns')} aria-label="Voir les campagnes"><i className="ti ti-arrow-up-right" /></button></div>
              <div className="partner-stat"><span className="partner-stat-icon"><i className="ti ti-hourglass" /></span><div><b>{d.pendingCampaigns}</b><small>Campagnes à valider</small></div><button onClick={() => go('campaigns')} aria-label="Examiner les campagnes"><i className="ti ti-arrow-up-right" /></button></div>
              <div className="partner-stat"><span className="partner-stat-icon"><i className="ti ti-user-check" /></span><div><b>{d.pendingApplications}</b><small>Candidatures à examiner</small></div><button onClick={() => go('applications')} aria-label="Examiner les candidatures"><i className="ti ti-arrow-up-right" /></button></div>
              <div className="partner-stat"><span className="partner-stat-icon"><i className="ti ti-ticket" /></span><div><b>{d.pendingActivities}</b><small>Activités à valider</small></div><button onClick={() => go('activities')} aria-label="Valider les activités"><i className="ti ti-arrow-up-right" /></button></div>
            </div>
          </section>
        </>
      )}
    </>
  );
}
