// Etapa 0, cazul 8: lema fara demonstratie; ar trebui sa vedem doar scopul initial.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
}
