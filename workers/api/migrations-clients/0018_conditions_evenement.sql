-- Les modalités de paiement et d'annulation d'un stage (Florent, 07/12/2026) :
-- elles dépendent de son montant, elles s'écrivent donc stage par stage, à côté
-- du prix. HTML, tel quel, comme les cinq autres contenus de la page du site :
-- des titres et des listes, qui remplacent tout l'encadré de l'étape de
-- paiement ; vide, le site affiche le texte du breathwork. Notion porte la
-- même propriété, « HTML Conditions », que la reprise copie ici.
ALTER TABLE evenements ADD COLUMN html_conditions TEXT;
