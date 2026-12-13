# MySweetHome

Edytor domu i działki w przeglądarce. Rysujesz w 2D, a obok od razu widzisz model 3D. Języki: svenska (domyślny), polski, English (`src/i18n.js`).

## Instrukcja / Användarguide / User guide

Krótka instrukcja jest w aplikacji pod przyciskiem **?** (prawy górny róg) – po polsku, szwedzku i angielsku, w języku wybranym w aplikacji. Otwiera się też sama przy pierwszym wejściu.
En kort guide finns i appen under **?** (uppe till höger) – på svenska, polska och engelska.
A short guide is in the app under **?** (top right) – in Swedish, Polish and English.

## Co potrafi

- **Ściany**: rysowanie klikaniem, dokładna długość z klawiatury (wpisz liczbę + Enter), przyciąganie do siatki i narożników. Ściany można przesuwać, wydłużać i obracać, a połączone ściany przesuwają się razem.
- **Okna, drzwi, drzwi tarasowe**: wstawianie kliknięciem na ścianę, przesuwanie wzdłuż ściany, zmiana szerokości i wysokości, kierunek otwierania drzwi.
- **Meble i wyposażenie**: kuchnia, salon, sypialnia, łazienka, schody. Każdy obiekt można przesuwać, obracać, zmieniać mu wymiary, kolor i wysokość montażu.
- **Ogród i podwórko**: granica działki, trawnik, kostka, żwir, taras (też dwupoziomowy), basen (4 kształty, głębokość, obrzeże), płot (sztachetowy, deskowy, panelowy, siatka) z furtką i bramą wjazdową, ogrodzenie, żywopłot, drzewa, krzewy, samochód, garaż (dach płaski / dwuspadowy / jednospadowy, brama), domek narzędziowy, szklarnia.
- **Piętro i poddasze**: przełącznik Parter / Piętro nad planem (parter widać pod spodem na szaro), dach dwuspadowy z ustawianym kątem, ścianka kolankowa (wstawiana jednym przyciskiem), płaski sufit, strop z otworem nad schodami. Ściany i meble na piętrze same przycinają się do skosów. W 3D: cały dom z dachem / bez dachu / tylko parter.
- **Widok 3D**: obracanie, widok z góry, niskie ściany (podgląd wnętrza), spacer w pierwszej osobie (WASD), zdjęcie PNG.
- **Zapis**: projekt zapisuje się automatycznie w przeglądarce, a do pliku `.json` przyciskiem Zapisz. Otwórz wczytuje taki plik.
- Cofnij i ponów (Ctrl+Z / Ctrl+Y).

- **Podkład z rzutu**: wczytujesz obraz (JPG/PNG), PDF albo DXF z programu CAD, kalibrujesz skalę dwoma kliknięciami i odrysowujesz ściany. DXF ma prawdziwe wymiary, a ściany przyciągają się do jego linii. Podkład zapisuje się lokalnie na urządzeniu (IndexedDB). Opcja „Nowy → Z rzutu” zaczyna projekt od razu od podkładu.

## Skróty klawiszowe

| Klawisz | Działanie |
|---|---|
| V / W / D / O / F | zaznacz / ściana / drzwi / okno / ogrodzenie |
| liczba + Enter | długość rysowanej ściany w metrach |
| Shift | rysowanie pod dowolnym kątem |
| R (Shift+R) | obrót zaznaczonego obiektu o 90° |
| strzałki (Shift) | przesunięcie o 5 cm (50 cm) |
| Ctrl+D | duplikuj |
| Delete | usuń |
| Spacja + mysz | przesuwanie widoku |
| Esc | zakończ rysowanie / odznacz |

## Uruchomienie lokalnie

```bash
npm install
npm run dev
```

Build produkcyjny: `npm run build` (wynik w `dist/`). Push na `main` publikuje aplikację na GitHub Pages przez GitHub Actions.

## Struktura

- `src/model.js`: dane projektu, geometria, cofnij/ponów, projekt startowy (dom 12 × 10 m)
- `src/editor2d.js`: edytor planu 2D (canvas)
- `src/view3d.js`: widok 3D (Three.js)
- `src/catalog.js`: biblioteka mebli, obiektów ogrodowych i rodzajów stref
- `src/ui.js`: panel narzędzi i panel właściwości
- `src/main.js`: start aplikacji, przyciski, skróty klawiszowe

Jednostki: metry. Na planie oś X biegnie w prawo, a Y w dół.

## Chmura i logowanie (Firebase)

Bez konfiguracji aplikacja działa lokalnie: projekt zapisuje się tylko w danej przeglądarce. Po podłączeniu Firebase:

- logowanie kontem Google,
- projekty zapisują się w chmurze automatycznie i są dostępne na każdym urządzeniu,
- przycisk **Udostępnij**: projekt może edytować kilka osób, a zmiany widać u wszystkich na żywo,
- **tylko administrator zatwierdza, kto może korzystać z chmury.** Nowa osoba po zalogowaniu trafia na listę „czekają na zatwierdzenie” w panelu **Użytkownicy**.

### Konfiguracja

1. Na https://console.firebase.google.com utwórz projekt (Google Analytics nie jest potrzebne).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable**.
3. **Authentication → Settings → Authorized domains → Add domain**: `djendryczka.github.io` (`localhost` jest już na liście).
4. **Build → Firestore Database → Create database** (lokalizacja np. `eur3`, tryb produkcyjny).
5. **Firestore → Rules**: wklej zawartość pliku `firestore.rules`, w miejsce `ADMIN_EMAIL` wpisz swój adres Google małymi literami i kliknij **Publish**.
6. **Project settings → General → Your apps → Web (`</>`)**: zarejestruj aplikację i skopiuj obiekt `firebaseConfig` do `src/firebase-config.js`. W tym samym pliku w `adminEmail` wpisz swój adres Google.
7. Commit i push. GitHub Actions zbuduje i opublikuje nową wersję.

Klucze z `firebase-config.js` nie są tajne. Dostępu do danych pilnują reguły z `firestore.rules`.

## Modele 3D

Prawie wszystkie meble i obiekty są rysowane w kodzie (`src/catalog.js`), więc dają się dowolnie rozciągać i kolorować. Kilka pozycji („z poduszkami”, „z ramą”, dywan w paski) to modele z **KayKit Furniture Bits** (www.kaylousberg.com), licencja CC0. Leżą w `public/models/kaykit`, a kolor z panelu przyciemnia lub zabarwia całą ich teksturę. Pełne paczki źródłowe (KayKit i Kenney) są w `assets-src`.
