// Etapa 0, cazul 8: lema fara demonstratie (corp gol).
// Ce testam: starea de pornire, fara niciun pas.
// Asteptat: doar scopul initial, fara ramuri, 1 obiectiv deschis.
// Observat: exact asta.
// Rezultat: OK.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
}
