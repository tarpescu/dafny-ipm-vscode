// Etapa 0, cazul 2: conditia din if foloseste % 3, dar asserturile sunt pentru % 2.
// Ce testam: un assert care NU se poate demonstra pe ramura lui.
// Asteptat: primul assert ramane deschis pe ramura x % 3 == 0,
//   iar assertul din else se aplica pe ramura else.
// Observat: assertul nedemonstrat devine scopul curent, asa ca assertul din else
//   e trimis tot pe ramura then; ramura else nu primeste niciun pas.
//   In arbore, assertul nedemonstrat apare "Inchis", iar continuarea "Activ",
//   invers fata de ce spune prototipul.
// Rezultat: GRESIT (corespondenta linie -> scop si starea din arbore).
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 3 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
