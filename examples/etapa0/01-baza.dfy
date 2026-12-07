// Etapa 0, cazul 1: exemplul de baza (produsul a doua numere consecutive e par).
// Ce testam: cazul care trebuie sa mearga: case + cate un assert pe fiecare ramura.
// Asteptat: 1 obiectiv -> 2 ramuri -> 0 obiective deschise.
// Observat: corect. Ipotezele si scopul coincid cu ce afiseaza prototipul in terminal.
//   La modificarea live % 2 -> % 3, navigatorul se recalculeaza (punctul 3 din notite).
// Rezultat: OK.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
