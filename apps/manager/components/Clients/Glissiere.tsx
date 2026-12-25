/**
 * Glisser d'une période à l'autre, au doigt (Florent, 25/12/2026) : la page suit le doigt, sa
 * voisine est à côté, comme dans l'agenda de l'iPhone. Lâchée assez loin ou assez vite, elle
 * finit sa course (220 ms) puis l'écran change de période ; sinon elle revient.
 *
 * `cle` nomme la page affichée : c'est son changement qui remet la glissière en place, dans le
 * même affichage que la nouvelle page. Les voisines ne se montent que pendant le geste.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';

export type Sens = -1 | 1;
const DUREE_MS = 220;
const sansMouvement = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const Glissiere: React.FC<{
  cle: string;
  rendre: (sens: Sens | 0) => React.ReactNode;
  onGlisser: (sens: Sens) => void;
}> = ({ cle, rendre, onGlisser }) => {
  const piste = useRef<HTMLDivElement | null>(null);
  const depart = useRef<{ x: number; y: number; t: number; pris: boolean } | null>(null);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [enGeste, setEnGeste] = useState(false);

  const placer = (x: string, anime: boolean) => {
    if (!piste.current) return;
    piste.current.style.transition = anime ? `transform ${DUREE_MS}ms ease-out` : 'none';
    piste.current.style.transform = x;
  };
  const enPlace = () => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = null;
    depart.current = null;
    placer('', false);
    setEnGeste(false);
  };
  useLayoutEffect(() => { enPlace(); return () => { if (minuterie.current) clearTimeout(minuterie.current); }; }, [cle]);

  const finir = (sens: Sens | 0) => {
    const arrivee = () => {
      if (!sens) { enPlace(); return; }
      // L'écran peut refuser de changer : la page revient alors d'elle-même.
      minuterie.current = setTimeout(enPlace, 500);
      onGlisser(sens);
    };
    if (sansMouvement()) { arrivee(); return; }
    placer(sens ? `translateX(${-100 * sens}%)` : 'translateX(0)', true);
    minuterie.current = setTimeout(arrivee, DUREE_MS);
  };

  const poser = (e: React.TouchEvent) => {
    if (minuterie.current) return;
    const t = e.touches[0];
    // Au bord de l'écran, le geste est celui de l'iPhone : revenir en arrière. À deux doigts, un zoom.
    const seul = e.touches.length === 1 && t.clientX > 24 && t.clientX < window.innerWidth - 24;
    if (!seul && depart.current?.pris) { depart.current = null; finir(0); return; }
    depart.current = seul ? { x: t.clientX, y: t.clientY, t: Date.now(), pris: false } : null;
  };
  const suivre = (e: React.TouchEvent) => {
    const d = depart.current;
    if (!d) return;
    const dx = e.touches[0].clientX - d.x;
    const dy = e.touches[0].clientY - d.y;
    if (!d.pris) {
      if (Math.hypot(dx, dy) < 10) return;
      // Un défilement, même un peu penché, reste un défilement.
      if (Math.abs(dx) < 1.5 * Math.abs(dy)) { depart.current = null; return; }
      d.pris = true;
      setEnGeste(true);
    }
    placer(`translateX(${dx}px)`, false);
  };
  const lever = (e: React.TouchEvent) => {
    const d = depart.current;
    depart.current = null;
    if (!d) return;
    const dx = e.changedTouches[0].clientX - d.x;
    const dy = e.changedTouches[0].clientY - d.y;
    const vif = Math.abs(dx) > 25 && Math.abs(dx) / Math.max(1, Date.now() - d.t) > 0.4;
    const franc = d.pris ? Math.abs(dx) > 60 || vif : Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy);
    if (franc) finir(dx < 0 ? 1 : -1);
    else if (d.pris) finir(0);
  };
  const abandonner = () => { const pris = depart.current?.pris; depart.current = null; if (pris) finir(0); };

  const voisine = (sens: Sens) => (
    <div aria-hidden="true" inert className={`absolute inset-x-0 top-0 px-4 py-1 md:px-8 ${sens < 0 ? '-translate-x-full' : 'translate-x-full'}`}>{rendre(sens)}</div>
  );
  return (
    <div data-glissiere="" className="-mx-4 -my-1 touch-pan-y touch-pinch-zoom overflow-hidden md:-mx-8"
      onTouchStart={poser} onTouchMove={suivre} onTouchEnd={lever} onTouchCancel={abandonner}>
      <div ref={piste} className="relative">
        {enGeste && voisine(-1)}
        <div className="px-4 py-1 md:px-8">{rendre(0)}</div>
        {enGeste && voisine(1)}
      </div>
    </div>
  );
};
