// Etapa 0, cazul 3: postconditia foloseste % 3, deci lema e falsa (de ex. x = 1).
// Ce testam: o lema care nu se poate demonstra cu pasii dati.
// Asteptat: la final raman deschise ambele ramuri, fiecare cu ipotezele ei.
// Observat: ramura x % 2 == 0 nu se inchide, asa ca assertul din else e
//   aplicat tot pe ea si apare ca ipoteza acolo; ramura else ramane neatinsa.
//   Numarul de obiective (2) e corect, dar ipotezele ramurii pare sunt gresite.
// Rezultat: PARTIAL (aceeasi cauza ca la cazul 2).
lemma {:isolate_assertions} {:induction false} m(x: int)
  ensures {:ipm} x * (x + 1) % 3 == 0
{
  if (x % 2 == 0) {
    assert x * (x + 1) == 2 * (x / 2 * (x + 1));
  } else {
    assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1));
  }
}
