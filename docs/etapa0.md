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

## Ce afișează extensia (de completat după rulare)

| Caz | Așteptat | Observat |
|---|---|---|
| 01 | scop inițial → 2 ramuri → toate închise | |
| 02 | scopuri care rămân deschise pe ramuri | |
| 03 | lema nu se poate demonstra; scopuri deschise | |
| 04 | `x == 0` rămâne nedemonstrat pe ramura pară | |
| 05 | ambele postcondiții, ca scopuri separate | |
| 06 | ambele leme | |
| 07 | ambele leme | |
| 08 | doar scopul inițial | |
| 01 editat live: `% 2` → `% 3` în `if` | navigatorul și hover-ul se recalculează | |
