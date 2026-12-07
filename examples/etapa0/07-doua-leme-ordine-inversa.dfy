// Etapa 0, cazul 7: ca la cazul 6, dar lema n e prima in fisier.
// Ce testam: o lema {:ipm} care nu se numeste m.
// Asteptat: ambele leme, fiecare cu starea ei.
// Observat: extensia alege lema n, dar backend-ul demonstreaza lema m, pe care o
//   cauta dupa nume. Panoul arata "n: Inchis, toate obiectivele sunt inchise",
//   desi n nu a fost verificata deloc.
// Rezultat: GRESIT (rezultatul altei leme e afisat pe n).
lemma {:isolate_assertions} {:induction false} n(y: int)
  requires y > 0
  ensures {:ipm} y * y > 0
{
  assert y * y >= y;
}

lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
