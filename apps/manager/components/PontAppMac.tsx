import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { isAuthenticated } from '../auth';
import { WORKER_URL } from '../constants';
import { LoginPage } from './LoginPage';
import { Patience } from './Feedback';

/**
 * La page que l'app Mac ouvre pour se connecter (SPEC §17.2), à `/app-mac`.
 *
 * L'app l'ouvre dans une feuille de Safari : la session de la console y est
 * souvent déjà ouverte, et sinon la connexion habituelle s'y fait, Touch ID
 * compris. La page demande alors un code pour le défi de l'app et le lui rend
 * par son adresse ; elle ne voit jamais le vérificateur, donc ne peut rien
 * faire du code elle-même.
 */
export const ADRESSE_RETOUR = 'luminose-gestion://connexion';

const lireDemande = () => {
  const p = new URLSearchParams(window.location.search);
  const defi = p.get('defi') ?? '';
  const etat = p.get('etat') ?? '';
  return /^[A-Za-z0-9_-]{43}$/.test(defi) && /^[A-Za-z0-9_-]{16,64}$/.test(etat) ? { defi, etat } : null;
};

type Etape = 'verification' | 'connexion' | 'retour' | 'erreur';

export const PontAppMac: React.FC = () => {
  const [demande] = useState(lireDemande);
  const [etape, setEtape] = useState<Etape>('verification');
  const [erreur, setErreur] = useState('');
  const [connecte, setConnecte] = useState(false);

  useEffect(() => {
    if (!demande) { setErreur('Cette page s’ouvre depuis l’app Luminose pour Mac.'); setEtape('erreur'); return; }
    void isAuthenticated().then((oui) => { if (oui) setConnecte(true); else setEtape('connexion'); });
  }, [demande]);

  useEffect(() => {
    if (!connecte || !demande) return;
    setEtape('retour');
    void (async () => {
      const r = await fetch(`${WORKER_URL}/auth/app/code`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defi: demande.defi }),
      });
      const corps = await r.json().catch(() => null);
      if (!r.ok || !corps?.code) { setErreur(corps?.error ?? 'La connexion de l’app a échoué. Relancez-la depuis l’app.'); setEtape('erreur'); return; }
      window.location.href = `${ADRESSE_RETOUR}?code=${encodeURIComponent(corps.code)}&etat=${encodeURIComponent(demande.etat)}`;
    })();
  }, [connecte, demande]);

  if (etape === 'connexion') return <LoginPage onLoginSuccess={() => setConnecte(true)} />;

  return (
    <div className="h-dvh flex items-center justify-center bg-fond px-4">
      {etape === 'erreur' ? (
        <div className="flex items-start gap-3 w-full max-w-3xl mx-auto px-4 py-3 rounded-xl bg-erreur/10 border border-erreur/30 text-erreur text-sm">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <p>{erreur}</p>
        </div>
      ) : (
        <Patience titre={etape === 'retour' ? 'Retour à l’app' : 'Vérification de la session'} />
      )}
    </div>
  );
};
