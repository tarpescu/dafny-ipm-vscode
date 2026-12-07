// Etapa 0, cazul 3: postconditia foloseste % 3, deci lema e falsa (x = 1).
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 3 == 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
