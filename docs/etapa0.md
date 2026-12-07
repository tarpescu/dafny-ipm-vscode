# Etapa 0: ce face extensia acum

Scop: înainte să schimbăm ceva, verificăm comportamentul actual (branch-ul
`codex/navigator-dafny`) pe cazurile din `examples/etapa0/`. Pentru fiecare caz
comparăm ce afișează extensia cu ce afișează prototipul în terminal.

## Cum rulăm

1. `docker start ipm-work`, apoi Run and Debug → **Run Dafny IPM Extension**.
2. În fereastra nouă: File → Open Folder → `examples/etapa0`.
3. Pentru fiecare fișier: îl deschizi, deschizi Navigatorul, aștepți rularea,
   apoi pui cursorul pe fiecare linie din lemă.
4. Fiecare rulare se salvează în `examples/etapa0/.ipm/<fișier>.log`.

## Ce trimite extensia la backend (analiza statică, fără Docker)

| Caz | Lema aleasă | Tactici trimise |
|---|---|---|
| 01 bază | `m` | `case (x % 2 == 0)`, 2 × `assert` |
| 02 `% 3` în `if` | `m` | `case (x % 3 == 0)`, 2 × `assert` |
| 03 `% 3` în `ensures` | `m` | `case (x % 2 == 0)`, 2 × `assert` |
| 04 assert fals | `m` | `case`, `assert x == 0`, 2 × `assert` |
| 05 două `ensures {:ipm}` | `m`, **doar primul `ensures`** | `case`, 2 × `assert` |
| 06 două leme (`m`, apoi `n`) | **doar `m`**, `n` e ignorată | `case`, 2 × `assert` |
| 07 două leme (`n`, apoi `m`) | **doar `n`**, iar backend-ul cere `m` | `assert y * y >= y` |
| 08 corp gol | `m` | niciuna |

Ce se vede deja din cod:
- `findIpmLemma` ia doar **prima** lemă și doar **primul** `ensures {:ipm}` (cazurile 05–07).
- Backend-ul caută fișierul `<fișier>___IPM__m.bpl`, deci o lemă cu alt nume decât `m`
  nu poate fi rulată (cazul 07).

## Ce afișează extensia (rulat pe 7 decembrie 2026)

| Caz | Așteptat | Observat | Rezultat |
|---|---|---|---|
| 01 | scop inițial → 2 ramuri → toate închise | exact așa; ipotezele și scopul coincid cu terminalul | OK |
| 02 | primul assert rămâne deschis pe ramura `x % 3 == 0` | assertul din `else` e trimis tot pe ramura `then`; ramura `else` nu primește niciun pas; în arbore assertul nedemonstrat apare „Închis” | GREȘIT |
| 03 | ambele ramuri rămân deschise, fiecare cu ipotezele ei | 2 obiective deschise (corect), dar assertul din `else` apare ca ipoteză pe ramura pară | PARȚIAL |
| 04 | `x == 0` rămâne nedemonstrat | asserturile următoare ajung în demonstrația lui `x == 0`, care apare „Închis” deși e fals; ramura `else` rămâne deschisă | GREȘIT (cel mai grav) |
| 05 | ambele postcondiții | backend-ul are 2 obligații, extensia o afișează doar pe prima | GREȘIT |
| 06 | ambele leme | doar `m`; `n` e ignorată complet | GREȘIT |
| 07 | ambele leme | extensia alege `n`, backend-ul demonstrează `m`; panoul arată `n` „Închis” fără ca `n` să fi fost verificată | GREȘIT |
| 08 | doar scopul inițial | exact așa | OK |
| 01 editat live: `% 2` → `% 3` | navigatorul și hover-ul se recalculează | se recalculează pe textul nesalvat | OK |

## Concluzii

**Punctul 3 din notițe (recalculare la modificare): funcționează deja.**

**Punctele 1 și 4: probleme confirmate.**

1. **Corespondența linie → scop se strică la primul pas nedemonstrat** (cazurile 02, 03, 04).
   Extensia trimite tacticile în ordinea liniilor, iar prototipul aplică fiecare tactică pe
   *scopul lui curent*. Un `assert` nedemonstrat devine scopul curent, așa că liniile
   următoare ajung în interiorul demonstrației lui. Dacă ramura `then` nu se închide, pașii
   din `else` sunt aplicați tot pe ea. Direcție de rezolvare: extensia mută explicit
   focusul cu `:focus <n>` (la `} else {` și după fiecare `assert`).
2. **Se tratează doar prima condiție** (cazurile 05, 06): `findIpmLemma` alege prima lemă
   și primul `ensures {:ipm}`, deși backend-ul le vede pe toate.
3. **Lema trebuie să se numească `m`** (cazul 07): backend-ul caută `<fișier>___IPM__m.bpl`.
   Altfel extensia afișează rezultatul altei leme.
4. **Starea din arbore nu se potrivește mereu cu prototipul** (cazul 02): nodul
   nedemonstrat apare „Închis”.
5. **Ipotezele vin ca o singură conjuncție** (`&&`), cu condiții generate de Dafny
   (de tipul `2 != 0`). Diferențele `-`/`+` taie toată ipoteza veche chiar dacă s-a adăugat
   doar o parte. Ar fi mai clar să le împărțim în ipoteze separate.
