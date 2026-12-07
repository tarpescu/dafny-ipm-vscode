// Etapa 0, cazul 6: doua leme cu {:ipm}; prima se numeste m.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}

lemma {:isolate_assertions} {:induction false} n(y: int)
  requires y > 0
  ensures {:ipm} y * y > 0
{
  assert y * y >= y;
}
