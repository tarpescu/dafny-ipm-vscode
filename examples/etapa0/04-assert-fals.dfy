// Etapa 0, cazul 4: assert x == 0 pe ramura para (fals, de ex. pentru x = 2).
// Ce testam: o asertiune falsa urmata de alti pasi.
// Asteptat: x == 0 ramane nedemonstrat, iar pasii urmatori continua dupa el.
// Observat: prototipul trece la demonstrarea lui x == 0, asa ca asserturile urmatoare
//   ajung in interiorul demonstratiei lui. La final x == 0 apare "Inchis" desi e fals,
//   iar ramura else ramane deschisa, pentru ca assertul ei a fost consumat pe ramura
//   then. dafny verify ar respinge fisierul.
// Rezultat: GRESIT, cazul cel mai grav (o afirmatie falsa apare ca demonstrata).
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 2 == 0
{
  if (x % 2 == 0) {
    assert x == 0;
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
