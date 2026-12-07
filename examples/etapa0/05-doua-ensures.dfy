// Etapa 0, cazul 5: o lema cu doua postconditii marcate {:ipm}.
// Ce testam: mai multe conditii de demonstrare in aceeasi lema.
// Asteptat: ambele postconditii, fiecare cu scopul si ipotezele ei.
// Observat: backend-ul gaseste ambele obligatii ("Have 2 proof obligations"), dar
//   extensia o afiseaza doar pe prima; x * x >= 0 nu apare nicaieri.
// Rezultat: GRESIT (punctul 4 din notite: se afiseaza doar prima conditie).
lemma {:isolate_assertions} {:induction false} m(x: int)
  requires x >= 0
  ensures {:ipm} x * (x + 1) % 2 == 0
  ensures {:ipm} x * x >= 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
