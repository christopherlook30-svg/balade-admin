import { useState } from 'react';
import { parseLatLng } from '../lib/validate.ts';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface City { id: number; name: string; department: string; lat: number | null; lng: number | null; active: boolean; gozem: boolean; sort: number }

export function Cities() {
  const { sb } = useApp();
  const list = useLoad(async () => (must(await sb.from('cities').select('id,name,department,lat,lng,active,gozem,sort').order('sort')) as City[] | null) ?? [], []);
  const { run } = useRun();
  const [name, setName] = useState('');
  const [dept, setDept] = useState('');
  const [coords, setCoords] = useState('');
  const rows = list.data ?? [];
  const departments = new Set(rows.filter((c) => c.active).map((c) => c.department)).size;

  const add = () => run(async () => {
    if (name.trim().length < 2 || dept.trim().length < 2) throw new Error('Nom de la ville et département obligatoires.');
    const c = coords.trim() ? parseLatLng(coords) : null;
    if (coords.trim() && !c) throw new Error('Position invalide : écrivez « latitude, longitude ».');
    check(await sb.from('cities').insert({ name: name.trim(), department: dept.trim(), lat: c?.lat ?? null, lng: c?.lng ?? null, sort: Math.max(0, ...rows.map((r) => r.sort)) + 1 }));
    setName(''); setDept(''); setCoords(''); list.reload();
  }, 'Ville ajoutée');
  const toggle = (c: City) => run(async () => { check(await sb.from('cities').update({ active: !c.active }).eq('id', c.id)); list.reload(); }, c.active ? 'Ville masquée' : 'Ville affichée');
  const position = (c: City) => {
    const v = window.prompt(`Position de ${c.name} (latitude, longitude)`, c.lat != null && c.lng != null ? `${c.lat}, ${c.lng}` : '');
    if (v === null) return;
    const p = parseLatLng(v);
    void run(async () => { if (!p) throw new Error('Position invalide.'); check(await sb.from('cities').update({ lat: p.lat, lng: p.lng }).eq('id', c.id)); list.reload(); }, 'Position enregistrée');
  };
  const del = (c: City) => { if (window.confirm(`Supprimer « ${c.name} » ? Préférez « Masquer » si des lieux l'utilisent.`)) void run(async () => { check(await sb.from('cities').delete().eq('id', c.id)); list.reload(); }, 'Ville supprimée'); };

  return (
    <>
      <h1>Villes</h1>
      <div className="stats"><div className="stat"><b>{rows.filter((c) => c.active).length}</b><span>villes proposées dans l'app</span></div><div className="stat"><b>{departments}</b><span>départements représentés</span></div></div>
      <div className="card row">
        <Field label="Ville"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        <Field label="Département"><input value={dept} onChange={(e) => setDept(e.target.value)} maxLength={80} /></Field>
        <Field label="Position (facultatif)"><input value={coords} onChange={(e) => setCoords(e.target.value)} placeholder="-4.26, 15.24" /></Field>
        <button className="primary" onClick={() => void add()}>Ajouter</button>
      </div>
      <Loading s={list} />
      <div className="card">
        {rows.map((c) => (
          <div className="item" key={c.id} style={{ opacity: c.active ? 1 : 0.55 }}>
            <div><b>{c.name}</b> <span className="muted">· {c.department}</span> {!c.active && <span className="badge">Masquée</span>}{c.lat == null && <span className="badge">Sans position</span>}</div>
            <div className="row" style={{ flex: '0 0 auto' }}><button onClick={() => position(c)}>Position</button><button onClick={() => void toggle(c)}>{c.active ? 'Masquer' : 'Afficher'}</button><button className="danger" onClick={() => del(c)}>Supprimer</button></div>
          </div>
        ))}
      </div>
      <p className="muted">Ces villes alimentent le formulaire « Proposer un lieu » et les préférences de l'app. La position sert à proposer la ville la plus proche de l'utilisateur.</p>
    </>
  );
}
