import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { login } from '../auth';
import { EnCours } from './Feedback';
import { Bouton, CLASSES_CHAMP, Etiquette } from './ui';

/**
 * Dans l'app Mac (SPEC §17.2), la connexion se fait dans Safari, où vivent la
 * session et la clé d'accès : la page n'est plus qu'un bouton, et l'app se
 * recharge d'elle-même au retour.
 */
const dansLApp = () => typeof window !== 'undefined' && (window as { __LUMINOSE_APP__?: boolean }).__LUMINOSE_APP__ === true;

export const LoginPage = ({ onLoginSuccess }: { onLoginSuccess: () => void }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
          <p className="text-sm text-second mt-1">
            Connectez-vous pour accéder à votre studio
          </p>
        </div>

        {/* Card */}
        <div className="bg-surface rounded-xl shadow-lg border border-bord p-8">
          {dansLApp() ? (
            <div className="space-y-5">
              <p className="text-sm text-second">
                La connexion se fait dans Safari, avec votre mot de passe et Touch ID. Revenez ensuite ici : l’app s’ouvre d’elle-même.
              </p>
              <Bouton type="button" intention="principale" posee className="w-full" onClick={() => { void fetch('/__luminose/connexion'); }}>
                Se connecter dans Safari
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
