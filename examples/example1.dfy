// The reference IPM launcher expects this lemma to be named m.
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if ((x % 2 == 0)) {
  assert x * (x + 1) == 2 * (x / 2 * (x + 1)) by {

  }

} else {
  assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1)) by {

  }

}
}
