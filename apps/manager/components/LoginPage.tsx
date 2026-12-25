import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, AlertCircle, Fingerprint } from 'lucide-react';
import { cleSeuleFraiche, clesPossibles, login, loginCleSeule, preparerCleSeule, type OptionsCle } from '../auth';
import { EnCours } from './Feedback';
import { Bouton, CLASSES_CHAMP, Etiquette } from './ui';

/**
 * Dans l'app Mac (SPEC §17.2), la connexion se fait dans Safari, où vivent la
 * session et la clé d'accès : la page n'est plus qu'un bouton, et l'app se
 * recharge d'elle-même au retour.
 */
const dansLApp = () => typeof window !== 'undefined' && (window as { __LUMINOSE_APP__?: boolean }).__LUMINOSE_APP__ === true;

/**
 * La clé seule d'abord (Florent, 13/12/2026) : un bouton, Face ID ou Touch ID,
 * et rien à taper. Le mot de passe reste à un geste — et il est le seul chemin
 * tant qu'aucune clé n'existe, ou sur un navigateur qui n'en sait rien.
 */
export const LoginPage = ({ onLoginSuccess, expiree = false }: { onLoginSuccess: () => void; expiree?: boolean }) => {
  const [mode, setMode] = useState<'cle' | 'motDePasse'>(() => (clesPossibles() && !dansLApp() ? 'cle' : 'motDePasse'));
  const [prete, setPrete] = useState<OptionsCle | null>(null);
  const [avecCles, setAvecCles] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Le défi se demande à l'arrivée : au toucher, Face ID part sans attendre le réseau.
  useEffect(() => {
    if (mode !== 'cle' || prete) return;
    let vivant = true;
    preparerCleSeule()
      // Passé au mot de passe entre-temps : le défi reste bon à prendre pour « Revenir à la clé ».
      .then((p) => { if (p) { setPrete(p); setAvecCles(true); } else if (vivant) setMode('motDePasse'); })
      .catch(() => { if (vivant) setMode('motDePasse'); });
    return () => { vivant = false; };
  }, [mode, prete]);

  const avecLaCle = async () => {
    setError('');
    setLoading(true);
    try {
      const options = cleSeuleFraiche(prete) ? prete! : await preparerCleSeule();
      if (!options) { setMode('motDePasse'); return; }
      if (await loginCleSeule(options)) { onLoginSuccess(); return; }
      setError('La clé d’accès n’a pas répondu. Touchez à nouveau le bouton, ou passez par le mot de passe.');
      setPrete(null);
    } catch (e: any) {
      setError(e?.message || 'Connexion impossible. Réessayez.');
      setPrete(null);
    } finally { setLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const success = await login(username, password);
      if (success) onLoginSuccess();
      else { setError('Identifiants incorrects'); setPassword(''); }
    } catch (e: any) {
      setError(e?.message || 'Connexion impossible. Réessayez.');
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-fond px-4">
      <div className="w-full max-w-md">
        {/* Logo + Title */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-marque to-marque-survol flex items-center justify-center shadow-lg shadow-marque/30 mb-4">
            <span className="font-display italic text-white text-lg leading-none">L</span>
          </div>
          <h1 className="font-display italic text-lg text-texte">
            Gestion Luminose
          </h1>
          <p className={`text-sm text-second mt-1${expiree ? ' text-center' : ''}`}>
            {expiree ? 'Votre session a expiré. Reconnectez-vous : vous retrouverez l’écran et votre saisie, à enregistrer de nouveau.' : 'Connectez-vous pour accéder à votre studio'}
          </p>
        </div>

        {/* Card */}
        <div className="bg-surface rounded-xl shadow-lg border border-bord p-8">
          {dansLApp() ? (
            <div className="space-y-5">
              <p className="text-sm text-second">
                La connexion se fait dans Safari, avec Touch ID. Revenez ensuite ici : l’app s’ouvre d’elle-même.
              </p>
              <Bouton type="button" intention="principale" posee className="w-full" onClick={() => { void fetch('/__luminose/connexion'); }}>
                Se connecter dans Safari
              </Bouton>
            </div>
          ) : mode === 'cle' ? (
            <div className="space-y-5">
              {error && (
                <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-erreur/10 border border-erreur/30 text-erreur text-sm">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span className="font-semibold">{error}</span>
                </div>
              )}
              <Bouton type="button" intention="principale" taille="grand" posee className="w-full" onClick={() => { void avecLaCle(); }} disabled={loading}>
                {loading ? <EnCours label="Connexion…" taille="md" /> : <><Fingerprint />Se connecter avec la clé d’accès</>}
              </Bouton>
              <Bouton type="button" intention="discrete" className="w-full" onClick={() => { setError(''); setMode('motDePasse'); }} disabled={loading}>
                Utiliser le mot de passe
              </Bouton>
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Error */}
            {error && (
              <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-erreur/10 border border-erreur/30 text-erreur text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span className="font-semibold">{error}</span>
              </div>
            )}

            {/* Username */}
            <div>
              <Etiquette as="label" htmlFor="login-username" className="mb-1">
                Identifiant
              </Etiquette>
              <input
                id="login-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={CLASSES_CHAMP}
                placeholder="florent"
                required
                autoComplete="username"
                autoFocus
                disabled={loading}
              />
            </div>

            {/* Password */}
            <div>
              <Etiquette as="label" htmlFor="login-password" className="mb-1">
                Mot de passe
              </Etiquette>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${CLASSES_CHAMP} pr-11`}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(s => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-second hover:text-texte hover:bg-survole transition-colors"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit */}
            <Bouton
              type="submit"
              disabled={loading || !username || !password}
              intention="principale"
              posee
              className="w-full"
            >
              {loading ? <EnCours label="Connexion…" taille="md" /> : 'Se connecter'}
            </Bouton>
            {avecCles && (
              <Bouton type="button" intention="discrete" className="w-full" onClick={() => { setError(''); setMode('cle'); }} disabled={loading}>
                Revenir à la clé d’accès
              </Bouton>
            )}
          </form>
          )}
        </div>

        <p className="text-center text-xs text-second mt-6">
          © {new Date().getFullYear()} Luminose Studio
        </p>
      </div>
    </div>
  );
};

/**
 * La connexion posée sur tout l'écran quand la session expire en cours de travail (25/12/2026).
 * `<dialog>` modal : il passe aussi devant une fenêtre ouverte, et ce qu'il couvre garde sa saisie.
 */
export const SessionExpiree: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal?.(); }, []);
  return (
    <dialog ref={ref} aria-label="Session expirée" onCancel={(e) => e.preventDefault()}
      className="m-0 h-full max-h-none w-full max-w-none bg-fond p-0 text-texte">
      {children}
    </dialog>
  );
};
