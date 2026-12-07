// Etapa 0, cazul 2: ca la cazul 1, dar conditia din if foloseste % 3.
// Asertiunile nu mai sunt adevarate pe ramuri, deci raman scopuri deschise.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 3 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
