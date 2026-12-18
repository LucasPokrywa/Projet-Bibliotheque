import { Prisma } from '../generated/prisma/client.js';

// unaccent peut développer une ligature au-delà des 255 caractères de fuzzystrmatch.
export function searchQuery(userId: number, query: string) {
  return Prisma.sql`
    WITH input AS MATERIALIZED (
      SELECT normaliser_titre(${query}) AS q
    ), params AS MATERIALIZED (
      SELECT q, length(q) AS n,
        CASE WHEN length(q) < 3 THEN 0 WHEN length(q) <= 5 THEN 1
             WHEN length(q) <= 10 THEN 2 ELSE 3 END AS d
      FROM input WHERE q <> ''
    ), library AS MATERIALIZED (
      SELECT b.id, b.livre_id, b.lu, l.titre, l.auteur, l.isbn, l.date_publication,
             normaliser_titre(l.titre) AS title
      FROM bibliotheque b JOIN livres l ON l.id = b.livre_id
      WHERE b.utilisateur_id = ${userId}
    ), scores AS MATERIALIZED (
      SELECT library.*, params.*, strpos(title, q) AS pos,
        CASE WHEN n >= 3 THEN word_similarity(q, title) ELSE 0 END AS sim,
        CASE WHEN strpos(title, q) = 0 AND n BETWEEN 3 AND 255 AND length(title) <= 255
                  AND abs(length(title) - n) <= d
             THEN levenshtein_less_equal(q, title, d) END AS dist
      FROM params CROSS JOIN library
    )
    SELECT id, livre_id, lu, titre, auteur, isbn, date_publication
    FROM scores
    WHERE pos > 0 OR dist <= d OR sim >= 0.4
    ORDER BY CASE WHEN title = q THEN 1 WHEN pos = 1 THEN 2 WHEN pos > 0 THEN 3
                  WHEN dist <= d THEN 4 ELSE 5 END,
      CASE WHEN pos > 0 THEN length(title) - n
           WHEN dist <= d THEN dist
           WHEN n <= 255 AND length(title) <= 255 THEN levenshtein(q, title) END,
      sim DESC, id
    LIMIT 20
  `;
}
