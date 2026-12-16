/**
 * Chaque test part d'une mémoire vide (lib/memoire.ts) : sans quoi un écran
 * monté par le test précédent lui prêterait ses lectures, et un test qui
 * attend l'état de chargement ou une autre réponse simulée verrait l'ancienne.
 */
import { beforeEach } from 'vitest';
import { toutOublier } from '../../lib/memoire';

beforeEach(() => toutOublier());
