// Etapa 0, cazul 5: o lema cu doua postconditii marcate {:ipm}.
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
