# Dafny IPM pentru VS Code

Navigatorul arata ce ramura a demonstratiei este activa, ce mai trebuie demonstrat si cum se schimba ipotezele la fiecare pas. In exemplul inclus demonstram ca produsul a doua numere intregi consecutive este par.

![Navigatorul dupa prima asertiune. Cazul par este inchis si cazul impar este activ.](docs/navigator-dafny.png)

## Cum pornesti navigatorul

Ai nevoie de VS Code 1.90 sau mai nou, Node.js 20 cu npm si un backend IPM. Daca ai deja containerul `ipm-work` al echipei, porneste-l cu `docker start ipm-work`. Pentru prima instalare, urmeaza pasii din sectiunea **Pregatirea backendului**.

1. Din folderul extensiei ruleaza `npm ci`, apoi `code .`.
2. Apasa **F5**. VS Code compileaza extensia si deschide fereastra **Extension Development Host**.
3. In fereastra noua deschide `examples/example1.dfy`. Apasa pictograma de ramificare din dreapta sus a editorului. Poti deschide acelasi panou din **Ctrl+Shift+P** sau **Cmd+Shift+P** cautand `Dafny IPM: Navigator`.
4. Incearca pe rand liniile din tabel. Poti selecta linia in editor, pune mouse-ul peste ea sau folosi sagetile stanga si dreapta cand panoul are focus.

| Linia selectata | Ce vezi | Obiective deschise |
| --- | --- | --- |
| `ensures {:ipm}` | Obiectivul initial. | 1 |
| `if` | Apar cazurile par si impar. Cazul par este activ. | 2 |
| Primul `assert` | Cazul par se inchide. Semnele `-` si `+` arata ce ipoteza iese si ce ipoteza intra in contextul cazului impar. | 1 |
| Al doilea `assert` | Se inchide si cazul impar. | 0 |

Un clic pe o ramura duce cursorul la pasul corespunzator din sursa. Panoul si hoverul folosesc aceeasi rulare a backendului pentru versiunea curenta a documentului. Dupa o editare, navigatorul recalculeaza pasii din textul din editor, inclusiv inainte de salvare. Backendul lucreaza pe o copie temporara cu corpul lemei golit.

## Pregatirea backendului

### Docker

Navigatorul detecteaza automat containerul pornit `ipm-work`. Daca folosesti alt container deja pornit, completeaza setarea `dafnyIpm.container` cu numele lui. Directorul implicit al scriptului este `/app/workdir`. Extensia trimite copia sursei direct in container.

Pentru o instalare noua, construieste imaginea `aipmda` cu Docker pentru containere Linux. Ruleaza comenzile din folderul extensiei, in Bash sau PowerShell. Fisierul `backend/repos.lock.json` fixeaza versiunile Dafny, Boogie si IPM folosite pentru exemplu.

```sh
git clone https://github.com/smercas/docker-for-conf.git .backend/docker-for-conf
git -C .backend/docker-for-conf checkout --detach af504b04d23898a9f5e51220568a4084f22f709c
cp backend/repos.lock.json .backend/docker-for-conf/for-dockerfile/repos.lock.json
docker build -t aipmda .backend/docker-for-conf
```

Cu aceasta imagine, extensia poate porni cate un container temporar pentru fiecare sesiune.

### Backend local pe Windows

Daca ai backendul de Lab 9 pregatit local, seteaza `dafnyIpm.localBackendPath` in VS Code la directorul care contine `venv/Scripts/python.exe`, `venv/Scripts/z3.exe` si `workdir/dafny-incipm.py`. In `workdir/dafny-ipm.yaml` trebuie configurate DLL-urile Dafny si Boogie compilate la reviziile din `backend/repos.lock.json`. Setarea se pastreaza pe calculatorul fiecaruia.

## Demonstratia manuala in terminal

Cu backendul local sau cu imaginea `aipmda` pregatita, deschide paleta de comenzi si ruleaza **Dafny IPM: Start Proof**. Comanda deschide exemplul si porneste o sesiune pe o copie cu corpul lemei gol. Poti introduce cele trei tactici pe rand, asteptand promptul dupa fiecare.

```text
case (x % 2 == 0)
assert x * (x + 1) == 2 * (x / 2 * (x + 1))
assert x * (2 * (x / 2) + 2) == 2 * (x * (x / 2 + 1))
```

La final terminalul afiseaza demonstratia generata. Comenzile `:help` si `:quit` sunt disponibile in timpul sesiunii.

## Verificare si limite

- `npm test` compileaza TypeScript si ruleaza testele pentru parser, tactici, navigare si comunicarea cu procesul IPM. Testul cu backend real se activeaza cand variabila de mediu `DAFNY_IPM_TEST_BACKEND` indica directorul backendului local de Windows.
- `dafny verify examples/example1.dfy` verifica separat demonstratia cu Dafny standard.
- Navigatorul urmareste prima lema autonoma cu postconditia `ensures {:ipm}`. Pentru backendul de Lab 9, lema trebuie sa se numeasca `m`. Sunt acceptate `if/else`, `assert`, `assume` si asertiunile generate cu `by { }`. Un bloc `by` cu pasi proprii este semnalat la linia sursa.
- Pentru diagnostic, deschide **View > Output** si alege **Dafny IPM**. Ultima sesiune a navigatorului din folderul deschis este in `.ipm/last-run.log`.

## Setari

| Setare | Rol |
| --- | --- |
| `dafnyIpm.localBackendPath` | Directorul backendului Windows. O valoare goala activeaza Docker. |
| `dafnyIpm.dockerCommand` | Executabilul Docker. Implicit `docker`. |
| `dafnyIpm.container` | Containerul folosit de navigator. Implicit detecteaza `ipm-work`, apoi incearca imaginea `aipmda`. |
| `dafnyIpm.prototypeDir` | Directorul scriptului IPM din containerul deja pornit. Implicit `/app/workdir`. |
| `dafnyIpm.stepTimeoutSeconds` | Timpul maxim de asteptare pentru un raspuns. Implicit 120 de secunde. |

## Referinte

- [Articolul WPTE despre Interactive Proof Mode](https://wpte2026.github.io/pre-proceedings.pdf#page=3)
- [Backendul de referinta si instructiunile autorilor](https://github.com/smercas/docker-for-conf/blob/af504b04d23898a9f5e51220568a4084f22f709c/for-dockerfile/README.md)
